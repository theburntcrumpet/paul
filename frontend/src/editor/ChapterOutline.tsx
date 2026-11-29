import type { OutlineEntry } from './outline'

interface ChapterOutlineProps {
  entries: OutlineEntry[]
  active?: OutlineEntry
  onSelect: (entry: OutlineEntry) => void
}

/** Chapters (`#`) and sections (`##`) of the manuscript; click to jump. */
export function ChapterOutline({ entries, active, onSelect }: ChapterOutlineProps) {
  if (entries.length === 0) {
    return (
      <p className="px-4 py-3 text-sm text-muted">
        No chapters yet. Start a line with <code className="font-mono">#</code> to add one, e.g.{' '}
        <code className="font-mono">#&nbsp;Chapter&nbsp;1&nbsp;–&nbsp;24th&nbsp;December</code>.
      </p>
    )
  }
  return (
    <nav aria-label="Chapters">
      <ol className="flex flex-col py-2">
        {entries.map((entry) => {
          const isActive = active?.from === entry.from
          return (
            <li key={entry.from}>
              <button
                type="button"
                onClick={() => onSelect(entry)}
                aria-current={isActive ? 'location' : undefined}
                className={`flex w-full min-h-10 flex-col items-start px-4 py-1.5 text-left text-sm transition-colors hover:bg-line/60 ${
                  entry.level === 2 ? 'pl-8 italic' : ''
                } ${isActive ? 'bg-line font-medium' : ''}`}
              >
                <span>{entry.title}</span>
                {entry.subtitle && (
                  <span className="text-xs text-muted not-italic">{entry.subtitle}</span>
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
