import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { editorText, editorView, typeAtEnd } from '../test/editor'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

function openBook(routes: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(BOOK),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 }),
    ...routes,
  })
}

// The editor page is lazy-loaded; import it once up front so the first test doesn't pay for the
// cold load, which can exceed the 5 s wait on slower CI runners.
beforeAll(async () => {
  await import('./EditorPage')
}, 60_000)

describe('editor', () => {
  it('opens a book from the library', async () => {
    openBook({ 'GET /api/books': () => jsonResponse([BOOK]) })
    const { router } = renderApp('/')

    await userEvent.click(await screen.findByRole('link', { name: 'A Shag for Christmas' }))

    expect(router.state.location.pathname).toBe('/books/1')
    expect(await screen.findByRole('heading', { name: 'A Shag for Christmas' })).toBeInTheDocument()
  })

  it('shows the manuscript, its word count and its chapters', async () => {
    openBook()
    renderApp('/books/1')

    await screen.findByTestId('markdown-editor')
    expect(editorText()).toBe(MANUSCRIPT)
    expect(screen.getByText('25 words')).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Save status: Saved' })).toBeInTheDocument()

    const outline = within(screen.getByRole('complementary', { name: 'Outline' }))
    const chapters = outline.getAllByRole('button')
    expect(chapters.map((c) => c.textContent)).toEqual([
      'Chapter 123rd December',
      'Chapter 224th December',
      'Three Years Later',
    ])
    expect(chapters[0]).toHaveAttribute('aria-current', 'location')
  })

  it('jumps to a chapter when it is clicked', async () => {
    openBook()
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    const outline = within(screen.getByRole('complementary', { name: 'Outline' }))
    await userEvent.click(outline.getByRole('button', { name: /Chapter 2/ }))

    const view = editorView()
    expect(view.state.selection.main.head).toBe(MANUSCRIPT.indexOf('# Chapter 2'))
    expect(view.hasFocus).toBe(true)
  })

  it('offers the chapters in a sheet on small screens', async () => {
    openBook()
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    await userEvent.click(screen.getByRole('button', { name: 'Chapters' }))
    const sheet = screen.getByRole('dialog', { name: 'Chapters' })
    await userEvent.click(within(sheet).getByRole('button', { name: /Three Years Later/ }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(editorView().state.selection.main.head).toBe(MANUSCRIPT.indexOf('## Three'))
  })

  it('updates word count and outline as you write', async () => {
    jest.useFakeTimers({ advanceTimers: true })
    try {
      openBook()
      renderApp('/books/1')
      await screen.findByTestId('markdown-editor')

      typeAtEnd('\n\n# Chapter 3 – Christmas Day\n\nPresents.')
      expect(
        screen.getByRole('status', { name: 'Save status: Unsaved changes' }),
      ).toBeInTheDocument()
      act(() => jest.advanceTimersByTime(400))

      expect(screen.getByText('30 words')).toBeInTheDocument()
      const outline = within(screen.getByRole('complementary', { name: 'Outline' }))
      expect(outline.getByRole('button', { name: /Chapter 3/ })).toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  })

  it('saves with the button and with Ctrl+S, sending the version it started from', async () => {
    const api = openBook({
      'PUT /api/books/1/content': (init) => {
        const body = sentJson(init) as { baseVersion: number }
        return jsonResponse({ version: body.baseVersion + 1, wordCount: 26 })
      },
    })
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    typeAtEnd(' More.')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('status', { name: 'Save status: Saved' })).toBeInTheDocument()

    typeAtEnd(' Again.')
    editorView().focus()
    await userEvent.keyboard('{Control>}s{/Control}')
    await waitFor(() =>
      expect(api.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(2),
    )

    const puts = api.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => sentJson(init))
    expect(puts[0]).toEqual({ baseVersion: 3, content: `${MANUSCRIPT} More.`, autosave: false })
    expect(puts[1]).toEqual({
      baseVersion: 4,
      content: `${MANUSCRIPT} More. Again.`,
      autosave: false,
    })
  })

  it('does not save when nothing changed', async () => {
    const api = openBook()
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(api.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)
  })

  it('warns about a conflict and can load the latest version', async () => {
    let contentCalls = 0
    openBook({
      'GET /api/books/1/content': () =>
        jsonResponse(
          contentCalls++ === 0
            ? { version: 3, content: MANUSCRIPT, wordCount: 25 }
            : { version: 5, content: 'Written on the laptop.', wordCount: 4 },
        ),
      'PUT /api/books/1/content': () =>
        jsonResponse({ code: 'VERSION_CONFLICT', message: 'changed', currentVersion: 5 }, 409),
    })
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    typeAtEnd(' Phone edit.')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('saved on another device (now version 5)')
    expect(screen.getByRole('status', { name: /changed elsewhere/ })).toBeInTheDocument()

    await userEvent.click(within(alert).getByRole('button', { name: /Load latest/ }))
    await waitFor(() => expect(editorText()).toBe('Written on the laptop.'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reports other save failures', async () => {
    openBook({ 'PUT /api/books/1/content': () => jsonResponse({ message: 'Disk full' }, 500) })
    renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    typeAtEnd('!')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(
      await screen.findByRole('status', { name: 'Save status: Couldn’t save – retrying' }),
    ).toHaveAttribute('title', 'Disk full')
  })

  it('links the markdown download', async () => {
    openBook()
    renderApp('/books/1')

    const link = await screen.findByRole('link', { name: 'Download .md' })
    expect(link).toHaveAttribute('href', '/api/books/1/download')
    expect(link).toHaveAttribute('download')
  })

  it('explains when a book no longer exists', async () => {
    mockApi({
      ...signedIn(),
      'GET /api/books/9': () =>
        jsonResponse({ code: 'BOOK_NOT_FOUND', message: 'Book not found' }, 404),
      'GET /api/books/9/content': () => jsonResponse({ code: 'BOOK_NOT_FOUND' }, 404),
    })
    renderApp('/books/9')

    expect(await screen.findByRole('alert')).toHaveTextContent('doesn’t exist any more')
    expect(screen.getByRole('link', { name: 'Back to the library' })).toBeInTheDocument()
  })

  it('suggests how to add chapters to an empty manuscript', async () => {
    openBook({
      'GET /api/books/1/content': () => jsonResponse({ version: 1, content: '', wordCount: 0 }),
    })
    renderApp('/books/1')

    const outline = await screen.findByRole('complementary', { name: 'Outline' })
    expect(outline).toHaveTextContent('No chapters yet')
    expect(screen.getByText('0 words')).toBeInTheDocument()
  })
})
