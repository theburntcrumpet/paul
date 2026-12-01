import { useId, useState, type FormEvent } from 'react'
import { ApiError, type Cast, type Character } from '../api/client'
import { Button, Field, FormError } from '../components/forms'
import { TagInput } from '../components/TagInput'
import { RELATION_CHOICES, relationsOf, toRelationship, type RelationChoice } from './relations'
import type { useCast } from './useCast'

type CastActions = ReturnType<typeof useCast>

/** Edit one character and their relationships. */
export function CharacterDetail({
  character,
  cast,
  actions,
  onDeleted,
}: {
  character: Character
  cast: Cast
  actions: CastActions
  onDeleted: () => void
}) {
  // Re-key the form when another character is selected, so drafts don't leak between them.
  return (
    <div className="flex flex-col gap-8">
      <CharacterForm
        key={character.id}
        character={character}
        actions={actions}
        onDeleted={onDeleted}
      />
      <Relations character={character} cast={cast} actions={actions} />
    </div>
  )
}

function CharacterForm({
  character,
  actions,
  onDeleted,
}: {
  character: Character
  actions: CastActions
  onDeleted: () => void
}) {
  const descriptionId = useId()
  const colourId = useId()
  const [name, setName] = useState(character.name)
  const [aliases, setAliases] = useState(character.aliases)
  const [summary, setSummary] = useState(character.summary)
  const [description, setDescription] = useState(character.description)
  const [colour, setColour] = useState(character.colour ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const update = actions.update
  const error = update.error instanceof ApiError ? update.error : undefined

  const dirty =
    name !== character.name ||
    aliases.join('\u0000') !== character.aliases.join('\u0000') ||
    summary !== character.summary ||
    description !== character.description ||
    colour !== (character.colour ?? '')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    update.mutate({ id: character.id, input: { name, aliases, summary, description, colour } })
  }

  return (
    <form
      onSubmit={submit}
      aria-label={`Details of ${character.name}`}
      className="flex flex-col gap-4"
      noValidate
    >
      <FormError>
        {error && !['INVALID_NAME', 'CHARACTER_EXISTS'].includes(error.code ?? '')
          ? error.message
          : undefined}
      </FormError>
      <Field
        label="Name"
        name="character-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={
          error?.code === 'INVALID_NAME' || error?.code === 'CHARACTER_EXISTS'
            ? error.message
            : undefined
        }
      />
      <TagInput label="Also known as" value={aliases} onChange={setAliases} maxLength={120} />
      <Field
        label="Summary"
        name="character-summary"
        maxLength={300}
        placeholder="One line, e.g. “Landlord of the Red Lion”"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={descriptionId} className="text-sm font-medium">
          Description
        </label>
        <textarea
          id={descriptionId}
          rows={8}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Appearance, history, voice… (markdown)"
          className="rounded-md border border-line bg-transparent px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
      </div>
      <div className="flex items-center gap-3">
        <label htmlFor={colourId} className="text-sm font-medium">
          Colour
        </label>
        <input
          id={colourId}
          type="color"
          value={colour || '#8a4b2a'}
          onChange={(e) => setColour(e.target.value)}
          className="h-11 w-14 cursor-pointer rounded-md border border-line bg-transparent"
        />
        {colour ? (
          <button
            type="button"
            className="text-sm text-accent hover:underline"
            onClick={() => setColour('')}
          >
            No colour
          </button>
        ) : (
          <span className="text-sm text-muted">None</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!dirty || update.isPending || !name.trim()}>
          {update.isPending ? 'Saving…' : 'Save character'}
        </Button>
        {!confirmDelete ? (
          <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
            Delete…
          </Button>
        ) : (
          <span
            role="alertdialog"
            aria-label="Confirm delete"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="text-sm">Delete {character.name} and their relationships?</span>
            <button
              type="button"
              className="min-h-11 rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800"
              onClick={() => actions.remove.mutate(character.id, { onSuccess: onDeleted })}
            >
              Delete {character.name}
            </button>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Keep
            </Button>
          </span>
        )}
      </div>
    </form>
  )
}

function Relations({
  character,
  cast,
  actions,
}: {
  character: Character
  cast: Cast
  actions: CastActions
}) {
  const relations = relationsOf(character.id, cast.relationships, cast.characters)
  const others = cast.characters.filter((c) => c.id !== character.id)
  const [choice, setChoice] = useState<RelationChoice>('PARENT_OF')
  const [otherId, setOtherId] = useState<number>()
  const [label, setLabel] = useState('')
  const relate = actions.relate
  const choiceId = useId()
  const otherFieldId = useId()

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (otherId === undefined) return
    relate.mutate(
      { ...toRelationship(choice, character.id, otherId), label: choice === 'OTHER' ? label : '' },
      { onSuccess: () => setLabel('') },
    )
  }

  return (
    <section aria-labelledby={`${choiceId}-heading`}>
      <h3
        id={`${choiceId}-heading`}
        className="text-sm font-medium tracking-wide text-muted uppercase"
      >
        Relationships
      </h3>
      {relations.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None yet.</p>
      ) : (
        <ul
          aria-label={`Relationships of ${character.name}`}
          className="mt-2 divide-y divide-line rounded-lg border border-line"
        >
          {relations.map(({ relationship, other, phrase }) => (
            <li key={relationship.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span>
                {phrase} <strong>{other.name}</strong>
              </span>
              <button
                type="button"
                aria-label={`Remove: ${phrase} ${other.name}`}
                className="rounded px-2 text-muted hover:text-ink"
                onClick={() => actions.unrelate.mutate(relationship.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {others.length > 0 ? (
        <form
          onSubmit={add}
          aria-label="Add a relationship"
          className="mt-3 flex flex-wrap items-end gap-2"
          noValidate
        >
          <div className="flex flex-col gap-1">
            <label htmlFor={choiceId} className="text-sm font-medium">
              {character.name} is…
            </label>
            <select
              id={choiceId}
              value={choice}
              onChange={(e) => setChoice(e.target.value as RelationChoice)}
              className="min-h-11 rounded-md border border-line bg-transparent px-2"
            >
              {RELATION_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          {choice === 'OTHER' && (
            <div className="w-40">
              <Field
                label="Relationship"
                name="relationship-label"
                placeholder="e.g. mentor"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor={otherFieldId} className="text-sm font-medium">
              {choice === 'OTHER' ? 'with' : 'Character'}
            </label>
            <select
              id={otherFieldId}
              value={otherId ?? ''}
              onChange={(e) => setOtherId(e.target.value ? Number(e.target.value) : undefined)}
              className="min-h-11 rounded-md border border-line bg-transparent px-2"
            >
              <option value="">Choose…</option>
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="submit"
            disabled={
              otherId === undefined || relate.isPending || (choice === 'OTHER' && !label.trim())
            }
          >
            Add
          </Button>
          {relate.error && <FormError>{relate.error.message}</FormError>}
        </form>
      ) : (
        <p className="mt-2 text-sm text-muted">Add another character to relate them.</p>
      )}
    </section>
  )
}
