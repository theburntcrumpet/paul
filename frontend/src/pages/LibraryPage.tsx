import { useState } from 'react'
import { Link } from 'react-router'
import type { Book } from '../api/client'
import { DeleteBookDialog, EditBookDialog } from '../books/BookDialogs'
import { BookForm } from '../books/BookForm'
import { relativeTime } from '../books/relativeTime'
import { useBooks, useCreateBook } from '../books/useBooks'
import { Dialog } from '../components/Dialog'
import { Button, FormError } from '../components/forms'

export function LibraryPage() {
  const books = useBooks()
  const [creating, setCreating] = useState(false)

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 md:px-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif text-3xl">Library</h1>
        {books.data && books.data.length > 0 && (
          <Button onClick={() => setCreating(true)}>New book</Button>
        )}
      </div>

      {books.isPending && <p className="mt-6 text-muted">Loading your books…</p>}
      {books.isError && (
        <div className="mt-6">
          <FormError>Couldn’t load your books: {books.error.message}</FormError>
        </div>
      )}
      {books.data?.length === 0 && <EmptyLibrary onCreate={() => setCreating(true)} />}
      {books.data && books.data.length > 0 && (
        <ul aria-label="Books" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {books.data.map((book) => (
            <LibraryBook key={book.id} book={book} />
          ))}
        </ul>
      )}

      <NewBookDialog open={creating} onClose={() => setCreating(false)} />
    </section>
  )
}

function EmptyLibrary({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <p className="font-serif text-2xl">No books yet</p>
      <p className="mt-2 max-w-sm text-muted">
        Start a new book. You can change its title, description and tags at any time.
      </p>
      <div className="mt-6">
        <Button onClick={onCreate}>Create your first book</Button>
      </div>
    </div>
  )
}

export function BookCard({ book, actions }: { book: Book; actions?: React.ReactNode }) {
  const words = new Intl.NumberFormat('en-GB').format(book.wordCount)
  return (
    <li className="flex flex-col rounded-xl border border-line p-4">
      <h2 className="font-serif text-xl leading-snug">
        <Link to={`/books/${book.id}`} className="hover:text-accent hover:underline">
          {book.title}
        </Link>
      </h2>
      {book.description && (
        <p className="mt-2 line-clamp-3 text-sm text-muted">{book.description}</p>
      )}
      {book.tags.length > 0 && (
        <ul aria-label={`Tags for ${book.title}`} className="mt-3 flex flex-wrap gap-1.5">
          {book.tags.map((tag) => (
            <li key={tag} className="rounded-full bg-line px-2.5 py-0.5 text-xs">
              {tag}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto pt-4 text-xs text-muted">
        {words} {book.wordCount === 1 ? 'word' : 'words'} · v{book.currentVersion} · updated{' '}
        <time dateTime={book.updatedAt}>{relativeTime(book.updatedAt)}</time>
      </p>
      {actions && <div className="mt-3 flex gap-2 border-t border-line pt-3">{actions}</div>}
    </li>
  )
}

function LibraryBook({ book }: { book: Book }) {
  const [dialog, setDialog] = useState<'edit' | 'delete'>()
  return (
    <>
      <BookCard
        book={book}
        actions={
          <>
            <Button
              variant="secondary"
              aria-label={`Edit details of ${book.title}`}
              onClick={() => setDialog('edit')}
            >
              Edit details
            </Button>
            <Button
              variant="secondary"
              aria-label={`Delete ${book.title}`}
              onClick={() => setDialog('delete')}
            >
              Delete
            </Button>
          </>
        }
      />
      <EditBookDialog book={book} open={dialog === 'edit'} onClose={() => setDialog(undefined)} />
      <DeleteBookDialog
        book={book}
        open={dialog === 'delete'}
        onClose={() => setDialog(undefined)}
      />
    </>
  )
}

function NewBookDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateBook()
  const close = () => {
    create.reset()
    onClose()
  }
  return (
    <Dialog open={open} title="New book" onClose={close}>
      <BookForm
        submitLabel="Create book"
        pendingLabel="Creating…"
        pending={create.isPending}
        error={create.error}
        onCancel={close}
        onSubmit={(input) => create.mutate(input, { onSuccess: close })}
      />
    </Dialog>
  )
}
