import { forEachDiagnostic } from '@codemirror/lint'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Book } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { editorView } from '../test/editor'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'
import { CHECK_DELAY_MS } from './languageCheck'

type Routes = Parameters<typeof mockApi>[0]

function server(routes: Routes = {}) {
  let book: Book = { ...BOOK }
  return mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(book),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 }),
    'GET /api/check/status': () => jsonResponse({ enabled: true }),
    'GET /api/check/languages': () =>
      jsonResponse([
        { name: 'English (GB)', code: 'en', longCode: 'en-GB' },
        { name: 'English', code: 'en', longCode: 'en' },
        { name: 'German (Germany)', code: 'de', longCode: 'de-DE' },
      ]),
    'POST /api/check': (init) => {
      const { text } = sentJson(init) as { text: string }
      const at = text.indexOf('village')
      return jsonResponse({
        matches:
          at >= 0
            ? [
                {
                  offset: at,
                  length: 7,
                  message: 'Spelling?',
                  shortMessage: null,
                  replacements: [],
                  ruleId: 'X',
                  category: 'Typo',
                  issueType: 'misspelling',
                },
              ]
            : [],
      })
    },
    'PATCH /api/books/1': (init) => {
      book = { ...book, ...(sentJson(init) as Partial<Book>) }
      return jsonResponse(book)
    },
    ...routes,
  })
}

const underlined = () => {
  const words: string[] = []
  forEachDiagnostic(editorView().state, (_d, from, to) =>
    words.push(editorView().state.sliceDoc(from, to)),
  )
  return words
}

async function open() {
  renderApp('/books/1')
  await screen.findByTestId('markdown-editor')
  await act(() => jest.advanceTimersByTimeAsync(CHECK_DELAY_MS + 100))
}

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true })
  localStorage.clear()
})
afterEach(() => jest.useRealTimers())

describe('spelling and grammar in the editor', () => {
  it('underlines issues and turns off the browser spellchecker', async () => {
    server()
    await open()

    await waitFor(() => expect(underlined()).toEqual(['village']))
    expect(screen.getByRole('checkbox', { name: 'Check spelling & grammar' })).toBeChecked()
    expect(document.querySelector('.cm-content')).toHaveAttribute('spellcheck', 'false')
  })

  it('offers regional languages and saves the choice on the book', async () => {
    const api = server()
    await open()

    const select = await screen.findByRole('combobox', { name: 'Book language' })
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['English (GB)', 'German (Germany)'])
    await userEvent.selectOptions(select, 'de-DE')

    await waitFor(() => expect(select).toHaveValue('de-DE'))
    const patch = api.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(sentJson(patch?.[1])).toEqual({ language: 'de-DE' })
    await act(() => jest.advanceTimersByTimeAsync(CHECK_DELAY_MS + 100))
    const checks = api.mock.calls
      .filter(([url]) => url === '/api/check')
      .map(([, init]) => sentJson(init))
    expect(checks.at(-1)).toMatchObject({ language: 'de-DE' })
  })

  it('can be switched off on this device', async () => {
    server()
    await open()
    await waitFor(() => expect(underlined()).toHaveLength(1))

    await userEvent.click(screen.getByRole('checkbox', { name: 'Check spelling & grammar' }))
    await act(() => jest.advanceTimersByTimeAsync(CHECK_DELAY_MS + 100))

    await waitFor(() => expect(underlined()).toEqual([]))
    expect(document.querySelector('.cm-content')).toHaveAttribute('spellcheck', 'true')
    expect(screen.queryByRole('combobox', { name: 'Book language' })).toBeNull()
    expect(localStorage.getItem('paul:checking-enabled')).toBe('false')
  })

  it('falls back to the browser spellchecker when LanguageTool is not set up', async () => {
    const api = server({ 'GET /api/check/status': () => jsonResponse({ enabled: false }) })
    await open()

    expect(await screen.findByText('Browser spellcheck only')).toBeInTheDocument()
    expect(document.querySelector('.cm-content')).toHaveAttribute('spellcheck', 'true')
    expect(api.mock.calls.some(([url]) => url === '/api/check')).toBe(false)
  })

  it('says when the checker stops responding', async () => {
    server({ 'POST /api/check': () => jsonResponse({ code: 'CHECKER_UNAVAILABLE' }, 503) })
    await open()

    expect(await screen.findByText('Checker unavailable')).toBeInTheDocument()
  })
})
