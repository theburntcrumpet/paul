package dev.paul.export;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

interface ExportSettingsRepository extends JpaRepository<ExportSettings, Long> {

    /** The options this user saved most recently on any book. */
    Optional<ExportSettings> findFirstByUpdatedByOrderByUpdatedAtDesc(Long updatedBy);
}

interface ExportJobRepository extends JpaRepository<ExportJob, Long> {

    List<ExportJob> findByBookIdOrderByIdDesc(long bookId);

    Optional<ExportJob> findByIdAndBookId(long id, long bookId);

    List<ExportJob> findByStatusIn(Collection<ExportJob.Status> statuses);
}
