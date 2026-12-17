package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;

import dev.paul.export.ExportOptions.TrimSize;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class PrintLayoutTest {

    @Test
    void sixByNineIsTheOriginalBookDesign() {
        PrintLayout layout = PrintLayout.forTrim(TrimSize.T6X9);

        assertThat(layout.geometry()).isEqualTo("paperwidth=6in,paperheight=9in,inner=0.8in,outer=0.6in,"
                + "top=0.75in,bottom=0.8in,headsep=0.25in,footskip=0.4in,headheight=15pt");
    }

    @Test
    void marginsScaleWithTheTrimSize() {
        PrintLayout small = PrintLayout.forTrim(TrimSize.T5X8);

        assertThat(small.inner()).isEqualTo(0.667);
        assertThat(small.outer()).isEqualTo(0.5);
        assertThat(small.top()).isEqualTo(0.667);
        assertThat(small.bottom()).isEqualTo(0.711);
        assertThat(small.geometry()).startsWith("paperwidth=5in,paperheight=8in,inner=0.667in,outer=0.5in,");
        assertThat(PrintLayout.forTrim(TrimSize.T6_14X9_21).geometry()).startsWith("paperwidth=6.14in,paperheight=9.21in,");
    }

    @ParameterizedTest
    @CsvSource({ "24, 0.375", "150, 0.375", "151, 0.5", "300, 0.5", "301, 0.625", "500, 0.625", "501, 0.75",
            "700, 0.75", "701, 0.875", "828, 0.875" })
    void kdpGutterGrowsWithThePageCount(int pages, double gutter) {
        assertThat(PrintLayout.kdpMinimumGutter(pages)).isEqualTo(gutter);
    }

    @Test
    void theGutterIsOnlyEverRaisedToKdpsMinimum() {
        PrintLayout sixByNine = PrintLayout.forTrim(TrimSize.T6X9);
        assertThat(sixByNine.forPages(600)).isSameAs(sixByNine);
        assertThat(sixByNine.forPages(750).inner()).isEqualTo(0.875);
        assertThat(sixByNine.forPages(750).outer()).isEqualTo(0.6);

        PrintLayout fiveByEight = PrintLayout.forTrim(TrimSize.T5X8);
        assertThat(fiveByEight.forPages(400)).isSameAs(fiveByEight);
        assertThat(fiveByEight.forPages(520).inner()).isEqualTo(0.75);
    }
}
