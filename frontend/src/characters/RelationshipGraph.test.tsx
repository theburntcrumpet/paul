import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Cast, Character } from '../api/client'
import { BOOK, MANUSCRIPT } from '../test/fixtures'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

const character = (id: number, name: string, summary = ''): Character => ({
  id,
  name,
  aliases: [],
  summary,
  description: '',
  colour: id === 1 ? '#aa3355' : null,
  createdAt: '',
  updatedAt: '',
})

function server(cast: Cast) {
  return mockApi({
    ...signedIn(),
    'GET /api/books/1': () => jsonResponse(BOOK),
    'GET /api/books/1/content': () =>
      jsonResponse({ version: 3, content: MANUSCRIPT, wordCount: 25 }),
    'GET /api/books/1/characters': () => jsonResponse(cast),
    'PUT /api/books/1/character-layout': (init) => {
      cast.layout = (sentJson(init) as { positions: Cast['layout'] }).positions
      return jsonResponse(cast.layout)
    },
  })
}

async function openGraph() {
  renderApp('/books/1?tab=characters')
  await userEvent.click(await screen.findByRole('radio', { name: 'Family tree' }))
  return screen.findByRole('figure', { name: 'Relationship graph' })
}

describe('relationship graph', () => {
  const cast = (): Cast => ({
    characters: [character(1, 'Mum', 'Landlady'), character(2, 'Son')],
    relationships: [{ id: 9, fromId: 1, toId: 2, type: 'PARENT', label: '' }],
    layout: {},
  })

  it('shows every character as a card', async () => {
    server(cast())
    const graph = await openGraph()

    expect(await within(graph).findByText('Mum')).toBeInTheDocument()
    expect(within(graph).getByText('Landlady')).toBeInTheDocument()
    expect(within(graph).getByText('Son')).toBeInTheDocument()
  })

  it('tidies up and saves the arrangement', async () => {
    const api = server(cast())
    const graph = await openGraph()
    await within(graph).findByText('Mum')

    await userEvent.click(screen.getByRole('button', { name: 'Tidy up' }))

    await waitFor(() =>
      expect(api.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true),
    )
    const put = api.mock.calls.find(([, init]) => init?.method === 'PUT')
    const { positions } = sentJson(put?.[1]) as {
      positions: Record<string, { x: number; y: number }>
    }
    expect(Object.keys(positions).sort()).toEqual(['1', '2'])
    expect(positions['1'].y).toBeLessThan(positions['2'].y)
  })

  it('opens a character from the graph with a double click', async () => {
    server(cast())
    const graph = await openGraph()

    fireEvent.doubleClick(await within(graph).findByText('Son'))

    expect(await screen.findByRole('heading', { name: 'Son' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true')
  })

  it('suggests adding characters first when there are none', async () => {
    server({ characters: [], relationships: [], layout: {} })
    renderApp('/books/1?tab=characters')
    await userEvent.click(await screen.findByRole('radio', { name: 'Family tree' }))

    expect(
      await screen.findByText('Add characters in the list to see them here.'),
    ).toBeInTheDocument()
  })
})
