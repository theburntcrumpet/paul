import { lazy, Suspense, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { Button, Field, FormError } from '../components/forms'
import { CharacterDetail } from './CharacterDetail'
import { useCast } from './useCast'

// The graph library (React Flow) is large; only load it when the family tree is opened.
const RelationshipGraph = lazy(() =>
  import('./RelationshipGraph').then((m) => ({ default: m.RelationshipGraph })),
)

/** The Characters tab: who's in the book and how they're related. */
export function CharactersPanel({
  bookId,
  initialSelectedId,
}: {
  bookId: number
  /** Open this character straight away (e.g. from a mention in the manuscript). */
  initialSelectedId?: number
}) {
  const actions = useCast(bookId)
  const { cast } = actions
  const [selectedId, setSelectedId] = useState<number | undefined>(initialSelectedId)
  const [filter, setFilter] = useState('')
  const [newName, setNewName] = useState('')
  const [view, setView] = useState<'list' | 'graph'>('list')

  if (cast.isPending) return <p className="p-6 text-muted">Loading characters…</p>
  if (cast.isError)
    return (
      <div className="p-6">
        <FormError>Couldn’t load characters: {cast.error.message}</FormError>
      </div>
    )

  const characters = cast.data.characters
  const selected = characters.find((c) => c.id === selectedId)
  const query = filter.trim().toLowerCase()
  const shown = query
    ? characters.filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          c.aliases.some((a) => a.toLowerCase().includes(query)),
      )
    : characters

  const create = (e: FormEvent) => {
    e.preventDefault()
    actions.create.mutate(
      { name: newName },
      {
        onSuccess: (created) => {
          setNewName('')
          setSelectedId(created.id)
        },
      },
    )
  }
  const createError =
    actions.create.error instanceof ApiError ? actions.create.error.message : undefined

  const switcher = (
    <div
      role="radiogroup"
      aria-label="Show characters as"
      className="flex gap-1 border-b border-line px-3 py-2"
    >
      {(
        [
          ['list', 'List'],
          ['graph', 'Family tree'],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={view === value}
          onClick={() => setView(value)}
          className={`min-h-10 rounded-md px-3 text-sm ${view === value ? 'bg-line font-medium' : 'text-muted hover:bg-line/60'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )

  if (view === 'graph') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {switcher}
        <div className="min-h-0 flex-1">
          <Suspense fallback={<p className="p-6 text-muted">Drawing the family tree…</p>}>
            <RelationshipGraph
              cast={cast.data}
              actions={actions}
              onOpenCharacter={(id) => {
                setSelectedId(id)
                setView('list')
              }}
            />
          </Suspense>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {switcher}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          className={`flex min-h-0 flex-col border-line md:w-72 md:shrink-0 md:border-r ${selected ? 'hidden md:flex' : 'flex flex-1 md:flex-none'}`}
        >
          <form
            onSubmit={create}
            aria-label="New character"
            className="flex items-end gap-2 border-b border-line p-3"
            noValidate
          >
            <div className="flex-1">
              <Field
                label="New character"
                name="new-character"
                placeholder="Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                error={createError}
              />
            </div>
            <Button type="submit" disabled={!newName.trim() || actions.create.isPending}>
              Add
            </Button>
          </form>
          {characters.length > 5 && (
            <div className="border-b border-line p-3">
              <Field
                label="Find"
                name="find-character"
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          )}
          {characters.length === 0 ? (
            <p className="p-4 text-sm text-muted">No characters yet. Add the first one above.</p>
          ) : (
            <ul aria-label="Characters" className="min-h-0 flex-1 overflow-y-auto">
              {shown.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    aria-current={c.id === selectedId ? 'true' : undefined}
                    className={`flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-line/60 ${c.id === selectedId ? 'bg-line' : ''}`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-3 shrink-0 rounded-full border border-line"
                      style={{ background: c.colour ?? 'transparent' }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{c.name}</span>
                      {c.summary && (
                        <span className="block truncate text-sm text-muted">{c.summary}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          className={`min-h-0 flex-1 overflow-y-auto p-4 md:p-6 ${selected ? '' : 'hidden md:block'}`}
        >
          {selected ? (
            <>
              <button
                type="button"
                className="mb-4 text-sm text-accent hover:underline md:hidden"
                onClick={() => setSelectedId(undefined)}
              >
                ← All characters
              </button>
              <h2 className="mb-4 font-serif text-2xl">{selected.name}</h2>
              <CharacterDetail
                character={selected}
                cast={cast.data}
                actions={actions}
                onDeleted={() => setSelectedId(undefined)}
              />
            </>
          ) : (
            <p className="text-muted">Choose a character to see and edit their details.</p>
          )}
        </div>
      </div>
    </div>
  )
}
