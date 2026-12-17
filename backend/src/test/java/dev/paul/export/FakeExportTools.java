package dev.paul.export;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** Stand-in export tools: write placeholder output files and return canned reports. */
final class FakeExportTools implements ExportTools {

    final List<String> calls = new CopyOnWriteArrayList<>();
    final List<List<String>> pandocArgs = new CopyOnWriteArrayList<>();
    volatile String bookTex;
    volatile boolean available = true;
    volatile int pages = 120;
    volatile String pdffonts = """
            name                                 type              encoding         emb sub uni object ID
            ------------------------------------ ----------------- ---------------- --- --- --- ---------
            OCWVPR+CrimsonText-Regular           CID TrueType      Identity-H       yes yes yes      4  0
            XFIXPD+CrimsonText-Italic            CID TrueType      Identity-H       yes yes yes     13  0
            """;
    volatile String epubcheck = """
            {"checker": {"nFatal": 0, "nError": 0, "nWarning": 0}, "messages": []}""";
    /** A tool name ("pandoc", "xelatex", …) that should fail. */
    volatile String failing;

    @Override
    public boolean available() {
        return available;
    }

    @Override
    public void pandoc(Path dir, List<String> args) {
        call("pandoc");
        pandocArgs.add(List.copyOf(args));
        write(dir.resolve(args.get(args.indexOf("-o") + 1)), "output");
    }

    @Override
    public void xelatex(Path dir, String texFile) {
        call("xelatex");
        try {
            bookTex = Files.readString(dir.resolve(texFile));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        write(dir.resolve("book.aux"), "aux");
        write(dir.resolve("book.pdf"), "%PDF-1.7 fake");
    }

    @Override
    public String pdfinfo(Path pdf) {
        call("pdfinfo");
        return "Title:\nPages:           " + pages + "\nPage size:       432 x 648 pts\n";
    }

    @Override
    public String pdffonts(Path pdf) {
        call("pdffonts");
        return pdffonts;
    }

    @Override
    public String epubcheck(Path epub) {
        call("epubcheck");
        return "Validating using EPUB version 3.3 rules.\n" + epubcheck;
    }

    private void call(String tool) {
        calls.add(tool);
        if (tool.equals(failing)) {
            throw new ToolException(tool + " failed", "! LaTeX Error: something broke.\nl.12 here");
        }
    }

    private static void write(Path file, String content) {
        try {
            Files.writeString(file, content);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
