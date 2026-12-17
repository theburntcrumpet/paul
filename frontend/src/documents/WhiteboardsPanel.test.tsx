import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BookDocument } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { jsonResponse, mockFetch, renderApp, sentJson } from '../test/render'
import { DOCUMENT_SAVE_DELAY_MS } from './useDocumentSync'

const EMPTY = '{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{}}'

function server(initial: BookDocument[] = []) {
  const boards = new Map(initial.map((b) => [b.id, { ...b }]))
  let nextId = 70
  const api = mockFetch((url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const route = `${method} ${url}`
    if (route === 'GET /api/auth/me')
      return jsonResponse({ id: 1, username: 'writer', mustChangePassword: false })
    if (route === 'GET /api/health') return jsonResponse({ status: 'ok', version: 'dev' })
    if (route === 'GET /api/books/1') return jsonResponse(BOOK)
    if (route === 'GET /api/books/1/content')
      return jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 })
    if (route === 'GET /api/books/1/whiteboards') {
      return jsonResponse(
        [...boards.values()].map(({ content: _c, ...s }) => ({ ...s, createdAt: s.updatedAt })),
      )
    }
    if (route === 'POST /api/books/1/whiteboards') {
      const board = {
        id: nextId++,
        title: 'Untitled whiteboard',
        revision: 1,
        content: EMPTY,
        updatedAt: new Date().toISOString(),
      }
      boards.set(board.id, board)
      return jsonResponse(board, 201)
    }
    const match = /^\/api\/books\/1\/whiteboards\/(\d+)$/.exec(url)
    if (match) {
      const board = boards.get(Number(match[1]))!
      if (method === 'GET') return jsonResponse(board)
      const body = sentJson(init) as { baseRevision: number; content?: string; title?: string }
      if (body.baseRevision !== board.revision) {
        return jsonResponse({ code: 'REVISION_CONFLICT', currentRevision: board.revision }, 409)
      }
      Object.assign(board, {
        revision: board.revision + 1,
        content: body.content ?? board.content,
        title: body.title ?? board.title,
      })
      return jsonResponse(board)
    }
    return jsonResponse({ code: 'NOT_MOCKED', message: route }, 404)
  })
  return { api, boards }
}

const tick = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))

// The editor page and whiteboard editor are lazy-loaded; import them once up front so no single
// test pays for the cold load (slow on CI runners).
beforeAll(async () => {
  await Promise.all([import('../pages/EditorPage'), import('./WhiteboardEditor')])
}, 60_000)
// Only fake the clock. With the microtask queues faked too, the lazy editor's import can resolve
// into a queue that isn't flushed, leaving the page on "Opening the whiteboard…" (seen on Linux).
beforeEach(() =>
  jest.useFakeTimers({
    advanceTimers: true,
    doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
  }),
)
afterEach(() => jest.useRealTimers())

describe('whiteboards tab', () => {
  it('creates a whiteboard and saves drawings, not panning', async () => {
    const { api, boards } = server()
    renderApp('/books/1?tab=whiteboards')

    expect(await screen.findByText(/No whiteboards yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New whiteboard' }))
    // The first board to open in the file pays for loading the lazy editor; under a busy test
    // run that can take longer than the default wait.
    const canvas = await screen.findByRole(
      'region',
      { name: 'Whiteboard: Untitled whiteboard' },
      { timeout: 15_000 },
    )

    await userEvent.click(within(canvas).getByRole('button', { name: 'Pan' }))
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)
    expect(api.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)

    await userEvent.click(within(canvas).getByRole('button', { name: 'Draw rectangle' }))
    expect(
      await screen.findByRole('status', { name: 'Whiteboard save status: Unsaved changes' }),
    ).toBeInTheDocument()
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)

    expect(
      await screen.findByRole('status', { name: 'Whiteboard save status: Saved' }),
    ).toBeInTheDocument()
    const saved = JSON.parse(boards.get(70)!.content) as { elements: { type: string }[] }
    expect(saved.elements.map((e) => e.type)).toEqual(['rectangle'])
  }, 30_000)

  it('opens an existing drawing', async () => {
    server([
      {
        id: 5,
        title: 'Village map',
        revision: 3,
        content: JSON.stringify({
          type: 'excalidraw',
          elements: [{ id: 'a', type: 'ellipse', version: 2 }],
          appState: {},
          files: {},
        }),
        updatedAt: new Date().toISOString(),
      },
    ])
    renderApp('/books/1?tab=whiteboards')

    await userEvent.click(await screen.findByRole('button', { name: /Village map/ }))
    const canvas = await screen.findByRole('region', { name: 'Whiteboard: Village map' })
    expect(within(canvas).getByText('1 shapes')).toBeInTheDocument()
  })

  it('asks before overwriting another device’s drawing', async () => {
    const { boards } = server([
      { id: 5, title: 'Plan', revision: 1, content: EMPTY, updatedAt: new Date().toISOString() },
    ])
    renderApp('/books/1?tab=whiteboards')
    await userEvent.click(await screen.findByRole('button', { name: /Plan/ }))
    const canvas = await screen.findByRole('region', { name: 'Whiteboard: Plan' })

    boards.get(5)!.revision = 2
    await userEvent.click(within(canvas).getByRole('button', { name: 'Draw rectangle' }))
    await tick(DOCUMENT_SAVE_DELAY_MS + 50)

    const alert = await screen.findByRole('alert')
    await userEvent.click(within(alert).getByRole('button', { name: 'Keep mine' }))
    await waitFor(() => expect(boards.get(5)!.revision).toBe(3))
  })
})
