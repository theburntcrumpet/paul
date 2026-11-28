package dev.paul.book;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** An immutable snapshot of a book: its metadata plus a pointer to its manuscript file. */
@Entity
@Table(name = "book_versions")
public class BookVersion {

    public enum Kind {
        /** The book was created. */
        CREATE,
        /** Title, description or tags changed; the manuscript is unchanged. */
        METADATA,
        /** The manuscript was saved by the editor's autosave (M3). */
        AUTOSAVE,
        /** The manuscript was saved explicitly (M3). */
        MANUAL,
        /** An older version was restored (M3). */
        REVERT
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long id;

    @Column(name = "book_id", nullable = false)
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long bookId;

    @Column(name = "version_no", nullable = false)
    private int versionNo;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Kind kind;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(nullable = false)
    private String description;

    @Column(name = "tags_json", nullable = false)
    private String tagsJson;

    @Column(name = "content_path", nullable = false, length = 500)
    private String contentPath;

    @Column(name = "content_sha256", nullable = false, length = 64)
    private String contentSha256;

    @Column(name = "word_count", nullable = false)
    private int wordCount;

    @Column(name = "created_by")
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long createdBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected BookVersion() {}

    BookVersion(Long bookId, int versionNo, Kind kind, String title, String description, String tagsJson,
            String contentPath, String contentSha256, int wordCount, Long createdBy) {
        this.bookId = bookId;
        this.versionNo = versionNo;
        this.kind = kind;
        this.title = title;
        this.description = description;
        this.tagsJson = tagsJson;
        this.contentPath = contentPath;
        this.contentSha256 = contentSha256;
        this.wordCount = wordCount;
        this.createdBy = createdBy;
    }

    @PrePersist
    void onCreate() {
        createdAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public Long getBookId() {
        return bookId;
    }

    public int getVersionNo() {
        return versionNo;
    }

    public Kind getKind() {
        return kind;
    }

    public String getTitle() {
        return title;
    }

    public String getDescription() {
        return description;
    }

    public String getTagsJson() {
        return tagsJson;
    }

    public String getContentPath() {
        return contentPath;
    }

    public String getContentSha256() {
        return contentSha256;
    }

    public int getWordCount() {
        return wordCount;
    }

    public Long getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
