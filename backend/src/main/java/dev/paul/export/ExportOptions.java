package dev.paul.export;

/**
 * How a book is exported. Remembered per book.
 *
 * @param author the name on the title page, in the running heads and in the EPUB
 * @param rights the copyright line; blank means "© year author. All rights reserved."
 * @param trimSize the paperback's page size
 * @param paper cream or white paper; it changes the spine width
 * @param chapterStart whether chapters start on the next page or only on right-hand pages
 * @param tableOfContents whether to include a contents page
 * @param font the body and heading typeface
 * @param fontSize the body text size in points (10, 11 or 12)
 */
public record ExportOptions(String author, String rights, TrimSize trimSize, Paper paper,
        ChapterStart chapterStart, boolean tableOfContents, Font font, int fontSize) {

    public static final int MAX_AUTHOR = 200;
    public static final int MAX_RIGHTS = 500;

    public static ExportOptions defaults(String author) {
        return new ExportOptions(author, "", TrimSize.T6X9, Paper.CREAM, ChapterStart.ANY, true,
                Font.CRIMSON_TEXT, 12);
    }

    /** KDP paperback trim sizes, in inches. */
    public enum TrimSize {
        T5X8("5 × 8 in", 5, 8),
        T5_06X7_81("5.06 × 7.81 in", 5.06, 7.81),
        T5_25X8("5.25 × 8 in", 5.25, 8),
        T5_5X8_5("5.5 × 8.5 in", 5.5, 8.5),
        T6X9("6 × 9 in", 6, 9),
        T6_14X9_21("6.14 × 9.21 in", 6.14, 9.21),
        T6_69X9_61("6.69 × 9.61 in", 6.69, 9.61),
        T7X10("7 × 10 in", 7, 10),
        T7_5X9_25("7.5 × 9.25 in", 7.5, 9.25),
        T8X10("8 × 10 in", 8, 10),
        T8_5X11("8.5 × 11 in", 8.5, 11);

        private final String label;
        private final double width;
        private final double height;

        TrimSize(String label, double width, double height) {
            this.label = label;
            this.width = width;
            this.height = height;
        }

        public String label() {
            return label;
        }

        public double width() {
            return width;
        }

        public double height() {
            return height;
        }
    }

    /** Paper colour. KDP's spine width per page depends on it. */
    public enum Paper {
        CREAM(0.0025),
        WHITE(0.002252);

        private final double inchesPerPage;

        Paper(double inchesPerPage) {
            this.inchesPerPage = inchesPerPage;
        }

        public double inchesPerPage() {
            return inchesPerPage;
        }
    }

    /** {@code openany} or {@code openright}. */
    public enum ChapterStart {
        ANY,
        RIGHT
    }

    /** Typefaces installed in the image. */
    public enum Font {
        CRIMSON_TEXT("Crimson Text"),
        TEX_GYRE_PAGELLA("TeX Gyre Pagella");

        private final String family;

        Font(String family) {
            this.family = family;
        }

        public String family() {
            return family;
        }
    }
}
