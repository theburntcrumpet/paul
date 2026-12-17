import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BookDocument } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { editorText, typeAtEnd } from '../test/editor'
import { jsonResponse, mockFetch, renderApp, sentJson } from '../test/render'
import { DOCUMENT_SAVE_DELAY_MS } from './useDocumentSync'

/** A fake server that stores notes like the real API, including revision checks. */
function server(initial: BookDocument[] = []) {
  const notes = new Map(initial.map((n) => [n.id, { ...n }]))
  let nextId = 50
  const api = mockFetch((url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const route = `${method} ${url}`
    if (route === 'GET /api/auth/me')
      return jsonResponse({ id: 1, username: 'writer', mustChangePassword: false })
    if (route === 'GET /api/health') return jsonResponse({ status: 'ok', version: 'dev' })
    if (route === 'GET /api/books/1') return jsonResponse(BOOK)
    if (route === 'GET /api/books/1/content')
      return jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 })
    if (route === 'GET /api/books/1/notes') {
      return jsonResponse(
        [...notes.values()].map(({ content: _c, ...summary }) => ({
          ...summary,
          createdAt: summary.updatedAt,
        })),
      )
    }
    if (route === 'POST /api/books/1/notes') {
      const note = {
        id: nextId++,
        title: 'Untitled note',
        revision: 1,
        content: '',
        updatedAt: new Date().toISOString(),
      }
      notes.set(note.id, note)
      return jsonResponse(note, 201)
    }
    const match = /^\/api\/books\/1\/notes\/(\d+)$/.exec(url)
    if (match) {
      const note = notes.get(Number(match[1]))
      if (!note) return jsonResponse({ code: 'NOTE_NOT_FOUND' }, 404)
      if (method === 'GET') return jsonResponse(note)
      if (method === 'DELETE') {
        notes.delete(note.id)
        return jsonResponse(undefined, 204)
      }
      const body = sentJson(init) as { baseRevision: number; title?: string; content?: string }
      if (body.baseRevision !== note.revision) {
        return jsonResponse(
          { code: 'REVISION_CONFLICT', message: 'changed', currentRevision: note.revision },
          409,
        )
      }
      Object.assign(note, {
        revision: note.revision + 1,
        title: body.title ?? note.title,
        content: body.content ?? note.content,
        updatedAt: new Date().toISOString(),
      })
      return jsonResponse(note)
    }
    return jsonResponse({ code: 'NOT_MOCKED', message: route }, 404)
  })
  const puts = () =>
    api.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => sentJson(init) as Record<string, unknown>)
  return { api, notes, puts }
}

const note = (id: number, title: string, content: string): BookDocument => ({
  id,
  title,
  revision: 1,
  content,
  updatedAt: new Date().toISOString(),
})

const tick = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))

async function openNotes() {
  const view = renderApp('/books/1?tab=notes')
  await screen.findByRole('tab', { name: 'Notes', selected: true })
  return view
}

// The editor page is lazy-loaded; import it once up front so no single test pays for the cold
// load (slow on CI runners).
beforeAll(async () => {
  await import('../pages/EditorPage')
}, 60_000)
beforeEach(() => jest.useFakeTimers({ advanceTimers: true }))
afterEach(() => jest.useRealTimers())

