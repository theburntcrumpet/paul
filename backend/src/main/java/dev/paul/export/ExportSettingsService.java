package dev.paul.export;

import java.util.Optional;

import dev.paul.book.BookService;
import dev.paul.user.User;
import dev.paul.user.UserRepository;
import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/** Each book's remembered export options. */
@Service
@Transactional
public class ExportSettingsService {

    private final ExportSettingsRepository settings;
    private final BookService books;
    private final UserRepository users;
    private final JsonMapper json;

    ExportSettingsService(ExportSettingsRepository settings, BookService books, UserRepository users,
            JsonMapper json) {
        this.settings = settings;
        this.books = books;
        this.users = users;
        this.json = json;
    }

    /**
     * The book's export options. A book that hasn't been exported yet gets the defaults, with the author
     * name this user last exported under (a pen name usually carries across books).
     */
    @Transactional(readOnly = true)
    public ExportOptions get(long bookId, String username) {
        books.get(bookId);
        return settings.findById(bookId).map(this::parse).orElseGet(() -> {
            String author = userId(username)
                    .flatMap(settings::findFirstByUpdatedByOrderByUpdatedAtDesc)
                    .map(s -> parse(s).author())
                    .orElse("");
            return ExportOptions.defaults(author);
        });
    }

    public ExportOptions save(long bookId, String username, ExportOptions options) {
        books.get(bookId);
        ExportOptions valid = validate(options);
        ExportSettings row = settings.findById(bookId).orElseGet(() -> new ExportSettings(bookId));
        row.update(json.writeValueAsString(valid), userId(username).orElse(null));
        settings.save(row);
        return valid;
    }

    static ExportOptions validate(ExportOptions options) {
        if (options == null || options.trimSize() == null || options.paper() == null
                || options.chapterStart() == null || options.font() == null) {
            throw invalid("Choose a trim size, paper, chapter start and font");
        }
        String author = options.author() == null ? "" : options.author().strip().replaceAll("\\s+", " ");
        if (author.isEmpty()) {
            throw invalid("Enter the author name for the title page");
        }
        if (author.length() > ExportOptions.MAX_AUTHOR) {
            throw invalid("The author name is too long");
        }
        String rights = options.rights() == null ? "" : options.rights().strip().replaceAll("\\s+", " ");
        if (rights.length() > ExportOptions.MAX_RIGHTS) {
            throw invalid("The copyright line is too long");
        }
        if (options.fontSize() < 10 || options.fontSize() > 12) {
            throw invalid("The font size must be 10, 11 or 12 pt");
        }
        return new ExportOptions(author, rights, options.trimSize(), options.paper(), options.chapterStart(),
                options.tableOfContents(), options.font(), options.fontSize());
    }

    private ExportOptions parse(ExportSettings row) {
        return json.readValue(row.getOptions(), ExportOptions.class);
    }

    private Optional<Long> userId(String username) {
        return users.findByUsername(username).map(User::getId);
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_EXPORT_OPTIONS", message);
    }
}
