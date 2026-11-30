package dev.paul.book;

import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;

/** The book changed since the client loaded it (e.g. saved on another device). */
public class VersionConflictException extends ApiException {

    private final int currentVersion;

    public VersionConflictException(int currentVersion) {
        super(HttpStatus.CONFLICT, "VERSION_CONFLICT",
                "This book was changed elsewhere (now at version " + currentVersion + ")");
        this.currentVersion = currentVersion;
    }

    public int getCurrentVersion() {
        return currentVersion;
    }
}
