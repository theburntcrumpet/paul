import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, ApiError, isVersionConflict, type Book, type Manuscript } from '../api/client'
import { Dialog } from '../components/Dialog'
import { Button, FormError } from '../components/forms'
import { ChapterOutline } from '../editor/ChapterOutline'
import { MarkdownEditor, type MarkdownEditorHandle } from '../editor/MarkdownEditor'
import { activeEntry, parseOutline, type OutlineEntry } from '../editor/outline'
import { wordCount } from '../editor/wordCount'

export type SaveState =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; currentVersion: number }

const ANALYSE_DELAY_MS = 300

export function EditorPage() {
  const { bookId } = useParams()
  const id = Number(bookId)
  const book = useQuery({ queryKey: ['book', id], queryFn: () => api.books.get(id) })
  const manuscript = useQuery({
    queryKey: ['manuscript', id],
    queryFn: () => api.books.content(id),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  if (book.isError || manuscript.isError) {
    const error = book.error ?? manuscript.error
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <section className="mx-auto max-w-3xl px-4 py-8">
        <FormError>
          {notFound
            ? 'This book doesn’t exist any more.'
            : `Couldn’t open the book: ${error?.message}`}
        </FormError>
        <Link to="/" className="mt-4 inline-block text-accent underline">
          Back to the library
        </Link>
      </section>
    )
  }
  if (!book.data || !manuscript.data) {
    return <p className="p-8 text-muted">Opening the book…</p>
  }
  return <Editor key={id} book={book.data} manuscript={manuscript.data} />
}

function Editor({ book, manuscript }: { book: Book; manuscript: Manuscript }) {
  const queryClient = useQueryClient()
  const editor = useRef<MarkdownEditorHandle>(null)
  const base = useRef(manuscript.version)
  const savedText = useRef(manuscript.content)
  const [state, setState] = useState<SaveState>({ kind: 'saved' })
  const [outline, setOutline] = useState<OutlineEntry[]>(() => parseOutline(manuscript.content))
  const [words, setWords] = useState(() => wordCount(manuscript.content))
  const [topLine, setTopLine] = useState(1)
  const [chaptersOpen, setChaptersOpen] = useState(false)
  const analyseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const analyse = useCallback(() => {
    const text = editor.current?.getText() ?? ''
    setOutline(parseOutline(text))
    setWords(wordCount(text))
  }, [])

  const onEdit = useCallback(() => {
    setState((s) => (s.kind === 'saving' || s.kind === 'conflict' ? s : { kind: 'dirty' }))
    clearTimeout(analyseTimer.current)
    analyseTimer.current = setTimeout(analyse, ANALYSE_DELAY_MS)
  }, [analyse])

  useEffect(() => () => clearTimeout(analyseTimer.current), [])

  const save = useCallback(async () => {
    const text = editor.current?.getText() ?? ''
    if (text === savedText.current) {
      setState({ kind: 'saved' })
      return
    }
    setState({ kind: 'saving' })
    try {
      const result = await api.books.saveContent(book.id, base.current, text)
      base.current = result.version
      savedText.current = text
      queryClient.setQueryData<Manuscript>(['manuscript', book.id], {
        version: result.version,
        content: text,
        wordCount: result.wordCount,
      })
      void queryClient.invalidateQueries({ queryKey: ['book', book.id] })
      void queryClient.invalidateQueries({ queryKey: ['books'] })
      setState(editor.current?.getText() === text ? { kind: 'saved' } : { kind: 'dirty' })
    } catch (e) {
      if (isVersionConflict(e)) {
        setState({ kind: 'conflict', currentVersion: e.body.currentVersion })
      } else {
        setState({ kind: 'error', message: e instanceof Error ? e.message : 'Unknown error' })
      }
    }
  }, [book.id, queryClient])

  const loadLatest = useCallback(async () => {
    const latest = await api.books.content(book.id)
    base.current = latest.version
    savedText.current = latest.content
    editor.current?.setText(latest.content)
    queryClient.setQueryData(['manuscript', book.id], latest)
    analyse()
    setState({ kind: 'saved' })
  }, [book.id, queryClient, analyse])

  const jump = (entry: OutlineEntry) => {
    setChaptersOpen(false)
    editor.current?.jumpTo(entry.from)
  }

  const active = activeEntry(outline, topLine)

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2">
        <Link
          to="/"
          className="text-sm text-accent hover:underline"
          aria-label="Back to the library"
        >
          ← Library
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-serif text-xl">{book.title}</h1>
        <span className="text-sm text-muted" aria-live="polite">
          {new Intl.NumberFormat('en-GB').format(words)} {words === 1 ? 'word' : 'words'}
        </span>
        <SaveStatus state={state} />
        <div className="flex gap-2">
          <Button variant="secondary" className="lg:hidden" onClick={() => setChaptersOpen(true)}>
            Chapters
          </Button>
          <a
            href={api.books.downloadUrl(book.id)}
            download
            className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium hover:bg-line/60"
          >
            Download .md
          </a>
          <Button onClick={() => void save()} disabled={state.kind === 'saving'}>
            Save
          </Button>
        </div>
      </header>

      {state.kind === 'conflict' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm"
        >
          <span>
            This book was saved on another device (now version {state.currentVersion}). Your changes
            here haven’t been saved.
          </span>
          <Button variant="secondary" onClick={() => void loadLatest()}>
            Load latest (discard mine)
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Outline"
          className="hidden w-64 shrink-0 overflow-y-auto border-r border-line lg:block"
        >
          <ChapterOutline entries={outline} active={active} onSelect={jump} />
        </aside>
        <div className="min-w-0 flex-1">
          <MarkdownEditor
            ref={editor}
            initialText={manuscript.content}
            ariaLabel={`Manuscript of ${book.title}`}
            onEdit={onEdit}
            onTopLineChange={setTopLine}
            onSave={() => void save()}
          />
        </div>
      </div>

      <Dialog open={chaptersOpen} title="Chapters" onClose={() => setChaptersOpen(false)}>
        <div className="-mx-5">
          <ChapterOutline entries={outline} active={active} onSelect={jump} />
        </div>
      </Dialog>
    </div>
  )
}

export function SaveStatus({ state }: { state: SaveState }) {
  const label = {
    saved: 'Saved',
    dirty: 'Unsaved changes',
    saving: 'Saving…',
    error: 'Couldn’t save',
    conflict: 'Not saved – changed elsewhere',
  }[state.kind]
  const dot = {
    saved: 'bg-emerald-600',
    dirty: 'bg-amber-500',
    saving: 'bg-amber-500 animate-pulse',
    error: 'bg-red-600',
    conflict: 'bg-red-600',
  }[state.kind]
  return (
    <span
      role="status"
      aria-label={`Save status: ${label}`}
      title={state.kind === 'error' ? state.message : undefined}
      className="flex items-center gap-2 text-sm text-muted"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </span>
  )
}
