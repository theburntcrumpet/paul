package dev.paul.character;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import dev.paul.book.BookService;
import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * A book's cast: characters, how they're related, and where they sit in the relationship graph.
 * Not versioned with the manuscript.
 */
@Service
@Transactional
public class CharacterService {

    static final int MAX_NAME = 120;
    static final int MAX_SUMMARY = 300;
    static final int MAX_DESCRIPTION = 20_000;
    static final int MAX_ALIASES = 20;
    static final int MAX_LABEL = 60;
    private static final Pattern COLOUR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    public record Character(long id, String name, List<String> aliases, String summary, String description,
            String colour, Instant createdAt, Instant updatedAt) {}

    public enum RelationshipType {
        /** Directed: {@code from} is a parent of {@code to}. */
        PARENT(false),
        PARTNER(true),
        SIBLING(true),
        FRIEND(true),
        RIVAL(true),
        /** Anything else; needs a label such as "mentor". */
        OTHER(true);

        final boolean symmetric;

        RelationshipType(boolean symmetric) {
            this.symmetric = symmetric;
        }
    }

    public record Relationship(long id, long fromId, long toId, RelationshipType type, String label) {}

    public record Position(double x, double y) {}

    /** Everything the characters tab needs in one response. */
    public record Cast(List<Character> characters, List<Relationship> relationships, Map<String, Position> layout) {}

    /** Fields for create/update; {@code null} means unchanged on update. */
    public record CharacterInput(String name, List<String> aliases, String summary, String description,
            String colour) {}

    private final JdbcTemplate jdbc;
    private final BookService books;
    private final JsonMapper json;

