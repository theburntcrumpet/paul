import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ExportJob, ExportSettings, PdfResult } from '../api/client'
import { BOOK } from '../test/fixtures'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

const SETTINGS: ExportSettings = {
  options: {
    author: '',
    rights: '',
    trimSize: 'T6X9',
    paper: 'CREAM',
    chapterStart: 'ANY',
    tableOfContents: true,
    font: 'CRIMSON_TEXT',
    fontSize: 12,
  },
  available: true,
  trimSizes: [
    { id: 'T5X8', label: '5 × 8 in', width: 5, height: 8 },
    { id: 'T6X9', label: '6 × 9 in', width: 6, height: 9 },
  ],
  fonts: [
    { id: 'CRIMSON_TEXT', label: 'Crimson Text' },
    { id: 'TEX_GYRE_PAGELLA', label: 'TeX Gyre Pagella' },
  ],
  cover: null,
}

const PDF: PdfResult = {
  fileName: 'book.pdf',
  fileSize: 1_258_291,
  pageCount: 108,
  trimSize: 'T6X9',
  paper: 'CREAM',
  innerMargin: 0.8,
  outerMargin: 0.6,
  fonts: [
    { name: 'CrimsonText-Regular', embedded: true },
    { name: 'CrimsonText-Italic', embedded: true },
  ],
  allFontsEmbedded: true,
  quoteWarnings: 0,
  warnings: [],
}

function job(overrides: Partial<ExportJob>): ExportJob {
  return {
    id: 7,
    format: 'PDF',
    status: 'SUCCEEDED',
    step: 4,
    steps: 4,
    stepLabel: 'Done',
    versionNo: 3,
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    error: null,
    result: PDF,
    ...overrides,
  }
}

function server({
  settings = SETTINGS,
  jobs = [] as ExportJob[],
  warnings = [] as unknown[],
} = {}) {
  const state = { settings, jobs }
  const api = mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(BOOK),
    'GET /api/books/1/export/settings': () => jsonResponse(state.settings),
    'PUT /api/books/1/export/settings': (init) => {
      const options = sentJson(init) as ExportSettings['options']
      if (!options.author.trim()) {
        return jsonResponse(
          {
            code: 'INVALID_EXPORT_OPTIONS',
            message: 'Enter the author name for the title page',
          },
          400,
        )
      }
      state.settings = { ...state.settings, options }
      return jsonResponse(state.settings)
    },
    'GET /api/books/1/export/typography': () => jsonResponse({ version: 3, warnings }),
    'GET /api/books/1/export/jobs': () => jsonResponse(state.jobs),
    'POST /api/books/1/export/jobs': (init) => {
      const { format } = sentJson(init) as { format: 'PDF' | 'EPUB' }
      const started = job({
        id: 8,
        format,
        status: 'RUNNING',
        step: 2,
        stepLabel: 'Typesetting',
        result: null,
      })
      state.jobs = [started, ...state.jobs]
      return jsonResponse(started, 202)
    },
    'PUT /api/books/1/export/cover': () => {
      const cover = { type: 'PNG', width: 500, height: 800, size: 1234, warnings: ['Too small.'] }
      state.settings = { ...state.settings, cover: cover as ExportSettings['cover'] }
      return jsonResponse(cover)
    },
    'DELETE /api/books/1/export/cover': () => {
      state.settings = { ...state.settings, cover: null }
      return jsonResponse(undefined, 204)
    },
  })
  return { api, state }
}

