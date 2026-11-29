package dev.paul.book;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Version conflicts tell the client which version is now current, so it can offer to reload. */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
class BookExceptionHandler {

    record ConflictResponse(String code, String message, int currentVersion) {}

    @ExceptionHandler(VersionConflictException.class)
    ResponseEntity<ConflictResponse> conflict(VersionConflictException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new ConflictResponse(e.getCode(), e.getMessage(), e.getCurrentVersion()));
    }
}
