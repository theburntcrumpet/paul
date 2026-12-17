import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, ApiError, type Book, type Character, type Manuscript } from '../api/client'
import { Dialog } from '../components/Dialog'
import { Button, FormError } from '../components/forms'
import { CharacterCard } from '../characters/CharacterCard'
import { CharactersPanel } from '../characters/CharactersPanel'
import { NotesPanel } from '../documents/NotesPanel'
import { WhiteboardsPanel } from '../documents/WhiteboardsPanel'
import { castKey } from '../characters/useCast'
import { ChapterOutline } from '../editor/ChapterOutline'
import { CheckControls } from '../editor/CheckControls'
import { HistoryPanel } from '../editor/HistoryPanel'
import { MarkdownEditor, type MarkdownEditorHandle } from '../editor/MarkdownEditor'
import { activeEntry, parseOutline, type OutlineEntry } from '../editor/outline'
import { characterMentions } from '../editor/mentions'
import { useLanguageChecking } from '../editor/useLanguageChecking'
import { useManuscriptSync, type SaveState } from '../editor/useManuscriptSync'
import { wordCount } from '../editor/wordCount'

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
  const editor = useRef<MarkdownEditorHandle>(null)
  const [outline, setOutline] = useState<OutlineEntry[]>(() => parseOutline(manuscript.content))
  const [words, setWords] = useState(() => wordCount(manuscript.content))
  const [topLine, setTopLine] = useState(1)
  const [chaptersOpen, setChaptersOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.some((t) => t.id === params.get('tab'))
    ? (params.get('tab') as Tab)
    : 'manuscript'
  const showTab = (next: Tab, characterId?: number) =>
    setParams(
      next === 'manuscript'
        ? {}
        : { tab: next, ...(characterId ? { character: String(characterId) } : {}) },
      { replace: true },
    )
  const linkedCharacter = Number(params.get('character')) || undefined

  // Character mentions: underline names in the manuscript; clicking one opens a card.
  const cast = useQuery({ queryKey: castKey(book.id), queryFn: () => api.characters.cast(book.id) })
  const [openCharacterId, setOpenCharacterId] = useState<number>()
  const castCharacters = useRef<Character[]>([])
  useEffect(() => {
    castCharacters.current = cast.data?.characters ?? []
    editor.current?.refreshMentions()
  }, [cast.data])
  // The extension only reads castCharacters.current when it runs, never during render.
  // oxlint-disable-next-line react/refs
  const [mentions] = useState(() =>
    characterMentions({ characters: castCharacters, onOpen: setOpenCharacterId }),
  )
  const openCharacter = cast.data?.characters.find((c) => c.id === openCharacterId)
  const wide = useMediaQuery('(min-width: 1024px)')
  const analyseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const analyse = useCallback(() => {
    const text = editor.current?.getText()
    if (text === undefined) return
    setOutline(parseOutline(text))
    setWords(wordCount(text))
  }, [])

  const sync = useManuscriptSync({
    bookId: book.id,
    title: book.title,
    initial: manuscript,
    editor,
    onReplaced: analyse,
  })

  const checking = useLanguageChecking(book, editor)

  const onEdit = useCallback(() => {
    sync.edited()
    clearTimeout(analyseTimer.current)
    analyseTimer.current = setTimeout(analyse, ANALYSE_DELAY_MS)
  }, [analyse, sync])

  useEffect(() => () => clearTimeout(analyseTimer.current), [])

  const jump = (entry: OutlineEntry) => {
    setChaptersOpen(false)
    editor.current?.jumpTo(entry.from)
  }

  const active = activeEntry(outline, topLine)
  const { state } = sync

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
        <span className="text-sm text-muted">
          {new Intl.NumberFormat('en-GB').format(words)} {words === 1 ? 'word' : 'words'}
        </span>
        <SaveStatus state={state} />
        <div className="flex gap-2">
          <Button variant="secondary" className="lg:hidden" onClick={() => setChaptersOpen(true)}>
            Chapters
          </Button>
          <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
            History
          </Button>
          <a
            href={api.books.downloadUrl(book.id)}
            download
            className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium hover:bg-line/60"
          >
            Download .md
          </a>
          <Link
            to={`/books/${book.id}/export`}
            className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium hover:bg-line/60"
          >
            Export
          </Link>
          <Button onClick={() => void sync.saveNow()} disabled={state.kind === 'saving'}>
            Save
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-4 py-1">
        <Tabs active={tab} onChange={showTab} />
        <CheckControls
          available={checking.available}
          switchedOn={checking.switchedOn}
          status={checking.status}
          language={checking.language}
          languages={checking.languages}
          onToggle={checking.setEnabled}
          onLanguage={checking.setLanguage}
        />
      </div>

      {state.kind === 'conflict' && (
        <Banner tone="warning">
          <span>
            This book was saved on another device (now version {state.currentVersion}) while you
            were editing here. Your changes haven’t been saved yet.
          </span>
          <Button onClick={() => void sync.keepMine()}>Keep mine</Button>
          <Button variant="secondary" onClick={() => void sync.loadLatest()}>
            Load latest (discard mine)
          </Button>
          <Button variant="secondary" onClick={sync.downloadMine}>
            Download mine
          </Button>
        </Banner>
      )}
      {state.kind === 'stale-draft' && (
        <Banner tone="warning">
          <span>
            You have unsaved changes on this device from version {state.draft.baseVersion}, but the
            book has been saved elsewhere since (now version {state.currentVersion}).
          </span>
          <Button onClick={() => void sync.keepMine()}>Use my unsaved changes</Button>
          <Button variant="secondary" onClick={() => void sync.discardDraft()}>
            Discard them
          </Button>
          <Button variant="secondary" onClick={sync.downloadMine}>
            Download them
          </Button>
        </Banner>
      )}
      {sync.notice && <Banner tone="info">{sync.notice.text}</Banner>}

      {/* The manuscript stays mounted while another tab is shown, so autosave keeps working. */}
      <div
        id="tab-manuscript"
        role="tabpanel"
        aria-labelledby="tab-manuscript-button"
        hidden={tab !== 'manuscript'}
        className="flex min-h-0 flex-1"
      >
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
            onSave={() => void sync.saveNow()}
            onUnmount={sync.flushOnUnmount}
            extensions={[checking.extension, mentions]}
            browserSpellcheck={!checking.active}
          />
        </div>
        {wide && openCharacter && cast.data && (
          <aside
            aria-label="Character"
            className="w-80 shrink-0 overflow-y-auto border-l border-line p-4"
          >
            <CharacterCard
              character={openCharacter}
              cast={cast.data}
              onOpen={setOpenCharacterId}
              onClose={() => setOpenCharacterId(undefined)}
              onEdit={() => {
                setOpenCharacterId(undefined)
                showTab('characters', openCharacter.id)
              }}
            />
          </aside>
        )}
      </div>
      {!wide && openCharacter && cast.data && (
        <Dialog open title={openCharacter.name} onClose={() => setOpenCharacterId(undefined)}>
          <CharacterCard
            character={openCharacter}
            cast={cast.data}
            onOpen={setOpenCharacterId}
            onClose={() => setOpenCharacterId(undefined)}
            onEdit={() => {
              setOpenCharacterId(undefined)
              showTab('characters', openCharacter.id)
            }}
          />
        </Dialog>
      )}
      {tab === 'whiteboards' && (
        <div
          id="tab-whiteboards"
          role="tabpanel"
          aria-labelledby="tab-whiteboards-button"
          className="min-h-0 flex-1"
        >
          <WhiteboardsPanel bookId={book.id} />
        </div>
      )}
      {tab === 'notes' && (
        <div
          id="tab-notes"
          role="tabpanel"
          aria-labelledby="tab-notes-button"
          className="min-h-0 flex-1"
        >
          <NotesPanel bookId={book.id} />
        </div>
      )}
      {tab === 'characters' && (
        <div
          id="tab-characters"
          role="tabpanel"
          aria-labelledby="tab-characters-button"
          className="min-h-0 flex-1"
        >
          <CharactersPanel bookId={book.id} initialSelectedId={linkedCharacter} />
        </div>
      )}

      <HistoryPanel
        book={book}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        currentText={sync.currentText}
        currentVersion={sync.baseVersion()}
        onRestore={sync.revertTo}
      />

      <Dialog open={chaptersOpen} title="Chapters" onClose={() => setChaptersOpen(false)}>
        <div className="-mx-5">
          <ChapterOutline entries={outline} active={active} onSelect={jump} />
        </div>
      </Dialog>
    </div>
  )
}

