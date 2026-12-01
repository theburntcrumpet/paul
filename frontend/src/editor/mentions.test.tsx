import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Cast, Character } from '../api/client'
import { BOOK } from '../test/fixtures'
import { jsonResponse, mockApi, renderApp, signedIn } from '../test/render'
import { findMentions, mentionMatcher } from './mentions'

const character = (id: number, name: string, extra: Partial<Character> = {}): Character => ({
  id,
  name,
  aliases: [],
  summary: '',
  description: '',
  colour: null,
  createdAt: '',
  updatedAt: '',
  ...extra,
})

const words = (text: string, cast: Character[]) =>
  findMentions(text, 0, mentionMatcher(cast)!).map((m) => [text.slice(m.from, m.to), m.target.id])

describe('mention matching', () => {
  const cast = [
    character(1, 'Paul', { aliases: ['Paulie'] }),
    character(2, 'Paul Hardcastle'),
    character(3, 'Will'),
    character(4, 'Zoë'),
  ]

  it('finds names and aliases as whole words, longest first', () => {
    expect(words('Paul Hardcastle met Paul and Paulie.', cast)).toEqual([
      ['Paul Hardcastle', 2],
      ['Paul', 1],
      ['Paulie', 1],
    ])
  })

  it('is case-sensitive so ordinary words are not mistaken for names', () => {
    expect(words('Will said he will.', cast)).toEqual([['Will', 3]])
  })

  it('matches possessives and accented names but not parts of words', () => {
    expect(words('Paul’s pint. Zoë’s coat. Pauline. APaul.', cast)).toEqual([
      ['Paul', 1],
      ['Zoë', 4],
    ])
  })

  it('reports positions relative to the document', () => {
    expect(findMentions('Hi Will', 100, mentionMatcher(cast)!)[0]).toMatchObject({
      from: 103,
      to: 107,
    })
  })

  it('has nothing to match without characters', () => {
    expect(mentionMatcher([])).toBeNull()
    expect(mentionMatcher([character(1, ' ')])).toBeNull()
  })
})

describe('mentions in the editor', () => {
  const cast: Cast = {
    characters: [
      character(1, 'Eve', {
        summary: 'The landlady',
        aliases: ['Evie'],
        description: 'Sharp as a tack.',
        colour: '#aa3355',
      }),
      character(2, 'Adam'),
    ],
    relationships: [{ id: 5, fromId: 1, toId: 2, type: 'PARTNER', label: '' }],
    layout: {},
  }

  function server() {
    return mockApi({
      ...signedIn(),
      'GET /api/books/1': () => jsonResponse(BOOK),
      'GET /api/books/1/content': () =>
        jsonResponse({
          version: 3,
          content: 'It was Christmas Eve.\n\nEvie poured a pint.',
          wordCount: 8,
        }),
      'GET /api/books/1/characters': () => jsonResponse(cast),
    })
  }

  it('underlines characters and opens their card when clicked', async () => {
    server()
    renderApp('/books/1')

    await waitFor(() => expect(document.querySelectorAll('.cm-mention')).toHaveLength(2))
    const [eve] = document.querySelectorAll<HTMLElement>('.cm-mention')
    expect(eve).toHaveTextContent('Eve')
    expect(eve).toHaveAttribute('title', 'Eve – click for details')

    await userEvent.click(eve)

    const card = await screen.findByRole('article', { name: 'About Eve' })
    expect(card).toHaveTextContent('The landlady')
    expect(card).toHaveTextContent('Also known as Evie')
    expect(card).toHaveTextContent('Partner of Adam')
    expect(card).toHaveTextContent('Sharp as a tack.')
  })

  it('jumps from the card to the character in the Characters tab', async () => {
    server()
    const { router } = renderApp('/books/1')
    await waitFor(() => expect(document.querySelector('.cm-mention')).not.toBeNull())

    await userEvent.click(document.querySelector<HTMLElement>('.cm-mention')!)
    const card = await screen.findByRole('article', { name: 'About Eve' })
    await userEvent.click(
      within(card).getByRole('button', { name: 'Edit in the Characters tab →' }),
    )

    expect(router.state.location.search).toBe('?tab=characters&character=1')
    expect(await screen.findByRole('form', { name: 'Details of Eve' })).toBeInTheDocument()
  })

  it('moves between related characters on the card', async () => {
    server()
    renderApp('/books/1')
    await waitFor(() => expect(document.querySelector('.cm-mention')).not.toBeNull())

    await userEvent.click(document.querySelector<HTMLElement>('.cm-mention')!)
    await userEvent.click(
      within(await screen.findByRole('article', { name: 'About Eve' })).getByRole('button', {
        name: 'Adam',
      }),
    )

    expect(await screen.findByRole('article', { name: 'About Adam' })).toHaveTextContent(
      'No description yet.',
    )
  })
})
