package dev.paul.book;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderBy;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "books")
public class Book {

    public static final int KEEP_ALL = -1;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JdbcTypeCode(SqlTypes.INTEGER) // SQLite rowid alias
    private Long id;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(nullable = false)
    private String description;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "book_tags", joinColumns = @JoinColumn(name = "book_id"))
    @Column(name = "tag", length = 40)
    @OrderBy
    private Set<String> tags = new LinkedHashSet<>();

    @Column(name = "current_version", nullable = false)
    private int currentVersion;

    /** -1 keeps every version; N >= 1 keeps the newest N. */
    @Column(name = "versions_to_keep", nullable = false)
    private int versionsToKeep = KEEP_ALL;

    /** Language for spelling and grammar checks, e.g. en-GB. */
    @Column(nullable = false, length = 20)
    private String language = dev.paul.check.Languages.DEFAULT;

    @Column(name = "created_by")
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long createdBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Book() {}

    Book(String title, String description, Set<String> tags, Long createdBy) {
        this.title = title;
        this.description = description;
        this.tags = new LinkedHashSet<>(tags);
        this.createdBy = createdBy;
        this.currentVersion = 0;
    }

    @PrePersist
    void onCreate() {
        createdAt = updatedAt = Instant.now();
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public String getDescription() {
        return description;
    }

    public Set<String> getTags() {
        return Set.copyOf(tags);
    }

    public int getCurrentVersion() {
        return currentVersion;
    }

    public int getVersionsToKeep() {
        return versionsToKeep;
    }

    void setVersionsToKeep(int versionsToKeep) {
        this.versionsToKeep = versionsToKeep;
    }

    public String getLanguage() {
        return language;
    }

    void setLanguage(String language) {
        this.language = language;
    }

    public Long getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    void setMetadata(String title, String description, Set<String> tags) {
        this.title = title;
        this.description = description;
        this.tags.clear();
        this.tags.addAll(tags);
    }

    /** Advances to the next version number and returns it. */
    int nextVersion() {
        currentVersion++;
        updatedAt = Instant.now();
        return currentVersion;
    }
}