/** Tracks a CSS media query (false where matchMedia isn't available). */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false,
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}

type Tab = 'manuscript' | 'characters' | 'notes' | 'whiteboards'

const TABS: { id: Tab; label: string }[] = [
  { id: 'manuscript', label: 'Manuscript' },
  { id: 'characters', label: 'Characters' },
  { id: 'notes', label: 'Notes' },
  { id: 'whiteboards', label: 'Whiteboards' },
]

function Tabs({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  return (
    <div role="tablist" aria-label="Book sections" className="flex gap-1">
      {TABS.map((t) => (
        <button
          key={t.id}
          id={`tab-${t.id}-button`}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          aria-controls={`tab-${t.id}`}
          onClick={() => onChange(t.id)}
          className={`min-h-11 border-b-2 px-3 text-sm ${
            active === t.id
              ? 'border-accent font-medium'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

function Banner({ tone, children }: { tone: 'warning' | 'info'; children: ReactNode }) {
  const styles =
    tone === 'warning'
      ? 'border-amber-500/40 bg-amber-500/10'
      : 'border-emerald-600/30 bg-emerald-600/10'
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm ${styles}`}
    >
      {children}
    </div>
  )
}

const LABELS: Record<SaveState['kind'], string> = {
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Saving…',
  offline: 'Offline – kept on this device',
  error: 'Couldn’t save – retrying',
  conflict: 'Not saved – changed elsewhere',
  'stale-draft': 'Unsaved changes from earlier',
}

const DOTS: Record<SaveState['kind'], string> = {
  saved: 'bg-emerald-600',
  dirty: 'bg-amber-500',
  saving: 'bg-amber-500 animate-pulse',
  offline: 'bg-red-600',
  error: 'bg-red-600',
  conflict: 'bg-red-600',
  'stale-draft': 'bg-amber-500',
}

export function SaveStatus({ state }: { state: SaveState }) {
  const label = LABELS[state.kind]
  return (
    <span
      role="status"
      aria-label={`Save status: ${label}`}
      title={state.kind === 'error' ? state.message : undefined}
      className="flex items-center gap-2 text-sm text-muted"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${DOTS[state.kind]}`} />
      {label}
    </span>
  )
}
