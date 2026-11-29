import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { api, type Book, type BookVersionSummary } from '../api/client'
import { relativeTime } from '../books/relativeTime'
import { Dialog } from '../components/Dialog'
import { Button, FormError } from '../components/forms'
import { lineDiff } from './lineDiff'

const KIND_LABEL: Record<BookVersionSummary['kind'], string> = {
  CREATE: 'Created',
  METADATA: 'Details edited',
  AUTOSAVE: 'Autosave',
  MANUAL: 'Saved',
  REVERT: 'Restored',
}

const KEEP_OPTIONS = [-1, 10, 25, 50, 100, 250]

interface HistoryPanelProps {
  book: Book
  open: boolean
  onClose: () => void
  /** The text currently in the editor, to compare against. */
  currentText: () => string
  currentVersion: number
  onRestore: (version: number) => Promise<void>
}

/** Version history: compare, download, restore, and how many versions to keep. */
export function HistoryPanel({
  book,
  open,
  onClose,
  currentText,
  currentVersion,
  onRestore,
}: HistoryPanelProps) {
  const versions = useQuery({
    queryKey: ['versions', book.id],
    queryFn: () => api.books.versions(book.id),
    enabled: open,
  })
  const [selected, setSelected] = useState<number>()

  const close = () => {
    setSelected(undefined)
    onClose()
  }

  return (
    <Dialog open={open} title="Version history" onClose={close} size="wide">
      {selected === undefined ? (
        <>
          <KeepSetting book={book} />
          {versions.isPending && <p className="mt-4 text-muted">Loading versions…</p>}
          {versions.isError && (
            <FormError>Couldn’t load the history: {versions.error.message}</FormError>
          )}
          {versions.data && (
            <ol
              aria-label="Versions"
              className="mt-4 divide-y divide-line rounded-lg border border-line"
            >
              {versions.data.map((v) => (
                <li key={v.version} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      v{v.version} · {KIND_LABEL[v.kind]}
                      {v.version === currentVersion && (
                        <span className="ml-2 rounded-full bg-emerald-600/15 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-300">
                          Current
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-muted">
                      <time dateTime={v.createdAt}>{relativeTime(v.createdAt)}</time>
                      {v.createdBy && ` · ${v.createdBy}`} ·{' '}
                      {new Intl.NumberFormat('en-GB').format(v.wordCount)} words
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {v.version !== currentVersion && (
                      <Button
                        variant="secondary"
                        aria-label={`Compare version ${v.version}`}
                        onClick={() => setSelected(v.version)}
                      >
                        Compare
                      </Button>
                    )}
                    <a
                      href={api.books.downloadUrl(book.id, v.version)}
                      download
                      aria-label={`Download version ${v.version}`}
                      className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium hover:bg-line/60"
                    >
                      Download
                    </a>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : (
        <CompareVersion
          bookId={book.id}
          version={selected}
          currentVersion={currentVersion}
          currentText={currentText}
          onBack={() => setSelected(undefined)}
          onRestore={async () => {
            await onRestore(selected)
            close()
          }}
        />
      )}
    </Dialog>
  )
}

function KeepSetting({ book }: { book: Book }) {
  const queryClient = useQueryClient()
  const id = useId()
  const update = useMutation({
    mutationFn: (keep: number) => api.books.setVersionsToKeep(book.id, keep),
    onSuccess: (updated) => {
      queryClient.setQueryData(['book', book.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['versions', book.id] })
      void queryClient.invalidateQueries({ queryKey: ['books'] })
    },
  })
  const options = KEEP_OPTIONS.includes(book.versionsToKeep)
    ? KEEP_OPTIONS
    : [...KEEP_OPTIONS, book.versionsToKeep].sort((a, b) => (a === -1 ? -1 : b === -1 ? 1 : a - b))
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
      <label htmlFor={id} className="font-medium">
        Versions to keep
      </label>
      <select
        id={id}
        value={book.versionsToKeep}
        disabled={update.isPending}
        onChange={(e) => update.mutate(Number(e.target.value))}
        className="min-h-11 rounded-md border border-line bg-transparent px-2"
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n === -1 ? 'All versions' : `Newest ${n}`}
          </option>
        ))}
      </select>
      <span className="text-muted">
        {book.versionCount} {book.versionCount === 1 ? 'version' : 'versions'} stored. Older ones
        are deleted automatically.
      </span>
      {update.isError && <FormError>{update.error.message}</FormError>}
    </div>
  )
}

function CompareVersion({
  bookId,
  version,
  currentVersion,
  currentText,
  onBack,
  onRestore,
}: {
  bookId: number
  version: number
  currentVersion: number
  currentText: () => string
  onBack: () => void
  onRestore: () => Promise<void>
}) {
  const old = useQuery({
    queryKey: ['version-content', bookId, version],
    queryFn: () => api.books.versionContent(bookId, version),
  })
  const [now] = useState(currentText)
  const diff = useMemo(
    () => (old.data ? lineDiff(old.data.content, now) : undefined),
    [old.data, now],
  )
  const [confirming, setConfirming] = useState(false)
  const restore = useMutation({ mutationFn: onRestore })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={onBack}>
          ← All versions
        </Button>
        <p className="text-sm text-muted">
          Changes from <strong className="text-ink">version {version}</strong> to the text in the
          editor now
          {diff && (
            <>
              : <span className="text-emerald-700 dark:text-emerald-400">+{diff.added}</span> /{' '}
              <span className="text-red-700 dark:text-red-400">−{diff.removed}</span> lines
            </>
          )}
        </p>
      </div>

      {old.isPending && <p className="text-muted">Loading version {version}…</p>}
      {old.isError && (
        <FormError>
          Couldn’t load version {version}: {old.error.message}
        </FormError>
      )}
      {diff && diff.rows.length === 0 && <p className="text-muted">No differences.</p>}
      {diff && diff.rows.length > 0 && (
        <div
          role="region"
          aria-label={`Differences between version ${version} and now`}
          className="max-h-[50dvh] overflow-auto rounded-lg border border-line font-mono text-sm"
        >
          {diff.rows.map((row, i) =>
            row.kind === 'gap' ? (
              <p key={i} className="bg-line/40 px-3 py-1 text-xs text-muted">
                … {row.hidden} unchanged {row.hidden === 1 ? 'line' : 'lines'} …
              </p>
            ) : (
              <p
                key={i}
                className={`whitespace-pre-wrap px-3 py-0.5 ${
                  row.kind === 'added'
                    ? 'bg-emerald-600/10 text-emerald-900 dark:text-emerald-200'
                    : row.kind === 'removed'
                      ? 'bg-red-600/10 text-red-900 line-through decoration-red-600/40 dark:text-red-200'
                      : ''
                }`}
              >
                <span aria-hidden="true" className="mr-2 select-none text-muted">
                  {row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ' '}
                </span>
                <span className="sr-only">
                  {row.kind === 'added' ? 'Added: ' : row.kind === 'removed' ? 'Removed: ' : ''}
                </span>
                {row.text || ' '}
              </p>
            ),
          )}
        </div>
      )}

      {!confirming ? (
        <div>
          <Button onClick={() => setConfirming(true)} disabled={!old.data}>
            Restore version {version}…
          </Button>
        </div>
      ) : (
        <div
          role="alertdialog"
          aria-label="Confirm restore"
          className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4"
        >
          <p>
            The editor will show the text from <strong>version {version}</strong>. Nothing is lost:
            the current text stays in the history as version {currentVersion} (any unsaved changes
            are saved first), and the restore is saved as a new version you can undo the same way.
          </p>
          <p className="text-sm text-muted">Title, description and tags are not changed.</p>
          <FormError>{restore.error ? restore.error.message : undefined}</FormError>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => restore.mutate()} disabled={restore.isPending}>
              {restore.isPending ? 'Restoring…' : `Yes, restore version ${version}`}
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
