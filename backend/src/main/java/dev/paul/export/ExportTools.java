package dev.paul.export;

import java.nio.file.Path;
import java.util.List;

/**
 * The command-line tools an export runs: pandoc, XeLaTeX, poppler's pdfinfo/pdffonts and
 * EPUBCheck. They're installed in the container image; {@link #available} is false elsewhere (e.g.
 * when running the backend straight from an IDE), and exporting is then switched off.
 */
public interface ExportTools {

    boolean available();

    /** Runs pandoc in {@code dir} with these arguments. */
    void pandoc(Path dir, List<String> args);

    /** Runs XeLaTeX once on {@code texFile} in {@code dir}. */
    void xelatex(Path dir, String texFile);

    /** pdfinfo's output for a PDF. */
    String pdfinfo(Path pdf);

    /** pdffonts' output for a PDF. */
    String pdffonts(Path pdf);

    /** EPUBCheck's JSON report for an EPUB. */
    String epubcheck(Path epub);

    /** A tool failed. The message is shown to the user; {@code log} holds the end of its output. */
    class ToolException extends RuntimeException {

        private final String log;

        public ToolException(String message, String log) {
            super(message);
            this.log = log;
        }

        public String getLog() {
            return log;
        }
    }
}
