import type { Cast, Character } from '../api/client'
import { relationsOf } from './relations'

/** A read-only summary of one character, shown when their name is clicked in the manuscript. */
export function CharacterCard({
  character,
  cast,
  onEdit,
  onClose,
  onOpen,
}: {
  character: Character
  cast: Cast
  onEdit: () => void
  onClose: () => void
  onOpen: (id: number) => void
}) {
  const relations = relationsOf(character.id, cast.relationships, cast.characters)
  return (
    <article aria-label={`About ${character.name}`} className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2
            className="font-serif text-2xl"
            style={{ borderBottom: character.colour ? `3px solid ${character.colour}` : undefined }}
          >
            {character.name}
          </h2>
          {character.summary && <p className="mt-1 text-muted">{character.summary}</p>}
        </div>
        <button
          type="button"
          aria-label="Close character"
          onClick={onClose}
          className="rounded px-2 text-xl text-muted hover:text-ink"
        >
          ×
        </button>
      </header>
      {character.aliases.length > 0 && (
        <p className="text-sm">
          <span className="text-muted">Also known as </span>
          {character.aliases.join(', ')}
        </p>
      )}
      {relations.length > 0 && (
        <ul aria-label="Relationships" className="flex flex-col gap-1 text-sm">
          {relations.map(({ relationship, other, phrase }) => (
            <li key={relationship.id}>
              {phrase}{' '}
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => onOpen(other.id)}
              >
                {other.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {character.description ? (
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{character.description}</p>
      ) : (
        <p className="text-sm text-muted">No description yet.</p>
      )}
      <div>
        <button type="button" onClick={onEdit} className="text-sm text-accent hover:underline">
          Edit in the Characters tab →
        </button>
      </div>
    </article>
  )
}