describe('notes tab', () => {
  it('explains what notes are for when there are none', async () => {
    server()
    await openNotes()
    expect(await screen.findByText(/No notes yet/)).toBeInTheDocument()
  })

  it('creates a note and autosaves what you write', async () => {
    const { notes, puts } = server()
    await openNotes()

    await userEvent.click(await screen.findByRole('button', { name: 'New note' }))
    await screen.findByLabelText('Note: Untitled note')
    typeAtEnd('Remember: the pub has two doors.', 'Note: Untitled note')
    expect(
      await screen.findByRole('status', { name: 'Note save status: Unsaved changes' }),
    ).toBeInTheDocument()

    await tick(DOCUMENT_SAVE_DELAY_MS + 50)

    expect(
      await screen.findByRole('status', { name: 'Note save status: Saved' }),
    ).toBeInTheDocument()
    expect(puts()).toEqual([{ baseRevision: 1, content: 'Remember: the pub has two doors.' }])
    expect(notes.get(50)?.content).toBe('Remember: the pub has two doors.')
  })

  it('renames without tripping over its own saves', async () => {
    const { notes, puts } = server([note(7, 'Ideas', 'one')])
    await openNotes()
    await userEvent.click(await screen.findByRole('button', { name: /Ideas/ }))
    await screen.findByLabelText('Note: Ideas')

    const title = screen.getByLabelText('Title')
    await userEvent.clear(title)
    await userEvent.type(title, 'Plot ideas{Enter}')
    await waitFor(() => expect(notes.get(7)?.title).toBe('Plot ideas'))

    typeAtEnd(' two', 'Note: Ideas')
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)

    expect(
      await screen.findByRole('status', { name: 'Note save status: Saved' }),
    ).toBeInTheDocument()
    expect(puts().map((p) => p.baseRevision)).toEqual([1, 2])
    expect(notes.get(7)).toMatchObject({ title: 'Plot ideas', content: 'one two', revision: 3 })
  })

  it('asks before overwriting a save from another device', async () => {
    const { notes, puts } = server([note(7, 'Timeline', 'v1')])
    await openNotes()
    await userEvent.click(await screen.findByRole('button', { name: /Timeline/ }))
    await screen.findByLabelText('Note: Timeline')

    Object.assign(notes.get(7)!, { revision: 2, content: 'from the laptop' })
    typeAtEnd(' phone edit', 'Note: Timeline')
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('changed on another device')
    expect(notes.get(7)?.content).toBe('from the laptop')

    await userEvent.click(within(alert).getByRole('button', { name: 'Keep mine' }))
    await waitFor(() => expect(notes.get(7)?.content).toBe('v1 phone edit'))
    expect(puts().at(-1)).toMatchObject({ baseRevision: 2 })
  })

  it('can load the other device’s version instead', async () => {
    const { notes } = server([note(7, 'Timeline', 'v1')])
    await openNotes()
    await userEvent.click(await screen.findByRole('button', { name: /Timeline/ }))
    await screen.findByLabelText('Note: Timeline')

    Object.assign(notes.get(7)!, { revision: 2, content: 'from the laptop' })
    typeAtEnd(' phone edit', 'Note: Timeline')
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)
    await userEvent.click(await screen.findByRole('button', { name: /Load theirs/ }))

    await waitFor(() => expect(editorText('Note: Timeline')).toBe('from the laptop'))
    expect(
      await screen.findByRole('status', { name: 'Note save status: Saved' }),
    ).toBeInTheDocument()
  })

  it('saves when switching to another tab', async () => {
    const { notes } = server([note(7, 'Quick', '')])
    await openNotes()
    await userEvent.click(await screen.findByRole('button', { name: /Quick/ }))
    await screen.findByLabelText('Note: Quick')

    typeAtEnd('jotted down', 'Note: Quick')
    await userEvent.click(screen.getByRole('tab', { name: 'Manuscript' }))

    await waitFor(() => expect(notes.get(7)?.content).toBe('jotted down'))
  })

  it('deletes a note after confirming', async () => {
    const { notes } = server([note(7, 'Scrap', 'x'), note(8, 'Keep', 'y')])
    await openNotes()
    await userEvent.click(await screen.findByRole('button', { name: /Scrap/ }))
    await screen.findByLabelText('Note: Scrap')

    await userEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete “Scrap”' }))

    await waitFor(() => expect(notes.has(7)).toBe(false))
    const list = await screen.findByRole('list', { name: 'Notes' })
    await waitFor(() => expect(within(list).queryByText('Scrap')).toBeNull())
    expect(within(list).getByText('Keep')).toBeInTheDocument()
  })
})