    public CharacterService(JdbcTemplate jdbc, BookService books, JsonMapper json) {
        this.jdbc = jdbc;
        this.books = books;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public Cast cast(long bookId) {
        books.get(bookId); // 404 if the book doesn't exist
        List<Character> characters = jdbc.query(
                "SELECT * FROM characters WHERE book_id = ? ORDER BY name COLLATE NOCASE", this::character, bookId);
        List<Relationship> relationships = jdbc.query(
                "SELECT * FROM relationships WHERE book_id = ? ORDER BY id", CharacterService::relationship, bookId);
        return new Cast(characters, relationships, layout(bookId));
    }

    public Character create(long bookId, CharacterInput input) {
        books.get(bookId);
        String name = cleanName(input.name());
        requireUniqueName(bookId, name, -1);
        Instant now = Instant.now();
        GeneratedKeyHolder key = new GeneratedKeyHolder();
        jdbc.update(con -> {
            var ps = con.prepareStatement("""
                    INSERT INTO characters (book_id, name, aliases_json, summary, description, colour, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)""", new String[] {"id"});
            ps.setLong(1, bookId);
            ps.setString(2, name);
            ps.setString(3, json.writeValueAsString(cleanAliases(input.aliases(), name)));
            ps.setString(4, cleanText(input.summary(), MAX_SUMMARY, "Summary"));
            ps.setString(5, cleanText(input.description(), MAX_DESCRIPTION, "Description"));
            ps.setString(6, cleanColour(input.colour()));
            ps.setTimestamp(7, Timestamp.from(now));
            ps.setTimestamp(8, Timestamp.from(now));
            return ps;
        }, key);
        return get(bookId, key.getKey().longValue());
    }

    public Character update(long bookId, long id, CharacterInput input) {
        Character current = get(bookId, id);
        String name = input.name() == null ? current.name() : cleanName(input.name());
        if (!name.equalsIgnoreCase(current.name())) {
            requireUniqueName(bookId, name, id);
        }
        List<String> aliases = input.aliases() == null ? current.aliases() : cleanAliases(input.aliases(), name);
        String summary = input.summary() == null ? current.summary() : cleanText(input.summary(), MAX_SUMMARY, "Summary");
        String description = input.description() == null ? current.description()
                : cleanText(input.description(), MAX_DESCRIPTION, "Description");
        String colour = input.colour() == null ? current.colour() : cleanColour(input.colour());
        jdbc.update("""
                UPDATE characters SET name = ?, aliases_json = ?, summary = ?, description = ?, colour = ?, updated_at = ?
                WHERE id = ? AND book_id = ?""",
                name, json.writeValueAsString(aliases), summary, description, colour, Timestamp.from(Instant.now()),
                id, bookId);
        return get(bookId, id);
    }

    /** Deletes the character and their relationships. */
    public void delete(long bookId, long id) {
        get(bookId, id);
        jdbc.update("DELETE FROM characters WHERE id = ? AND book_id = ?", id, bookId);
        Map<String, Position> layout = layout(bookId);
        if (layout.remove(Long.toString(id)) != null) {
            writeLayout(bookId, layout);
        }
    }

    public Relationship relate(long bookId, long fromId, long toId, RelationshipType type, String rawLabel) {
        if (type == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RELATIONSHIP", "Choose a type of relationship");
        }
        get(bookId, fromId);
        get(bookId, toId);
        if (fromId == toId) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RELATIONSHIP",
                    "A character can't be related to themselves");
        }
        String label = rawLabel == null ? "" : rawLabel.strip();
        if (label.length() > MAX_LABEL) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RELATIONSHIP",
                    "Labels are at most " + MAX_LABEL + " characters");
        }
        if (type == RelationshipType.OTHER && label.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RELATIONSHIP",
                    "Describe the relationship, e.g. \"mentor\"");
        }
        long a = type.symmetric ? Math.min(fromId, toId) : fromId;
        long b = type.symmetric ? Math.max(fromId, toId) : toId;
        if (type == RelationshipType.PARENT && exists(toId, fromId, RelationshipType.PARENT)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RELATIONSHIP",
                    "They can't both be each other's parent");
        }
        if (exists(a, b, type)) {
            throw new ApiException(HttpStatus.CONFLICT, "RELATIONSHIP_EXISTS", "They're already related like that");
        }
        GeneratedKeyHolder key = new GeneratedKeyHolder();
        jdbc.update(con -> {
            var ps = con.prepareStatement(
                    "INSERT INTO relationships (book_id, from_id, to_id, type, label) VALUES (?, ?, ?, ?, ?)",
                    new String[] {"id"});
            ps.setLong(1, bookId);
            ps.setLong(2, a);
            ps.setLong(3, b);
            ps.setString(4, type.name());
            ps.setString(5, label);
            return ps;
        }, key);
        return new Relationship(key.getKey().longValue(), a, b, type, label);
    }

    public void unrelate(long bookId, long relationshipId) {
        int deleted = jdbc.update("DELETE FROM relationships WHERE id = ? AND book_id = ?", relationshipId, bookId);
        if (deleted == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "RELATIONSHIP_NOT_FOUND", "Relationship not found");
        }
    }

    /** Saves graph positions; ids that aren't characters of this book are ignored. */
    public Map<String, Position> saveLayout(long bookId, Map<String, Position> positions) {
        books.get(bookId);
        Set<String> ids = jdbc.queryForList("SELECT id FROM characters WHERE book_id = ?", Long.class, bookId)
                .stream().map(String::valueOf).collect(Collectors.toSet());
        Map<String, Position> layout = new LinkedHashMap<>();
        positions.forEach((id, p) -> {
            if (ids.contains(id) && p != null && Double.isFinite(p.x()) && Double.isFinite(p.y())) {
                layout.put(id, p);
            }
        });
        writeLayout(bookId, layout);
        return layout;
    }

    Character get(long bookId, long id) {
        List<Character> found = jdbc.query("SELECT * FROM characters WHERE id = ? AND book_id = ?", this::character,
                id, bookId);
        if (found.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "CHARACTER_NOT_FOUND", "Character not found");
        }
        return found.getFirst();
    }

    private boolean exists(long from, long to, RelationshipType type) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM relationships WHERE from_id = ? AND to_id = ? AND type = ?",
                Integer.class, from, to, type.name());
        return n != null && n > 0;
    }

    private Map<String, Position> layout(long bookId) {
        List<String> rows = jdbc.queryForList("SELECT layout_json FROM character_layouts WHERE book_id = ?",
                String.class, bookId);
        if (rows.isEmpty()) {
            return new LinkedHashMap<>();
        }
        return json.readValue(rows.getFirst(), new TypeReference<LinkedHashMap<String, Position>>() {});
    }

    private void writeLayout(long bookId, Map<String, Position> layout) {
        jdbc.update("""
                INSERT INTO character_layouts (book_id, layout_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT (book_id) DO UPDATE SET layout_json = excluded.layout_json, updated_at = CURRENT_TIMESTAMP""",
                bookId, json.writeValueAsString(layout));
    }

    private void requireUniqueName(long bookId, String name, long exceptId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM characters WHERE book_id = ? AND lower(name) = lower(?) AND id <> ?",
                Integer.class, bookId, name, exceptId);
        if (n != null && n > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "CHARACTER_EXISTS", "There's already a character called " + name);
        }
    }

    private Character character(ResultSet rs, int row) throws SQLException {
        return new Character(rs.getLong("id"), rs.getString("name"),
                json.readValue(rs.getString("aliases_json"), new TypeReference<List<String>>() {}),
                rs.getString("summary"), rs.getString("description"), rs.getString("colour"),
                rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
    }

    private static Relationship relationship(ResultSet rs, int row) throws SQLException {
        return new Relationship(rs.getLong("id"), rs.getLong("from_id"), rs.getLong("to_id"),
                RelationshipType.valueOf(rs.getString("type")), rs.getString("label"));
    }

    static String cleanName(String raw) {
        String name = raw == null ? "" : raw.strip().replaceAll("\\s+", " ");
        if (name.isEmpty() || name.length() > MAX_NAME) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_NAME",
                    "A name must be between 1 and " + MAX_NAME + " characters");
        }
        return name;
    }

    /** Trims, drops blanks and duplicates (ignoring case), and drops aliases equal to the name. */
    static List<String> cleanAliases(List<String> raw, String name) {
        Map<String, String> unique = new LinkedHashMap<>();
        for (String alias : raw == null ? List.<String>of() : raw) {
            String clean = alias == null ? "" : alias.strip().replaceAll("\\s+", " ");
            if (clean.isEmpty() || clean.equalsIgnoreCase(name)) {
                continue;
            }
            if (clean.length() > MAX_NAME) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_ALIAS",
                        "Aliases are at most " + MAX_NAME + " characters");
            }
            unique.putIfAbsent(clean.toLowerCase(Locale.ROOT), clean);
        }
        if (unique.size() > MAX_ALIASES) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_ALIAS", "At most " + MAX_ALIASES + " aliases");
        }
        return new ArrayList<>(unique.values());
    }

    private static String cleanText(String raw, int max, String what) {
        String text = raw == null ? "" : raw.strip();
        if (text.length() > max) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_" + what.toUpperCase(Locale.ROOT),
                    what + " must be at most " + max + " characters");
        }
        return text;
    }

    private static String cleanColour(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        if (!COLOUR.matcher(raw.strip()).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_COLOUR", "Colours look like #a1b2c3");
        }
        return raw.strip().toLowerCase(Locale.ROOT);
    }
}
