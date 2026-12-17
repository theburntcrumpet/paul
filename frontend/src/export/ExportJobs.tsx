import {
  api,
  type EpubResult,
  type ExportFormat,
  type ExportJob,
  type PdfResult,
} from '../api/client'
import { relativeTime } from '../books/relativeTime'

const NAMES: Record<ExportFormat, string> = { PDF: 'Paperback PDF', EPUB: 'Kindle EPUB' }

function megabytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function ExportJobs({ bookId, jobs }: { bookId: number; jobs: ExportJob[] }) {
  if (jobs.length === 0) {
    return <p className="mt-3 text-sm text-muted">Nothing exported yet.</p>
  }
  return (
    <ul aria-label="Exports" className="mt-3 flex flex-col gap-3">
      {jobs.map((job) => (
        <li
          key={job.id}
          aria-label={`${NAMES[job.format]} export ${job.id}`}
          className="rounded-lg border border-line p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-medium">{NAMES[job.format]}</span>
            <span className="text-xs text-muted">
              version {job.versionNo} ·{' '}
              <time dateTime={job.createdAt}>{relativeTime(job.createdAt)}</time>
            </span>
          </div>
          <JobBody bookId={bookId} job={job} />
        </li>
      ))}
    </ul>
  )
}

function JobBody({ bookId, job }: { bookId: number; job: ExportJob }) {
  if (job.status === 'QUEUED' || job.status === 'RUNNING') {
    return (
      <div className="mt-3">
        <progress
          className="h-2 w-full accent-[var(--color-accent)]"
          max={job.steps}
          value={job.step}
          aria-label={`${NAMES[job.format]} progress`}
        />
        <p role="status" className="mt-1 text-sm text-muted">
          Step {job.step} of {job.steps}: {job.stepLabel}…
        </p>
      </div>
    )
  }
  if (job.status === 'FAILED') {
    const log = job.result && 'log' in job.result ? job.result.log : null
    return (
      <div className="mt-2 text-sm">
        <p className="text-red-800 dark:text-red-300">✗ {job.error}</p>
        {log && (
          <details className="mt-2">
            <summary className="cursor-pointer text-muted">Details</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-line/40 p-2 text-xs whitespace-pre-wrap">
              {log}
            </pre>
          </details>
        )}
      </div>
    )
  }
  const download = (
    <a
      href={api.exports.downloadUrl(bookId, job.id)}
      download
      className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-paper hover:opacity-90"
    >
      Download {job.format}
    </a>
  )
  return job.format === 'PDF' ? (
    <PdfDetails result={job.result as PdfResult} download={download} />
  ) : (
    <EpubDetails result={job.result as EpubResult} download={download} />
  )
}

function PdfDetails({ result, download }: { result: PdfResult; download: React.ReactNode }) {
  return (
    <div className="mt-2 flex flex-col gap-2 text-sm">
      <p>
        {result.pageCount} pages · {megabytes(result.fileSize)} · inside margin {result.innerMargin}{' '}
        in, outside {result.outerMargin} in
      </p>
      <p>
        {result.allFontsEmbedded
          ? `✓ All ${result.fonts.length} fonts are embedded, as KDP requires.`
          : '✗ Some fonts aren’t embedded.'}
      </p>
      {result.warnings.map((w) => (
        <p key={w} className="text-amber-800 dark:text-amber-300">
          {w}
        </p>
      ))}
      <div>{download}</div>
    </div>
  )
}

function EpubDetails({ result, download }: { result: EpubResult; download: React.ReactNode }) {
  return (
    <div className="mt-2 flex flex-col gap-2 text-sm">
      <p>
        {megabytes(result.fileSize)} · {result.cover ? 'with cover' : 'no cover'}
      </p>
      <p>
        {result.valid
          ? `✓ EPUBCheck found no errors${result.warnings ? ` (${result.warnings} warnings)` : ''}.`
          : `✗ EPUBCheck found ${result.errors} ${result.errors === 1 ? 'error' : 'errors'}; KDP may reject it.`}
      </p>
      {result.messages.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {result.messages.map((m, i) => (
            <li key={i}>
              <span className="font-medium">{m.severity}</span> {m.message}
              {m.location && <span className="text-muted"> ({m.location})</span>}
            </li>
          ))}
        </ul>
      )}
      <div>{download}</div>
    </div>
  )
}
