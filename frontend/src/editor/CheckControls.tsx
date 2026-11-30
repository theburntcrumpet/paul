import { useId } from 'react'
import type { CheckLanguage } from '../api/client'
import type { CheckerStatus } from './languageCheck'

interface CheckControlsProps {
  available: boolean
  switchedOn: boolean
  status: CheckerStatus
  language: string
  languages: CheckLanguage[]
  onToggle: (on: boolean) => void
  onLanguage: (code: string) => void
}

/** Header controls: spelling & grammar on/off and the book's language. */
export function CheckControls({
  available,
  switchedOn,
  status,
  language,
  languages,
  onToggle,
  onLanguage,
}: CheckControlsProps) {
  const languageId = useId()
  if (!available) {
    return (
      <span className="text-xs text-muted" title="Ask whoever runs Paul to set up LanguageTool">
        Browser spellcheck only
      </span>
    )
  }
  // Offer regional variants (en-GB, en-US, de-DE…) plus whatever the book uses now.
  const options = languages.filter((l) => l.longCode.includes('-') || l.longCode === language)
  if (!options.some((l) => l.longCode === language)) {
    options.unshift({ name: language, code: language, longCode: language })
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="flex min-h-11 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={switchedOn}
          onChange={(e) => onToggle(e.target.checked)}
          className="size-4 accent-[var(--color-accent)]"
        />
        Check spelling &amp; grammar
      </label>
      {switchedOn && (
        <>
          <label htmlFor={languageId} className="sr-only">
            Book language
          </label>
          <select
            id={languageId}
            value={language}
            onChange={(e) => onLanguage(e.target.value)}
            className="min-h-11 max-w-40 rounded-md border border-line bg-transparent px-2"
          >
            {options.map((l) => (
              <option key={l.longCode} value={l.longCode}>
                {l.name}
              </option>
            ))}
          </select>
          {status === 'checking' && (
            <span role="status" aria-label="Checking text" className="text-xs text-muted">
              Checking…
            </span>
          )}
          {status === 'unavailable' && (
            <span role="status" className="text-xs text-red-700 dark:text-red-400">
              Checker unavailable
            </span>
          )}
        </>
      )}
    </div>
  )
}
