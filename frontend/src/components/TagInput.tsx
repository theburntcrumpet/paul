import { useId, useState, type KeyboardEvent } from 'react'

interface TagInputProps {
  label: string
  value: string[]
  onChange: (tags: string[]) => void
  max?: number
  maxLength?: number
}

/**
 * Tags as removable chips. Type and press Enter or comma to add; Backspace on an empty field
 * removes the last tag. Duplicates (ignoring case) are skipped, matching the server.
 */
export function TagInput({ label, value, onChange, max = 20, maxLength = 40 }: TagInputProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const [draft, setDraft] = useState('')

  /** Adds several tags in one change (so pasting "a, b, c" keeps all three). */
  const addAll = (raws: string[]) => {
    const next = [...value]
    for (const raw of raws) {
      const tag = raw.trim().replace(/\s+/g, ' ').slice(0, maxLength)
      if (!tag || next.length >= max) continue
      if (next.some((t) => t.toLowerCase() === tag.toLowerCase())) continue
      next.push(tag)
    }
    if (next.length !== value.length) onChange(next)
  }

  const add = (raw: string) => {
    setDraft('')
    addAll([raw])
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-line px-2 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30">
        <ul aria-label={`${label} added`} className="contents">
          {value.map((tag) => (
            <li
              key={tag}
              className="flex items-center gap-1 rounded-full bg-line px-2.5 py-1 text-sm"
            >
              {tag}
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                className="-mr-1 rounded-full px-1 text-muted hover:text-ink"
                onClick={() => onChange(value.filter((t) => t !== tag))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <input
          id={id}
          aria-describedby={hintId}
          className="min-w-24 flex-1 bg-transparent px-1 text-base outline-none"
          value={draft}
          maxLength={maxLength}
          disabled={value.length >= max}
          onChange={(e) => {
            const next = e.target.value
            if (next.includes(',')) {
              addAll(next.split(',').slice(0, -1))
              setDraft(next.slice(next.lastIndexOf(',') + 1))
            } else {
              setDraft(next)
            }
          }}
          onKeyDown={onKeyDown}
          onBlur={() => add(draft)}
        />
      </div>
      <p id={hintId} className="text-xs text-muted">
        Press Enter or comma to add a tag.
      </p>
    </div>
  )
}
