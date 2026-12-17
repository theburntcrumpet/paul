package dev.paul.export;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One export of a book to a print PDF or an EPUB. */
@Entity
@Table(name = "export_jobs")
public class ExportJob {

    public enum Format {
        PDF,
        EPUB
    }

    public enum Status {
        QUEUED,
        RUNNING,
        SUCCEEDED,
        FAILED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long id;

    @Column(name = "book_id", nullable = false)
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long bookId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Format format;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    @Column(nullable = false)
    private int step;

    @Column(nullable = false)
    private int steps;

    @Column(name = "step_label", nullable = false, length = 100)
    private String stepLabel;

    @Column(name = "version_no", nullable = false)
    private int versionNo;

    @Column(nullable = false)
    private String options;

    private String result;

    private String error;

    @Column(name = "created_by")
    @JdbcTypeCode(SqlTypes.INTEGER)
    private Long createdBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    protected ExportJob() {}

    ExportJob(long bookId, Format format, int steps, int versionNo, String options, Long createdBy) {
        this.bookId = bookId;
        this.format = format;
        this.status = Status.QUEUED;
        this.step = 0;
        this.steps = steps;
        this.stepLabel = "Waiting to start";
        this.versionNo = versionNo;
        this.options = options;
        this.createdBy = createdBy;
        this.createdAt = Instant.now();
    }

    void progress(int step, int steps, String label) {
        this.status = Status.RUNNING;
        this.step = step;
        this.steps = steps;
        this.stepLabel = label;
    }

    void succeed(String result) {
        this.status = Status.SUCCEEDED;
        this.step = steps;
        this.stepLabel = "Done";
        this.result = result;
        this.finishedAt = Instant.now();
    }

    void fail(String error, String result) {
        this.status = Status.FAILED;
        this.stepLabel = "Failed";
        this.error = error;
        this.result = result;
        this.finishedAt = Instant.now();
    }

    boolean isFinished() {
        return status == Status.SUCCEEDED || status == Status.FAILED;
    }

    public Long getId() {
        return id;
    }

    public long getBookId() {
        return bookId;
    }

    public Format getFormat() {
        return format;
    }

    public Status getStatus() {
        return status;
    }

    public int getStep() {
        return step;
    }

    public int getSteps() {
        return steps;
    }

    public String getStepLabel() {
        return stepLabel;
    }

    public int getVersionNo() {
        return versionNo;
    }

    public String getOptions() {
        return options;
    }

    public String getResult() {
        return result;
    }

    public String getError() {
        return error;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }
}
