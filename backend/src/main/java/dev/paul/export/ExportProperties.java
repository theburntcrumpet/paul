package dev.paul.export;

import java.nio.file.Path;
import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Export tool settings, bound from {@code paul.export.*}. The defaults match the container image.
 *
 * @param enabled set to false to switch exporting off
 * @param pandoc the pandoc command
 * @param xelatex the XeLaTeX command
 * @param pdfinfo poppler's pdfinfo command
 * @param pdffonts poppler's pdffonts command
 * @param epubcheckJar EPUBCheck's jar, run with this JVM
 * @param timeout how long one tool may run before it's stopped
 * @param keep how many finished exports to keep per book and format
 */
@ConfigurationProperties("paul.export")
public record ExportProperties(
        @DefaultValue("true") boolean enabled,
        @DefaultValue("pandoc") String pandoc,
        @DefaultValue("xelatex") String xelatex,
        @DefaultValue("pdfinfo") String pdfinfo,
        @DefaultValue("pdffonts") String pdffonts,
        @DefaultValue("/opt/epubcheck/epubcheck.jar") Path epubcheckJar,
        @DefaultValue("10m") Duration timeout,
        @DefaultValue("3") int keep) {}
