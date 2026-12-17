package dev.paul.export;

import java.util.List;

import dev.paul.book.BookService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Publishing export for one book. */
@RestController
@RequestMapping("/api/books/{bookId}/export")
public class ExportController {

    /** The typography check of the current manuscript, before exporting. */
    public record TypographyReport(int version, List<TypographyService.QuoteWarning> warnings) {}

    private final BookService books;
    private final TypographyService typography;

    public ExportController(BookService books, TypographyService typography) {
        this.books = books;
        this.typography = typography;
    }

    @GetMapping("/typography")
    public TypographyReport typography(@PathVariable long bookId) {
        BookService.Content content = books.getContent(bookId);
        return new TypographyReport(content.version(), typography.check(typography.apply(content.content())));
    }
}
