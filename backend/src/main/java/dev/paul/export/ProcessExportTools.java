package dev.paul.export;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** {@link ExportTools} that run the real programs as child processes. No shell is involved. */
@Component
class ProcessExportTools implements ExportTools {

    private static final Logger log = LoggerFactory.getLogger(ProcessExportTools.class);

    private static final int LOG_TAIL_LINES = 40;

    private final ExportProperties properties;
    private volatile Boolean available;

    ProcessExportTools(ExportProperties properties) {
        this.properties = properties;
    }

    @Override
    public boolean available() {
        Boolean known = available;
        if (known == null) {
            known = properties.enabled() && works(List.of(properties.pandoc(), "--version"))
                    && works(List.of(properties.xelatex(), "--version"))
                    && works(List.of(properties.pdfinfo(), "-v"))
                    && Files.isRegularFile(properties.epubcheckJar());
            if (!known) {
                log.info("Exporting is off: pandoc, XeLaTeX, poppler or EPUBCheck isn't installed here. "
                        + "They come with the container image.");
            }
            available = known;
        }
        return known;
    }

    @Override
    public void pandoc(Path dir, List<String> args) {
        List<String> command = new ArrayList<>();
        command.add(properties.pandoc());
        command.addAll(args);
        run(dir, command, "pandoc couldn't convert the manuscript");
    }

    @Override
    public void xelatex(Path dir, String texFile) {
        run(dir, List.of(properties.xelatex(), "-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape",
                texFile), "XeLaTeX couldn't typeset the book");
    }

    @Override
    public String pdfinfo(Path pdf) {
        return run(pdf.getParent(), List.of(properties.pdfinfo(), pdf.getFileName().toString()),
                "pdfinfo couldn't read the PDF");
    }

    @Override
    public String pdffonts(Path pdf) {
        return run(pdf.getParent(), List.of(properties.pdffonts(), pdf.getFileName().toString()),
                "pdffonts couldn't read the PDF");
    }

    @Override
    public String epubcheck(Path epub) {
        String java = ProcessHandle.current().info().command().orElse("java");
        // EPUBCheck exits non-zero when it finds errors; the JSON report says what they are.
        return run(epub.getParent(), List.of(java, "-jar", properties.epubcheckJar().toString(),
                epub.getFileName().toString(), "--json", "-"), null);
    }

    private boolean works(List<String> command) {
        try {
            Process process = new ProcessBuilder(command).redirectErrorStream(true)
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            return process.waitFor(30, TimeUnit.SECONDS) && process.exitValue() == 0;
        } catch (IOException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    /**
     * Runs a command in {@code dir} and returns its output. With a {@code failure} message, a non-zero
     * exit throws; without one, the output is returned whatever the exit code.
     */
    private String run(Path dir, List<String> command, String failure) {
        Duration timeout = properties.timeout();
        Path output = null;
        try {
            output = Files.createTempFile(dir, ".tool-", ".log");
            ProcessBuilder builder = new ProcessBuilder(command).directory(dir.toFile()).redirectErrorStream(true)
                    .redirectOutput(output.toFile());
            Map<String, String> env = builder.environment();
            // TeX may only read and write files in the export's own directory, and its caches go there too.
            env.put("openin_any", "p");
            env.put("openout_any", "p");
            env.put("TEXMFVAR", dir.resolve(".texmf-var").toString());
            env.put("HOME", dir.toString());
            Process process = builder.start();
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                process.destroyForcibly();
                throw new ToolException(command.getFirst() + " took longer than " + timeout.toMinutes()
                        + " minutes and was stopped", tail(output));
            }
            String text = Files.readString(output, StandardCharsets.UTF_8);
            if (failure != null && process.exitValue() != 0) {
                throw new ToolException(failure, tail(output));
            }
            return text;
        } catch (IOException e) {
            throw new ToolException("Couldn't run " + command.getFirst() + ": " + e.getMessage(), "");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ToolException("The export was interrupted", "");
        } finally {
            if (output != null) {
                try {
                    Files.deleteIfExists(output);
                } catch (IOException e) {
                    log.debug("Couldn't delete {}", output, e);
                }
            }
        }
    }

    private static String tail(Path output) {
        try {
            List<String> lines = Files.readAllLines(output, StandardCharsets.ISO_8859_1);
            return String.join("\n", lines.subList(Math.max(0, lines.size() - LOG_TAIL_LINES), lines.size()));
        } catch (IOException e) {
            return "";
        }
    }
}
