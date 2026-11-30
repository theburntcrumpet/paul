import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { set } from 'idb-keyval'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { editorText, typeAtEnd } from '../test/editor'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'
import { loadDraft } from './drafts'
import { AUTOSAVE_IDLE_MS, AUTOSAVE_MAX_MS, REMOTE_CHECK_MS } from './useManuscriptSync'

type Routes = Parameters<typeof mockApi>[0]

/** A fake server holding one book whose version moves on with every accepted save. */
function server(overrides: Routes = {}) {
  const book = { version: 3, content: MANUSCRIPT }
  const api = mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse({ ...BOOK, currentVersion: book.version }),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: book.version, content: book.content, wordCount: 25 }),
    'PUT /api/books/1/content': (init) => {
      const body = sentJson(init) as { baseVersion: number; content: string }
      if (body.baseVersion !== book.version) {
        return jsonResponse(
          { code: 'VERSION_CONFLICT', message: 'changed', currentVersion: book.version },
          409,
        )
      }
      book.version += 1
      book.content = body.content
      return jsonResponse({ version: book.version, wordCount: 26 })
    },
    ...overrides,
  })
  const puts = () =>
    api.mock.calls
      .filter(([url, init]) => url === '/api/books/1/content' && init?.method === 'PUT')
      .map(
        ([, init]) => sentJson(init) as { baseVersion: number; content: string; autosave: boolean },
      )
  return { api, book, puts }
}

const tick = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))
const status = (label: string) => screen.findByRole('status', { name: `Save status: ${label}` })

async function open() {
  renderApp('/books/1')
  await screen.findByTestId('markdown-editor')
  await tick(0)
}

beforeEach(() => jest.useFakeTimers({ advanceTimers: true }))
afterEach(() => jest.useRealTimers())

describe('autosave', () => {
  it('saves shortly after typing pauses', async () => {
    const { puts } = server()
    await open()

    typeAtEnd(' And then it snowed.')
    expect(await status('Unsaved changes')).toBeInTheDocument()
    await tick(AUTOSAVE_IDLE_MS - 100)
    expect(puts()).toHaveLength(0)

    await tick(200)
    expect(await status('Saved')).toBeInTheDocument()
    expect(puts()).toEqual([
      { baseVersion: 3, content: `${MANUSCRIPT} And then it snowed.`, autosave: true },
    ])
  })

  it('saves at least every so often during a long burst of typing', async () => {
    const { puts } = server()
    await open()

    for (let elapsed = 0; elapsed <= AUTOSAVE_MAX_MS; elapsed += 1_000) {
      typeAtEnd('x')
      await tick(1_000)
    }

    expect(puts().length).toBeGreaterThanOrEqual(1)
    expect(puts()[0].autosave).toBe(true)
  })

  it('carries on from the new version after each save', async () => {
    const { puts } = server()
    await open()

    typeAtEnd(' one')
    await tick(AUTOSAVE_IDLE_MS + 10)
    typeAtEnd(' two')
    await tick(AUTOSAVE_IDLE_MS + 10)

    expect(puts().map((p) => p.baseVersion)).toEqual([3, 4])
    expect(await status('Saved')).toBeInTheDocument()
  })

  it('keeps text on the device while offline and saves when back online', async () => {
    let online = false
    const { puts } = server({
      'PUT /api/books/1/content': (init) => {
        if (!online) throw new TypeError('Failed to fetch')
        const body = sentJson(init) as { baseVersion: number }
        return jsonResponse({ version: body.baseVersion + 1, wordCount: 26 })
      },
    })
    await open()

    typeAtEnd(' Written on the train.')
    await tick(AUTOSAVE_IDLE_MS + 10)
    expect(await status('Offline – kept on this device')).toBeInTheDocument()
    expect((await loadDraft(1))?.content).toBe(`${MANUSCRIPT} Written on the train.`)

    online = true
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await status('Saved')).toBeInTheDocument()
    expect(puts().at(-1)?.content).toBe(`${MANUSCRIPT} Written on the train.`)
    await waitFor(async () => expect(await loadDraft(1)).toBeUndefined())
  })

  it('retries failed saves with back-off', async () => {
    let failures = 2
    const { puts } = server({
      'PUT /api/books/1/content': (init) => {
        if (failures-- > 0) return jsonResponse({ message: 'Busy' }, 503)
        const body = sentJson(init) as { baseVersion: number }
        return jsonResponse({ version: body.baseVersion + 1, wordCount: 26 })
      },
    })
    await open()

    typeAtEnd('!')
    await tick(AUTOSAVE_IDLE_MS + 10)
    expect(await status('Couldn’t save – retrying')).toBeInTheDocument()
    await tick(5_000)
    await tick(10_000)

    expect(await status('Saved')).toBeInTheDocument()
    expect(puts()).toHaveLength(3)
  })

  it('saves what was typed when leaving the editor', async () => {
    const { puts } = server({ 'GET /api/books': () => jsonResponse([BOOK]) })
    await open()

    typeAtEnd(' Last words.')
    await userEvent.click(screen.getByRole('link', { name: 'Back to the library' }))

    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].content).toBe(`${MANUSCRIPT} Last words.`)
  })

  it('asks the browser to confirm closing the tab with unsaved changes', async () => {
    server()
    await open()

    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)

    typeAtEnd('?')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })
})

