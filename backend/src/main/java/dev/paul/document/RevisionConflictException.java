package dev.paul.document;

import dev.paul.web.ApiException;
import org.springframework.http.HttpStatus;

/** A note or whiteboard was saved elsewhere since the client loaded it. */
public class RevisionConflictException extends ApiException {

    private final int currentRevision;

    public RevisionConflictException(int currentRevision) {
        super(HttpStatus.CONFLICT, "REVISION_CONFLICT", "This was changed on another device");
        this.currentRevision = currentRevision;
    }

    public int getCurrentRevision() {
        return currentRevision;
    }
}
