import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api, type BookDocument, type DocumentKind } from '../api/client'
import { relativeTime } from '../books/relativeTime'
import { Button, FormError } from '../components/forms'
import type { DocumentSaveState } from './useDocumentSync'

const WORDS: Record<DocumentKind, { one: string; New: string; none: string }> = {
  notes: {
    one: 'note',
    New: 'New note',
    none: 'No notes yet. Keep research, plot ideas and timelines here.',
  },
  whiteboards: {
    one: 'whiteboard',
    New: 'New whiteboard',
    none: 'No whiteboards yet. Sketch maps, plans and anything visual.',
  },
}

/**
 * A list of a book's notes or whiteboards with the selected one open beside it (desktop) or
 * full width (mobile). The editor for one document is supplied by the caller.
 */
export function DocumentsPanel({
  bookId,
  kind,
  renderEditor,
}: {
  bookId: number
  kind: DocumentKind
  renderEditor: (doc: BookDocument, onDeleted: () => void) => ReactNode
}) {
  const queryClient = useQueryClient()
  const words = WORDS[kind]
  const listKey = ['documents', bookId, kind]
  const list = useQuery({ queryKey: listKey, queryFn: () => api.documents.list(bookId, kind) })
  const [selectedId, setSelectedId] = useState<number>()
  const selected = useQuery({
    queryKey: ['document', bookId, kind, selectedId],
    queryFn: () => api.documents.get(bookId, kind, selectedId!),
    enabled: selectedId !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  })
  const create = useMutation({
    mutationFn: () => api.documents.create(bookId, kind),
    onSuccess: (doc) => {
      void queryClient.invalidateQueries({ queryKey: listKey })
      queryClient.setQueryData(['document', bookId, kind, doc.id], doc)
      setSelectedId(doc.id)
    },
  })

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div
        className={`flex min-h-0 flex-col border-line md:w-64 md:shrink-0 md:border-r ${
          selectedId !== undefined ? 'hidden md:flex' : 'flex flex-1 md:flex-none'
        }`}
      >
        <div className="border-b border-line p-3">
          <Button onClick={() => create.mutate()} disabled={create.isPending} className="w-full">
            {words.New}
          </Button>
          {create.error && <FormError>{create.error.message}</FormError>}
        </div>
        {list.isError && <FormError>Couldn’t load: {list.error.message}</FormError>}
        {list.data?.length === 0 && <p className="p-4 text-sm text-muted">{words.none}</p>}
        {list.data && list.data.length > 0 && (
          <ul
            aria-label={kind === 'notes' ? 'Notes' : 'Whiteboards'}
            className="min-h-0 flex-1 overflow-y-auto"
          >
            {list.data.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  aria-current={d.id === selectedId ? 'true' : undefined}
                  className={`flex min-h-12 w-full flex-col items-start px-4 py-2 text-left hover:bg-line/60 ${
                    d.id === selectedId ? 'bg-line' : ''
                  }`}
                >
                  <span className="w-full truncate font-medium">{d.title}</span>
                  <span className="text-xs text-muted">
                    edited <time dateTime={d.updatedAt}>{relativeTime(d.updatedAt)}</time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col ${selectedId === undefined ? 'hidden md:flex' : ''}`}
      >
        {selectedId === undefined && (
          <p className="p-6 text-muted">Choose a {words.one}, or start a new one.</p>
        )}
        {selectedId !== undefined && (
          <>
            <button
              type="button"
              className="px-4 pt-3 text-left text-sm text-accent hover:underline md:hidden"
              onClick={() => setSelectedId(undefined)}
            >
              ← All {kind}
            </button>
            {selected.isPending && <p className="p-6 text-muted">Opening…</p>}
            {selected.isError && (
              <div className="p-4">
                <FormError>Couldn’t open it: {selected.error.message}</FormError>
              </div>
            )}
            {selected.data && (
              <div key={selected.data.id} className="flex min-h-0 flex-1 flex-col">
                {renderEditor(selected.data, () => {
                  setSelectedId(undefined)
                  void queryClient.invalidateQueries({ queryKey: listKey })
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Title (rename), save status and delete for the open document. */
export function DocumentHeader({
  bookId,
  kind,
  doc,
  status,
  onRename,
  onDeleted,
}: {
  bookId: number
  kind: DocumentKind
  doc: BookDocument
  status: ReactNode
  onRename: (title: string) => void
  onDeleted: () => void
}) {
  const [title, setTitle] = useState(doc.title)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.documents.delete(bookId, kind, doc.id),
    onSuccess: onDeleted,
  })

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
      <label className="sr-only" htmlFor={`title-${doc.id}`}>
        Title
      </label>
      <input
        id={`title-${doc.id}`}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          if (title.trim() && title.trim() !== doc.title) onRename(title.trim())
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
        className="min-h-11 min-w-0 flex-1 bg-transparent font-serif text-xl outline-none focus:underline"
      />
      {status}
      {!confirmDelete ? (
        <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
          Delete…
        </Button>
      ) : (
        <span role="alertdialog" aria-label="Confirm delete" className="flex items-center gap-2">
          <button
            type="button"
            className="min-h-11 rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800"
            onClick={() => remove.mutate()}
          >
            Delete “{doc.title}”
          </button>
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
            Keep
          </Button>
        </span>
      )}
    </div>
  )
}

/** Small status label shared by the notes and whiteboard editors. */
export function DocumentStatus({
  state,
  what,
}: {
  state: DocumentSaveState
  what: 'Note' | 'Whiteboard'
}) {
  const label = {
    saved: 'Saved',
    dirty: 'Unsaved changes',
    saving: 'Saving…',
    error: 'Couldn’t save – retrying',
    conflict: 'Not saved – changed elsewhere',
  }[state.kind]
  return (
    <span role="status" aria-label={`${what} save status: ${label}`} className="text-xs text-muted">
      {label}
    </span>
  )
}

/** Banner offering the choices when another device saved first. */
export function ConflictBanner({
  onKeepMine,
  onLoadTheirs,
}: {
  onKeepMine: () => void
  onLoadTheirs: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm"
    >
      <span>This was changed on another device while you were editing.</span>
      <Button onClick={onKeepMine}>Keep mine</Button>
      <Button variant="secondary" onClick={onLoadTheirs}>
        Load theirs (discard mine)
      </Button>
    </div>
  )
}
