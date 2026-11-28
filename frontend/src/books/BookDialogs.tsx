import { useId, useState, type FormEvent } from 'react'
import { ApiError, DELETE_CONFIRMATION, type Book } from '../api/client'
import { Dialog } from '../components/Dialog'
import { Button, FormError } from '../components/forms'
import { BookForm } from './BookForm'
import { useDeleteBook, useUpdateBook } from './useBooks'

interface BookDialogProps {
  book: Book
  open: boolean
  onClose: () => void
}

/** Edit title, description and tags. Saving a change creates a new version. */
export function EditBookDialog({ book, open, onClose }: BookDialogProps) {
  const update = useUpdateBook(book.id)
  const close = () => {
    update.reset()
    onClose()
  }
  return (
    <Dialog
      open={open}
      title="Edit details"
      description="Saving a change creates a new version of the book."
      onClose={close}
    >
      <BookForm
        initial={{ title: book.title, description: book.description, tags: book.tags }}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        pending={update.isPending}
        error={update.error}
        onCancel={close}
        onSubmit={(input) => update.mutate(input, { onSuccess: close })}
      />
    </Dialog>
  )
}

/** Permanent delete, guarded by typing "delete me" (checked again by the server). */
export function DeleteBookDialog({ book, open, onClose }: BookDialogProps) {
  const remove = useDeleteBook(book.id)
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const hintId = useId()
  const confirmed = typed.trim().toLowerCase() === DELETE_CONFIRMATION

  const close = () => {
    setTyped('')
    remove.reset()
    onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (confirmed) remove.mutate(typed, { onSuccess: close })
  }
  const error =
    remove.error instanceof ApiError
      ? remove.error.message
      : remove.error
        ? 'Something went wrong.'
        : undefined

  return (
    <Dialog open={open} title="Delete book?" onClose={close}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p>
          This permanently deletes <strong>{book.title}</strong>, every version of it and its files.
          It can’t be undone.
        </p>
        <FormError>{error}</FormError>
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-sm font-medium">
            Type <span className="font-mono">{DELETE_CONFIRMATION}</span> to confirm
          </label>
          <input
            id={inputId}
            aria-describedby={hintId}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="min-h-11 rounded-md border border-line bg-transparent px-3 text-base outline-none focus:border-red-600 focus:ring-2 focus:ring-red-600/30"
          />
          <p id={hintId} className="text-xs text-muted">
            This is here so a book is never deleted by accident.
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={close}>
            Keep book
          </Button>
          <button
            type="submit"
            disabled={!confirmed || remove.isPending}
            className="min-h-11 rounded-md bg-red-700 px-4 text-sm font-medium text-white transition hover:bg-red-800 disabled:opacity-50"
          >
            {remove.isPending ? 'Deleting…' : 'Delete book'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
