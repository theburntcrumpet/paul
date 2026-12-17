package dev.paul.export;

import java.util.Locale;

import dev.paul.export.ExportOptions.TrimSize;

/**
 * Page geometry for the print PDF. The margins come from the book's original 6 × 9 in design
 * (inner 0.8, outer 0.6, top 0.75, bottom 0.8 in), scaled to the trim size. The inner margin
 * (gutter) is then raised, if needed, to KDP's minimum for the page count, since thicker books
 * lose more of the page into the binding.
 *
 * @param trim the page size
 * @param inner the inside margin (gutter) in inches
 * @param outer the outside margin in inches
 * @param top the top margin in inches
 * @param bottom the bottom margin in inches
 */
public record PrintLayout(TrimSize trim, double inner, double outer, double top, double bottom) {

    /** KDP's smallest page count for a paperback. */
    public static final int KDP_MIN_PAGES = 24;

    /** KDP's largest page count for a paperback. */
    public static final int KDP_MAX_PAGES = 828;

    /** KDP never allows an outside margin below 0.25 in (without bleed). */
    static final double KDP_MIN_OUTER = 0.25;

    private static final double BASE_WIDTH = 6;
    private static final double BASE_HEIGHT = 9;

    /** The layout for a trim size, before the page count is known. */
    public static PrintLayout forTrim(TrimSize trim) {
        double sx = trim.width() / BASE_WIDTH;
        double sy = trim.height() / BASE_HEIGHT;
        return new PrintLayout(trim, round(0.8 * sx), Math.max(KDP_MIN_OUTER, round(0.6 * sx)), round(0.75 * sy),
                round(0.8 * sy));
    }

    /** KDP's minimum inside margin (gutter) in inches for a paperback with this many pages. */
    public static double kdpMinimumGutter(int pages) {
        if (pages <= 150) {
            return 0.375;
        }
        if (pages <= 300) {
            return 0.5;
        }
        if (pages <= 500) {
            return 0.625;
        }
        if (pages <= 700) {
            return 0.75;
        }
        return 0.875;
    }

    /** This layout with the gutter raised to KDP's minimum for the page count, if it's below it. */
    public PrintLayout forPages(int pages) {
        double gutter = kdpMinimumGutter(pages);
        return gutter > inner ? new PrintLayout(trim, gutter, outer, top, bottom) : this;
    }

    /** The options for LaTeX's geometry package. */
    String geometry() {
        return String.format(Locale.ROOT,
                "paperwidth=%sin,paperheight=%sin,inner=%sin,outer=%sin,top=%sin,bottom=%sin,"
                        + "headsep=0.25in,footskip=0.4in,headheight=15pt",
                num(trim.width()), num(trim.height()), num(inner), num(outer), num(top), num(bottom));
    }

    private static double round(double inches) {
        return Math.round(inches * 1000) / 1000.0;
    }

    private static String num(double value) {
        String s = String.format(Locale.ROOT, "%.3f", value);
        return s.replaceAll("0+$", "").replaceAll("\\.$", "");
    }
}
