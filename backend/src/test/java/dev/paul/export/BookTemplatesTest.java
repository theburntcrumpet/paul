package dev.paul.export;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Year;

import dev.paul.export.ExportOptions.ChapterStart;
import dev.paul.export.ExportOptions.Font;
import dev.paul.export.ExportOptions.Paper;
import dev.paul.export.ExportOptions.TrimSize;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BookTemplatesTest {

    static final Year YEAR = Year.of(2026);

    ExportOptions options = ExportOptions.defaults("Matt Crumpet");

    @Test
    void fillsInTheBookDesign() {
        String tex = BookTemplates.bookTex("A Shag for Christmas", "en-GB", options,
                PrintLayout.forTrim(TrimSize.T6X9), YEAR);

        assertThat(tex).doesNotContain("@@")
                .contains("\\documentclass[12pt,twoside,openany]{book}")
                .contains("\\usepackage[paperwidth=6in,paperheight=9in,inner=0.8in,")
                .contains("\\setmainfont{Crimson Text}[Ligatures=TeX, Numbers=OldStyle]")
                .contains("\\setdefaultlanguage[variant=british]{english}")
                .contains("\\fancyhead[CE]{\\small\\itshape Matt Crumpet}")
                .contains("\\fancyhead[CO]{\\small\\itshape A Shag for Christmas}")
                .contains("\\selectfont A Shag for Christmas\\par}")
                .contains("© 2026 Matt Crumpet. All rights reserved.")
                .contains("\\tableofcontents")
                .contains("\\input{body.tex}");
    }

    @Test
    void optionsChangeTheDocument() {
        ExportOptions custom = new ExportOptions("A", "Text © Someone", TrimSize.T5X8, Paper.WHITE,
                ChapterStart.RIGHT, false, Font.TEX_GYRE_PAGELLA, 11);

        String tex = BookTemplates.bookTex("T", "de-DE", custom, PrintLayout.forTrim(TrimSize.T5X8), YEAR);

        assertThat(tex).contains("\\documentclass[11pt,twoside,openright]{book}")
                .contains("\\setmainfont{TeX Gyre Pagella}")
                .contains("\\setdefaultlanguage{german}")
                .contains("Text © Someone")
                .doesNotContain("\\tableofcontents")
                .doesNotContain("All rights reserved");
    }

    @Test
    void titlesAndNamesCannotInjectLatex() {
        ExportOptions sneaky = ExportOptions.defaults("Smith & Jones \\input{/etc/passwd}");

        String tex = BookTemplates.bookTex("100% {Fun} #1 ~_^$", "en-GB", sneaky, PrintLayout.forTrim(TrimSize.T6X9),
                YEAR);

        assertThat(tex).contains("Smith \\& Jones \\textbackslash{}input\\{/etc/passwd\\}")
                .contains("100\\% \\{Fun\\} \\#1 \\textasciitilde{}\\_\\textasciicircum{}\\$")
                .doesNotContain("\\input{/etc/passwd}");
    }

    @Test
    void languagesMapToPolyglossia() {
        assertThat(BookTemplates.polyglossia("en-US")).isEqualTo("\\setdefaultlanguage[variant=american]{english}");
        assertThat(BookTemplates.polyglossia("fr-FR")).isEqualTo("\\setdefaultlanguage{french}");
        assertThat(BookTemplates.polyglossia("auto")).contains("british");
        assertThat(BookTemplates.polyglossia("xx-YY")).contains("british");
        assertThat(BookTemplates.polyglossia(null)).contains("british");
    }

    @Test
    void epubMetadataFollowsTheBook() {
        String meta = BookTemplates.epubMetadata(JsonMapper.builder().build(), "A Shag for Christmas", "en-GB",
                options, YEAR);

        assertThat(meta).isEqualTo("{\"title\":\"A Shag for Christmas\",\"creator\":[{\"role\":\"author\","
                + "\"text\":\"Matt Crumpet\"}],\"lang\":\"en-GB\",\"rights\":\"© 2026 Matt Crumpet. All rights reserved.\"}");
    }
}