describe('other devices', () => {
  it('never overwrites another device’s save: keep mine saves on top', async () => {
    const { book, puts } = server()
    await open()

    book.version = 5 // the laptop saved meanwhile
    book.content = 'Laptop text'
    typeAtEnd(' Phone text.')
    await tick(AUTOSAVE_IDLE_MS + 10)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('saved on another device (now version 5)')
    expect(await status('Not saved – changed elsewhere')).toBeInTheDocument()

    // Autosave stops while the conflict is unresolved.
    typeAtEnd(' More.')
    await tick(AUTOSAVE_MAX_MS)
    expect(puts()).toHaveLength(1)

    await userEvent.click(within(alert).getByRole('button', { name: 'Keep mine' }))
    expect(await status('Saved')).toBeInTheDocument()
    expect(puts().at(-1)).toEqual({
      baseVersion: 5,
      content: `${MANUSCRIPT} Phone text. More.`,
      autosave: false,
    })
  })

  it('can discard this device’s changes and load the latest', async () => {
    const { book } = server()
    await open()

    book.version = 5
    book.content = 'Laptop text'
    typeAtEnd(' Phone text.')
    await tick(AUTOSAVE_IDLE_MS + 10)
    await userEvent.click(await screen.findByRole('button', { name: /Load latest/ }))

    await waitFor(() => expect(editorText()).toBe('Laptop text'))
    expect(await status('Saved')).toBeInTheDocument()
  })

  it('offers to download this device’s text before discarding it', async () => {
    const { book } = server()
    const createObjectURL = jest.fn(() => 'blob:mine')
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = jest.fn()
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await open()

    book.version = 5
    typeAtEnd(' Precious words.')
    await tick(AUTOSAVE_IDLE_MS + 10)
    await userEvent.click(await screen.findByRole('button', { name: 'Download mine' }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalled()
    click.mockRestore()
  })

  it('picks up saves from another device when nothing is pending here', async () => {
    const { book } = server()
    await open()

    book.version = 4
    book.content = `${MANUSCRIPT}\n\nAdded on the laptop.`
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => expect(editorText()).toBe(`${MANUSCRIPT}\n\nAdded on the laptop.`))
    expect(screen.getByText('Updated with changes saved on another device.')).toBeInTheDocument()
  })

  it('checks for other devices’ saves periodically', async () => {
    const { book } = server()
    await open()

    book.version = 4
    book.content = 'Newer'
    await tick(REMOTE_CHECK_MS + 10)

    await waitFor(() => expect(editorText()).toBe('Newer'))
  })

  it('does not replace text that is still being edited here', async () => {
    const { book } = server()
    await open()

    typeAtEnd(' Mine, unsaved.')
    book.version = 4
    book.content = 'Newer'
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await tick(10)

    expect(editorText()).toBe(`${MANUSCRIPT} Mine, unsaved.`)
  })
})

describe('drafts from an earlier session', () => {
  it('restores unsaved text from this device and saves it', async () => {
    const { puts } = server()
    await set('paul:draft:1', {
      baseVersion: 3,
      content: `${MANUSCRIPT} Typed before the tab crashed.`,
      updatedAt: new Date().toISOString(),
    })
    await open()

    await waitFor(() => expect(editorText()).toBe(`${MANUSCRIPT} Typed before the tab crashed.`))
    expect(screen.getByText(/Restored changes you hadn’t saved/)).toBeInTheDocument()
    await tick(AUTOSAVE_IDLE_MS + 10)
    expect(await status('Saved')).toBeInTheDocument()
    expect(puts()[0]).toMatchObject({
      baseVersion: 3,
      content: `${MANUSCRIPT} Typed before the tab crashed.`,
    })
  })

  it('asks what to do when the book moved on since the draft', async () => {
    const { puts } = server()
    await set('paul:draft:1', {
      baseVersion: 2,
      content: 'Old unsaved draft',
      updatedAt: new Date().toISOString(),
    })
    await open()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('unsaved changes on this device from version 2')
    expect(alert).toHaveTextContent('now version 3')
    expect(editorText()).toBe(MANUSCRIPT)

    await userEvent.click(within(alert).getByRole('button', { name: 'Use my unsaved changes' }))
    await waitFor(() => expect(editorText()).toBe('Old unsaved draft'))
    expect(await status('Saved')).toBeInTheDocument()
    expect(puts()[0]).toMatchObject({ baseVersion: 3, content: 'Old unsaved draft' })
  })

  it('can discard a stale draft', async () => {
    server()
    await set('paul:draft:1', {
      baseVersion: 2,
      content: 'Old',
      updatedAt: new Date().toISOString(),
    })
    await open()

    await userEvent.click(await screen.findByRole('button', { name: 'Discard them' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(await status('Saved')).toBeInTheDocument()
    expect(await loadDraft(1)).toBeUndefined()
  })

  it('ignores a draft identical to the saved text', async () => {
    server()
    await set('paul:draft:1', {
      baseVersion: 3,
      content: MANUSCRIPT,
      updatedAt: new Date().toISOString(),
    })
    await open()

    expect(await status('Saved')).toBeInTheDocument()
    expect(screen.queryByText(/Restored/)).toBeNull()
    await waitFor(async () => expect(await loadDraft(1)).toBeUndefined())
  })
})