describe('export page', () => {
  it('exports a PDF, follows its progress and offers the download and cover size', async () => {
    const { api, state } = server()
    renderApp('/books/1/export')

    expect(
      await screen.findByRole('heading', { name: 'Export “A Shag for Christmas”' }),
    ).toBeInTheDocument()
    expect(await screen.findByText(/quotes balance in every paragraph/)).toBeInTheDocument()
    expect(screen.getByText('Nothing exported yet.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Author name'), 'Matt Crumpet')
    expect(screen.getByLabelText('Copyright line')).toHaveAttribute(
      'placeholder',
      `© ${new Date().getFullYear()} Matt Crumpet. All rights reserved.`,
    )
    await userEvent.selectOptions(screen.getByLabelText('Trim size'), 'T5X8')
    await userEvent.click(screen.getByLabelText('On a right-hand page (adds blank pages)'))
    await userEvent.click(screen.getByRole('button', { name: 'Export paperback PDF' }))

    const put = api.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(sentJson(put?.[1])).toEqual({
      ...SETTINGS.options,
      author: 'Matt Crumpet',
      trimSize: 'T5X8',
      chapterStart: 'RIGHT',
    })
    const exports = screen.getByRole('list', { name: 'Exports' })
    expect(await within(exports).findByRole('status')).toHaveTextContent(
      'Step 2 of 4: Typesetting…',
    )
    expect(screen.getByRole('button', { name: 'Exporting PDF…' })).toBeDisabled()

    // The page polls until the export finishes.
    state.jobs = [job({ id: 8 })]
    const download = await screen.findByRole('link', { name: 'Download PDF' }, { timeout: 4000 })
    expect(download).toHaveAttribute('href', '/api/books/1/export/jobs/8/download')
    expect(screen.getByText(/108 pages · 1.2 MB/)).toBeInTheDocument()
    expect(screen.getByText('✓ All 2 fonts are embedded, as KDP requires.')).toBeInTheDocument()

    const coverSize = screen.getByLabelText('Cover size')
    expect(coverSize).toHaveTextContent('Spine width0.27 in (6.9 mm)')
    expect(coverSize).toHaveTextContent('Full cover12.52 in (318.0 mm) × 9.25 in (235.0 mm)')
    expect(coverSize).toHaveTextContent('At 300 DPI3756 × 2775 px')
    await userEvent.clear(screen.getByLabelText('Pages'))
    await userEvent.type(screen.getByLabelText('Pages'), '60')
    expect(
      screen.getByText(/only allows spine text on books with more than 79 pages/),
    ).toBeVisible()
  })

  it('asks for the author name before exporting', async () => {
    const { api } = server()
    renderApp('/books/1/export')

    await userEvent.click(await screen.findByRole('button', { name: 'Export Kindle EPUB' }))

    expect(await screen.findByText('Enter the author name for the title page')).toBeVisible()
    expect(screen.getByLabelText('Author name')).toHaveAttribute('aria-invalid', 'true')
    expect(
      api.mock.calls.some(([url, init]) => init?.method === 'POST' && String(url).includes('jobs')),
    ).toBe(false)
  })

  it('explains when exporting is not available', async () => {
    server({ settings: { ...SETTINGS, available: false } })
    renderApp('/books/1/export')

    expect(await screen.findByText(/Exporting isn’t available here/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Export paperback PDF' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Export Kindle EPUB' })).toBeDisabled()
  })

  it('lists paragraphs with unbalanced quotes', async () => {
    server({
      warnings: [
        {
          line: 12,
          chapter: 'Chapter 1 – 24th December',
          excerpt: '“Hello,',
          opening: 1,
          closing: 0,
        },
      ],
    })
    renderApp('/books/1/export')

    const list = await screen.findByRole('list', { name: 'Unbalanced quotes' })
    expect(list).toHaveTextContent('Chapter 1 – 24th December · line 12 · 1 “ and 0 ”')
    expect(list).toHaveTextContent('“Hello,')
    expect(screen.getByText(/1 paragraph has unbalanced quotes/)).toBeVisible()
  })

  it('shows failed exports with their log, and EPUBCheck problems', async () => {
    server({
      jobs: [
        job({
          id: 3,
          format: 'EPUB',
          result: {
            fileName: 'book.epub',
            fileSize: 300_000,
            valid: false,
            errors: 1,
            warnings: 0,
            messages: [{ severity: 'ERROR', message: 'Bad markup', location: 'EPUB/ch1.xhtml:3' }],
            cover: true,
            quoteWarnings: 0,
          },
        }),
        job({
          id: 2,
          status: 'FAILED',
          error: 'XeLaTeX couldn’t typeset the book',
          result: { log: '! LaTeX Error: oops' },
        }),
      ],
    })
    renderApp('/books/1/export')

    const epub = await screen.findByRole('listitem', { name: 'Kindle EPUB export 3' })
    expect(epub).toHaveTextContent('✗ EPUBCheck found 1 error; KDP may reject it.')
    expect(epub).toHaveTextContent('ERROR Bad markup (EPUB/ch1.xhtml:3)')
    expect(epub).toHaveTextContent('with cover')
    const failed = screen.getByRole('listitem', { name: 'Paperback PDF export 2' })
    expect(failed).toHaveTextContent('✗ XeLaTeX couldn’t typeset the book')
    await userEvent.click(within(failed).getByText('Details'))
    expect(within(failed).getByText('! LaTeX Error: oops')).toBeVisible()
    expect(screen.getByText(/Export the PDF to fill in the page count/)).toBeVisible()
  })

  it('uploads and removes the Kindle cover', async () => {
    const { api } = server()
    renderApp('/books/1/export')

    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'cover.png', {
      type: 'image/png',
    })
    await userEvent.upload(await screen.findByLabelText('Choose cover image…'), file)

    expect(await screen.findByText('Cover: 500 × 800 px PNG')).toBeVisible()
    expect(screen.getByText('Too small.')).toBeVisible()
    expect(screen.getByRole('img', { name: 'Kindle cover' })).toHaveAttribute(
      'src',
      '/api/books/1/export/cover?v=1',
    )
    const upload = api.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]
    expect(upload?.body).toBe(file)
    expect(upload?.headers).toMatchObject({ 'Content-Type': 'image/png' })

    await userEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
    await waitFor(() => expect(screen.queryByText(/Cover: 500/)).not.toBeInTheDocument())
    expect(screen.getByText(/No cover yet/)).toBeVisible()
  })
})
