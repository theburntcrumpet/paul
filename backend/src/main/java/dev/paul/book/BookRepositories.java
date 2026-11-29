package dev.paul.book;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

interface BookRepository extends JpaRepository<Book, Long> {

    List<Book> findAllByOrderByUpdatedAtDesc();
}

interface BookVersionRepository extends JpaRepository<BookVersion, Long> {

    Optional<BookVersion> findByBookIdAndVersionNo(Long bookId, int versionNo);

    List<BookVersion> findByBookIdOrderByVersionNoDesc(Long bookId);

    long countByBookId(Long bookId);
}
