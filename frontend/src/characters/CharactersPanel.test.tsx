import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Cast, Character } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

const character = (id: number, name: string, extra: Partial<Character> = {}): Character => ({
  id,
  name,
  aliases: [],
  summary: '',
  description: '',
  colour: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...extra,
})

/** A fake server holding the cast, applying changes like the real API. */
function server(initial: Partial<Cast> = {}) {
  const cast: Cast = { characters: [], relationships: [], layout: {}, ...initial }
  let nextId = 100
  mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(BOOK),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 }),
    'GET /api/books/1/characters': () => jsonResponse(cast),
    'POST /api/books/1/characters': (init) => {
      const { name } = sentJson(init) as { name: string }
      if (cast.characters.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) {
        return jsonResponse(
          { code: 'CHARACTER_EXISTS', message: `There's already a character called ${name}` },
          409,
        )
      }
      const created = character(nextId++, name.trim())
      cast.characters = [...cast.characters, created].sort((a, b) => a.name.localeCompare(b.name))
      return jsonResponse(created, 201)
    },
    'POST /api/books/1/relationships': (init) => {
      const body = sentJson(init) as Cast['relationships'][number]
      const created = { ...body, id: nextId++ }
      cast.relationships = [...cast.relationships, created]
      return jsonResponse(created, 201)
    },
  })
  // Generic handlers for ids we don't know up front.
  const original = global.fetch
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const match = /^\/api\/books\/1\/(characters|relationships)\/(\d+)$/.exec(url)
    if (match && init?.method === 'PATCH') {
      const id = Number(match[2])
      const changes = sentJson(init) as Partial<Character>
      cast.characters = cast.characters.map((c) =>
        c.id === id
          ? {
              ...c,
              ...changes,
              colour: changes.colour === '' ? null : (changes.colour ?? c.colour),
            }
          : c,
      )
      return Promise.resolve(jsonResponse(cast.characters.find((c) => c.id === id)))
    }
    if (match && init?.method === 'DELETE') {
      const id = Number(match[2])
      if (match[1] === 'characters') {
        cast.characters = cast.characters.filter((c) => c.id !== id)
        cast.relationships = cast.relationships.filter((r) => r.fromId !== id && r.toId !== id)
      } else {
        cast.relationships = cast.relationships.filter((r) => r.id !== id)
      }
      return Promise.resolve(jsonResponse(undefined, 204))
    }
    return original(input, init)
  }) as typeof fetch
  return { api: global.fetch as jest.Mock, cast }
}

async function openCharacters() {
  const view = renderApp('/books/1?tab=characters')
  await screen.findByRole('tab', { name: 'Characters', selected: true })
  return view
}

