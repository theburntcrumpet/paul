package dev.paul.check;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;

import dev.paul.user.UserService;
import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Each writer's own list of words the spelling checker should accept. */
@Service
@Transactional
public class DictionaryService {

    static final int MAX_WORD_LENGTH = 100;
    static final int MAX_WORDS = 10_000;

    private final JdbcTemplate jdbc;
    private final UserService users;

    public DictionaryService(JdbcTemplate jdbc, UserService users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    @Transactional(readOnly = true)
    public List<String> list(String username) {
        return jdbc.queryForList("SELECT word FROM user_dictionary WHERE user_id = ? ORDER BY word COLLATE NOCASE",
                String.class, userId(username));
    }

    /** The writer's words, lower-cased, for case-insensitive matching. */
    @Transactional(readOnly = true)
    public Set<String> lookup(String username) {
        Set<String> words = new TreeSet<>();
        list(username).forEach(w -> words.add(w.toLowerCase(Locale.ROOT)));
        return words;
    }

    public String add(String username, String rawWord) {
        String word = clean(rawWord);
        long id = userId(username);
        Integer count = jdbc.queryForObject("SELECT count(*) FROM user_dictionary WHERE user_id = ?", Integer.class, id);
        if (count != null && count >= MAX_WORDS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "DICTIONARY_FULL",
                    "Your dictionary is full (" + MAX_WORDS + " words)");
        }
        jdbc.update("INSERT INTO user_dictionary (user_id, word) VALUES (?, ?) ON CONFLICT DO NOTHING", id, word);
        return word;
    }

    public void remove(String username, String rawWord) {
        jdbc.update("DELETE FROM user_dictionary WHERE user_id = ? AND word = ?", userId(username), clean(rawWord));
    }

    static String clean(String raw) {
        String word = raw == null ? "" : raw.strip();
        if (word.isEmpty() || word.length() > MAX_WORD_LENGTH || word.chars().anyMatch(Character::isWhitespace)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_WORD",
                    "Add a single word of up to " + MAX_WORD_LENGTH + " characters");
        }
        return word;
    }

    private long userId(String username) {
        return users.getByUsername(username).getId();
    }
}
