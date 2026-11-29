import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BookVersionSummary } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { editorText, typeAtEnd } from '../test/editor'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

const VERSIONS: BookVersionSummary[] = [
  {
    version: 3,
    kind: 'AUTOSAVE',
    title: BOOK.title,
    wordCount: 25,
    createdAt: new Date().toISOString(),
    createdBy: 'writer',
  },
  {
    version: 2,
    kind: 'MANUAL',
    title: BOOK.title,
    wordCount: 3,
    createdAt: '2026-11-20T10:00:00Z',
    createdBy: 'writer',
  },
  {
    version: 1,
    kind: 'CREATE',
    title: BOOK.title,
    wordCount: 0,
    createdAt: '2026-11-01T10:00:00Z',
    createdBy: null,
  },
]

const OLD_TEXT = '# Chapter 1 – 23rd December\n\nAn early draft.'

function server(routes: Parameters<typeof mockApi>[0] = {}) {
  let book = { ...BOOK }
  const api = mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(book),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 }),
    'GET /api/books/1/versions': () => jsonResponse(VERSIONS),
    'GET /api/books/1/versions/2/content': () =>
      jsonResponse({ version: 2, content: OLD_TEXT, wordCount: 3 }),
    'PATCH /api/books/1': (init) => {
      book = { ...book, ...(sentJson(init) as object) }
      return jsonResponse(book)
    },
    ...routes,
  })
  return api
}

async function openHistory() {
  renderApp('/books/1')
  await screen.findByTestId('markdown-editor')
  await userEvent.click(screen.getByRole('button', { name: 'History' }))
  return screen.getByRole('dialog', { name: 'Version history' })
}

describe('version history', () => {
  it('lists versions with what happened, when and by whom', async () => {
    server()
    const dialog = await openHistory()

    const list = await within(dialog).findByRole('list', { name: 'Versions' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('v3 · AutosaveCurrent')
    expect(rows[0]).toHaveTextContent('just now · writer · 25 words')
    expect(rows[1]).toHaveTextContent('v2 · Saved')
    expect(rows[2]).toHaveTextContent('v1 · Created')
    // You can't compare the current version with itself.
    expect(within(rows[0]).queryByRole('button', { name: /Compare/ })).toBeNull()
    expect(within(rows[1]).getByRole('link', { name: 'Download version 2' })).toHaveAttribute(
      'href',
      '/api/books/1/download?version=2',
    )
  })

  it('sets how many versions to keep', async () => {
    const api = server()
    const dialog = await openHistory()

    const keep = within(dialog).getByLabelText('Versions to keep')
    expect(keep).toHaveValue('-1')
    expect(dialog).toHaveTextContent('3 versions stored')

    await userEvent.selectOptions(keep, 'Newest 25')

    await waitFor(() => expect(keep).toHaveValue('25'))
    const patch = api.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(sentJson(patch?.[1])).toEqual({ versionsToKeep: 25 })
  })

  it('compares an old version with the text in the editor', async () => {
    server()
    const dialog = await openHistory()

    await userEvent.click(await within(dialog).findByRole('button', { name: 'Compare version 2' }))

    const region = await within(dialog).findByRole('region', {
      name: 'Differences between version 2 and now',
    })
    expect(region).toHaveTextContent('Removed: An early draft.')
    expect(region).toHaveTextContent('Added: Snow had settled on the village.')
    expect(dialog).toHaveTextContent(
      /Changes from version 2 to the text in the editor now: \+\d+ \/ −\d+ lines/,
    )

    await userEvent.click(within(dialog).getByRole('button', { name: '← All versions' }))
    expect(within(dialog).getByRole('list', { name: 'Versions' })).toBeInTheDocument()
  })

  it('restores a version only after confirming, as a new version', async () => {
    const api = server({
      'POST /api/books/1/versions/2/revert': () => jsonResponse({ version: 4, wordCount: 3 }),
    })
    const dialog = await openHistory()
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Compare version 2' }))
    await within(dialog).findByRole('region')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore version 2…' }))
    const confirm = within(dialog).getByRole('alertdialog', { name: 'Confirm restore' })
    expect(confirm).toHaveTextContent('Nothing is lost')
    expect(confirm).toHaveTextContent('stays in the history as version 3')
    expect(api.mock.calls.some(([url]) => String(url).endsWith('/revert'))).toBe(false)

    await userEvent.click(within(confirm).getByRole('button', { name: 'Yes, restore version 2' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(editorText()).toBe(OLD_TEXT)
    expect(screen.getByText('Restored the text from version 2.')).toBeInTheDocument()
    const revert = api.mock.calls.find(([url]) => String(url).endsWith('/revert'))
    expect(sentJson(revert?.[1])).toEqual({ baseVersion: 3 })
  })

  it('saves unsaved edits before restoring so nothing is lost', async () => {
    const api = server({
      'PUT /api/books/1/content': () => jsonResponse({ version: 4, wordCount: 26 }),
      'POST /api/books/1/versions/2/revert': () => jsonResponse({ version: 5, wordCount: 3 }),
    })
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')
    typeAtEnd(' Unsaved line.')

    await userEvent.click(screen.getByRole('button', { name: 'History' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Compare version 2' }))
    await within(dialog).findByRole('region')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore version 2…' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, restore version 2' }))

    await waitFor(() => expect(editorText()).toBe(OLD_TEXT))
    const calls = api.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`)
    const saveAt = calls.indexOf('PUT /api/books/1/content')
    const revertAt = calls.indexOf('POST /api/books/1/versions/2/revert')
    expect(saveAt).toBeGreaterThan(-1)
    expect(saveAt).toBeLessThan(revertAt)
    expect(sentJson(api.mock.calls[revertAt][1])).toEqual({ baseVersion: 4 })
  })

  it('shows why a restore failed and keeps the text', async () => {
    server({
      'POST /api/books/1/versions/2/revert': () =>
        jsonResponse(
          {
            code: 'VERSION_CONFLICT',
            message: 'This book was changed elsewhere',
            currentVersion: 6,
          },
          409,
        ),
    })
    const dialog = await openHistory()
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Compare version 2' }))
    await within(dialog).findByRole('region')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore version 2…' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, restore version 2' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('changed elsewhere')
    expect(editorText()).toBe(MANUSCRIPT)
  })
})