describe('characters tab', () => {
  it('is a tab of the editor that keeps the manuscript mounted', async () => {
    server()
    const { router } = renderApp('/books/1')
    await screen.findByTestId('markdown-editor')

    await userEvent.click(screen.getByRole('tab', { name: 'Characters' }))

    expect(router.state.location.search).toBe('?tab=characters')
    expect(
      await screen.findByText('No characters yet. Add the first one above.'),
    ).toBeInTheDocument()
    expect(screen.getByTestId('markdown-editor')).not.toBeVisible()

    await userEvent.click(screen.getByRole('tab', { name: 'Manuscript' }))
    expect(screen.getByTestId('markdown-editor')).toBeVisible()
    expect(router.state.location.search).toBe('')
  })

  it('adds characters and opens them for editing', async () => {
    server()
    await openCharacters()

    const form = await screen.findByRole('form', { name: 'New character' })
    await userEvent.type(within(form).getByLabelText('New character'), 'Paul Hardcastle')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('heading', { name: 'Paul Hardcastle' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'Characters' })).getByText('Paul Hardcastle'),
    ).toBeInTheDocument()
    expect(within(form).getByLabelText('New character')).toHaveValue('')
  })

  it('refuses duplicate names', async () => {
    server({ characters: [character(1, 'Paul')] })
    await openCharacters()

    const form = await screen.findByRole('form', { name: 'New character' })
    await userEvent.type(within(form).getByLabelText('New character'), 'paul')
    await userEvent.click(within(form).getByRole('button', { name: 'Add' }))

    expect(
      await within(form).findByText("There's already a character called paul"),
    ).toBeInTheDocument()
  })

  it('edits a character’s details', async () => {
    const { api } = server({ characters: [character(1, 'Maggie', { aliases: ['Mags'] })] })
    await openCharacters()

    await userEvent.click(await screen.findByRole('button', { name: /Maggie/ }))
    const form = screen.getByRole('form', { name: 'Details of Maggie' })
    const save = within(form).getByRole('button', { name: 'Save character' })
    expect(save).toBeDisabled()

    await userEvent.type(within(form).getByLabelText('Summary'), 'Barmaid at the Red Lion')
    await userEvent.type(
      within(form).getByLabelText('Also known as', { selector: 'input' }),
      'Margaret{Enter}',
    )
    await userEvent.type(within(form).getByLabelText('Description'), 'Knows everyone’s secrets.')
    await userEvent.click(save)

    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Characters' })).getByText(
          'Barmaid at the Red Lion',
        ),
      ).toBeInTheDocument(),
    )
    const patch = api.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(sentJson(patch?.[1])).toEqual({
      name: 'Maggie',
      aliases: ['Mags', 'Margaret'],
      summary: 'Barmaid at the Red Lion',
      description: 'Knows everyone’s secrets.',
      colour: '',
    })
  })

  it('relates characters and words it from both sides', async () => {
    const { api } = server({ characters: [character(1, 'Mum'), character(2, 'Son')] })
    await openCharacters()

    await userEvent.click(await screen.findByRole('button', { name: /^Son/ }))
    const add = screen.getByRole('form', { name: 'Add a relationship' })
    await userEvent.selectOptions(within(add).getByLabelText('Son is…'), 'Child of')
    await userEvent.selectOptions(within(add).getByLabelText('Character'), 'Mum')
    await userEvent.click(within(add).getByRole('button', { name: 'Add' }))

    const list = await screen.findByRole('list', { name: 'Relationships of Son' })
    expect(list).toHaveTextContent('Child of Mum')
    const post = api.mock.calls.find(([url]) => url === '/api/books/1/relationships')
    expect(sentJson(post?.[1])).toEqual({ fromId: 1, toId: 2, type: 'PARENT', label: '' })

    await userEvent.click(screen.getByRole('button', { name: /^Mum/ }))
    expect(await screen.findByRole('list', { name: 'Relationships of Mum' })).toHaveTextContent(
      'Parent of Son',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Remove: Parent of Son' }))
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Relationships of Mum' })).toBeNull(),
    )
  })

  it('needs a label for “something else”', async () => {
    server({ characters: [character(1, 'Ann'), character(2, 'Bob')] })
    await openCharacters()

    await userEvent.click(await screen.findByRole('button', { name: /^Ann/ }))
    const add = screen.getByRole('form', { name: 'Add a relationship' })
    await userEvent.selectOptions(within(add).getByLabelText('Ann is…'), 'Something else…')
    await userEvent.selectOptions(within(add).getByLabelText('with'), 'Bob')
    const button = within(add).getByRole('button', { name: 'Add' })
    expect(button).toBeDisabled()
    await userEvent.type(within(add).getByLabelText('Relationship'), 'mentor')
    expect(button).toBeEnabled()
  })

  it('deletes a character after confirming', async () => {
    server({ characters: [character(1, 'Doomed'), character(2, 'Survivor')] })
    await openCharacters()

    await userEvent.click(await screen.findByRole('button', { name: /^Doomed/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete Doomed' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Doomed/ })).toBeNull())
    expect(
      screen.getByText('Choose a character to see and edit their details.'),
    ).toBeInTheDocument()
  })

  it('filters a long cast by name or alias', async () => {
    server({
      characters: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((n, i) =>
        character(i + 1, n, n === 'Fay' ? { aliases: ['Aunt Fay'] } : {}),
      ),
    })
    await openCharacters()

    await userEvent.type(await screen.findByLabelText('Find'), 'aunt')

    const list = screen.getByRole('list', { name: 'Characters' })
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Fay'])
  })
})
