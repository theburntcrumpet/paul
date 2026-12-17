import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  api,
  ApiError,
  type ExportFormat,
  type ExportJob,
  type ExportOptions,
  type ExportSettings,
} from '../api/client'
import { Button, Field, FormError } from '../components/forms'
import { CoverCalculator } from './CoverCalculator'
import { CoverUpload } from './CoverUpload'
import { ExportJobs } from './ExportJobs'
import { Heading } from './Heading'
import { exportKeys, latestSucceeded } from './keys'
import { TypographyReport } from './TypographyReport'

const POLL_MS = 1000

/** Publishing: options, a typography check, the Kindle cover, exports and the cover calculator. */
export function ExportPage() {
  const id = Number(useParams().bookId)
  const keys = exportKeys(id)
  const book = useQuery({ queryKey: ['book', id], queryFn: () => api.books.get(id) })
  const settings = useQuery({ queryKey: keys.settings, queryFn: () => api.exports.settings(id) })
  const jobs = useQuery({
    queryKey: keys.jobs,
    queryFn: () => api.exports.jobs(id),
    refetchInterval: (query) =>
      query.state.data?.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING')
        ? POLL_MS
        : false,
  })

  if (book.isError || settings.isError) {
    return (
      <section className="mx-auto max-w-4xl px-4 py-8 md:px-8">
        <FormError>
          Couldn’t load the export options: {(book.error ?? settings.error)?.message}
        </FormError>
      </section>
    )
  }
  if (!book.data || !settings.data) {
    return <p className="p-8 text-muted">Loading the export options…</p>
  }

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 md:px-8">
      <Link to={`/books/${id}`} className="text-sm text-accent hover:underline">
        ← Back to the book
      </Link>
      <h1 className="mt-2 font-serif text-3xl">Export “{book.data.title}”</h1>
      <p className="mt-2 text-muted">
        A paperback PDF for KDP and a Kindle EPUB, typeset from the current manuscript. Straight
        quotes, spaced hyphens and three dots are tidied into curly quotes, en dashes and ellipses
        in the export only.
      </p>
      {!settings.data.available && (
        <p
          role="status"
          className="mt-4 rounded-md border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-sm"
        >
          Exporting isn’t available here: it needs pandoc and XeLaTeX, which come with Paul’s
          container image.
        </p>
      )}

      <TypographyReport bookId={id} />

      <ExportForm
        // Start the form afresh if the saved options change underneath it (e.g. another device).
        key={JSON.stringify(settings.data.options)}
        bookId={id}
        settings={settings.data}
        jobs={jobs.data ?? []}
      />

      <Heading>Exports</Heading>
      {jobs.isError && <FormError>Couldn’t load the exports: {jobs.error.message}</FormError>}
      <ExportJobs bookId={id} jobs={jobs.data ?? []} />

      <Heading>Paperback cover</Heading>
      <CoverCalculator
        // Start again from each new PDF's page count.
        key={latestSucceeded(jobs.data ?? [], 'PDF')?.id ?? 'none'}
        settings={settings.data}
        latestPdf={latestSucceeded(jobs.data ?? [], 'PDF')}
      />
    </section>
  )
}

function ExportForm({
  bookId,
  settings,
  jobs,
}: {
  bookId: number
  settings: ExportSettings
  jobs: ExportJob[]
}) {
  const queryClient = useQueryClient()
  const keys = exportKeys(bookId)
  const [options, setOptions] = useState<ExportOptions>(settings.options)
  const set = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }))
  const ids = { trim: useId(), font: useId(), size: useId() }

  const start = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const saved = await api.exports.saveSettings(bookId, options)
      queryClient.setQueryData(keys.settings, saved)
      return api.exports.start(bookId, format)
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: keys.jobs }),
  })
  const busy = (format: ExportFormat) =>
    jobs.some((j) => j.format === format && (j.status === 'QUEUED' || j.status === 'RUNNING'))
  const [year] = useState(() => new Date().getFullYear())
  const defaultRights = `© ${year} ${options.author.trim() || 'Author'}. All rights reserved.`
  const exportButton = (format: ExportFormat, label: string) => (
    <Button
      onClick={() => start.mutate(format)}
      disabled={!settings.available || start.isPending || busy(format)}
    >
      {busy(format) ? `Exporting ${format}…` : label}
    </Button>
  )

  return (
    <form aria-label="Export options" onSubmit={(e) => e.preventDefault()} noValidate>
      <Heading>The book</Heading>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <Field
          label="Author name"
          name="author"
          autoComplete="off"
          required
          value={options.author}
          onChange={(e) => set('author', e.target.value)}
          error={
            start.error instanceof ApiError && start.error.code === 'INVALID_EXPORT_OPTIONS'
              ? start.error.message
              : undefined
          }
        />
        <Field
          label="Copyright line"
          name="rights"
          autoComplete="off"
          placeholder={defaultRights}
          value={options.rights}
          onChange={(e) => set('rights', e.target.value)}
        />
      </div>
      <Check
        label="Include a contents page"
        checked={options.tableOfContents}
        onChange={(v) => set('tableOfContents', v)}
      />

      <Heading>Paperback (PDF)</Heading>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <Select
          id={ids.trim}
          label="Trim size"
          value={options.trimSize}
          onChange={(v) => set('trimSize', v as ExportOptions['trimSize'])}
          options={settings.trimSizes.map((t) => ({ value: t.id, label: t.label }))}
        />
        <Select
          id={ids.font}
          label="Font"
          value={options.font}
          onChange={(v) => set('font', v as ExportOptions['font'])}
          options={settings.fonts.map((f) => ({ value: f.id, label: f.label }))}
        />
        <Select
          id={ids.size}
          label="Text size"
          value={String(options.fontSize)}
          onChange={(v) => set('fontSize', Number(v))}
          options={[10, 11, 12].map((s) => ({ value: String(s), label: `${s} pt` }))}
        />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Radios
          legend="Paper"
          name="paper"
          value={options.paper}
          onChange={(v) => set('paper', v as ExportOptions['paper'])}
          options={[
            { value: 'CREAM', label: 'Cream' },
            { value: 'WHITE', label: 'White' },
          ]}
        />
        <Radios
          legend="Chapters start"
          name="chapterStart"
          value={options.chapterStart}
          onChange={(v) => set('chapterStart', v as ExportOptions['chapterStart'])}
          options={[
            { value: 'ANY', label: 'On the next page' },
            { value: 'RIGHT', label: 'On a right-hand page (adds blank pages)' },
          ]}
        />
      </div>
      <p className="mt-2 text-sm text-muted">
        Margins follow the trim size, and the inside margin grows with the page count as KDP
        requires.
      </p>

      <Heading>Kindle (EPUB)</Heading>
      <CoverUpload bookId={bookId} cover={settings.cover} />

      <div className="mt-8 flex flex-wrap gap-2">
        {exportButton('PDF', 'Export paperback PDF')}
        {exportButton('EPUB', 'Export Kindle EPUB')}
      </div>
      {start.error &&
        !(start.error instanceof ApiError && start.error.code === 'INVALID_EXPORT_OPTIONS') && (
          <div className="mt-3">
            <FormError>{start.error.message}</FormError>
          </div>
        )}
    </form>
  )
}

function Select({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 rounded-md border border-line bg-transparent px-2"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function Radios({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string
  name: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="size-4 accent-[var(--color-accent)]"
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  )
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-[var(--color-accent)]"
      />
      {label}
    </label>
  )
}
