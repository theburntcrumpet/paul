package dev.paul.export;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A book's remembered export options, as JSON. */
@Entity
@Table(name = "export_settings")
class ExportSettings {

    @Id
    @Column(name = "book_id")
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long bookId;

    @Column(nullable = false)
    private String options;

    @Column(name = "updated_by")
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long updatedBy;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected ExportSettings() {}

    ExportSettings(long bookId) {
        this.bookId = bookId;
    }

    void update(String options, Long updatedBy) {
        this.options = options;
        this.updatedBy = updatedBy;
        this.updatedAt = Instant.now();
    }

    Long getBookId() {
        return bookId;
    }

    String getOptions() {
        return options;
    }
}
