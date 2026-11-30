package dev.paul.check;

import java.util.regex.Pattern;

import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;

/** Language codes as LanguageTool understands them, e.g. {@code en-GB}, {@code de-DE}, {@code auto}. */
public final class Languages {

    /** Books default to British English. */
    public static final String DEFAULT = "en-GB";

    private static final Pattern CODE = Pattern.compile("^(auto|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$");

    private Languages() {}

    public static String validate(String code) {
        if (code == null || code.length() > 20 || !CODE.matcher(code).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LANGUAGE", "Unknown language code");
        }
        return code;
    }
}
