import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Book } from '../api/client'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

export const BOOK: Book = {
  id: 1,
  title: 'A Shag for Christmas',
  description: 'A festive novella.',
  tags: ['comedy', 'Christmas'],
  currentVersion: 3,
  wordCount: 31250,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
}

describe('library', () => {
  it('lists books with their details', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse([BOOK]) })
    renderApp('/')

    const list = await screen.findByRole('list', { name: 'Books' })
    const card = within(list)
      .getByRole('heading', { name: 'A Shag for Christmas' })
      .closest('li') as HTMLElement
    expect(within(card).getByRole('heading', { name: 'A Shag for Christmas' })).toBeInTheDocument()
    expect(within(card).getByText('A festive novella.')).toBeInTheDocument()
    const tags = within(card).getByRole('list', { name: 'Tags for A Shag for Christmas' })
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((t) => t.textContent),
    ).toEqual(['comedy', 'Christmas'])
    expect(card).toHaveTextContent('31,250 words · v3 · updated 2 hours ago')
  })

  it('shows an empty state that creates the first book', async () => {
    let books: Book[] = []
    const api = mockApi({
      ...signedIn(),
      'GET /api/books': () => jsonResponse(books),
      'POST /api/books': (init) => {
        const input = sentJson(init) as Book
        const created = { ...BOOK, ...input, id: 9, currentVersion: 1, wordCount: 0 }
        books = [created]
        return jsonResponse(created, 201)
      },
    })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'Create your first book' }))
    const dialog = screen.getByRole('dialog', { name: 'New book' })
    expect(within(dialog).getByLabelText('Title')).toHaveFocus()

    await userEvent.type(within(dialog).getByLabelText('Title'), 'My Second Novella')
    await userEvent.type(within(dialog).getByLabelText(/Description/), 'Spring this time.')
    await userEvent.type(within(dialog).getByLabelText('Tags'), 'romance, spring{Enter}')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create book' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByRole('heading', { name: 'My Second Novella' })).toBeInTheDocument()
    const call = api.mock.calls.find(
      ([url, init]) => url === '/api/books' && init?.method === 'POST',
    )
    expect(sentJson(call?.[1])).toEqual({
      title: 'My Second Novella',
      description: 'Spring this time.',
      tags: ['romance', 'spring'],
    })
  })

  it('opens the new book dialog from the header when books exist', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse([BOOK]) })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'New book' }))
    expect(screen.getByRole('dialog', { name: 'New book' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'New book' })).toHaveFocus()
  })

  it('needs a title before it can create', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse([]) })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'Create your first book' }))
    const dialog = screen.getByRole('dialog')
    const submit = within(dialog).getByRole('button', { name: 'Create book' })
    expect(submit).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Title'), '   ')
    expect(submit).toBeDisabled()
  })

  it('shows server validation errors against the right field', async () => {
    mockApi({
      ...signedIn(),
      'GET /api/books': () => jsonResponse([]),
      'POST /api/books': () =>
        jsonResponse({ code: 'TOO_MANY_TAGS', message: 'A book can have at most 20 tags' }, 400),
    })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'Create your first book' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Tagged')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create book' }))

    expect(await within(dialog).findByText('A book can have at most 20 tags')).toBeInTheDocument()
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('shows unexpected errors at the top of the form', async () => {
    mockApi({
      ...signedIn(),
      'GET /api/books': () => jsonResponse([]),
      'POST /api/books': () => jsonResponse({ message: 'Disk full' }, 500),
    })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'Create your first book' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Doomed')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create book' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Disk full')
  })

  it('closes the dialog with Escape or the backdrop', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse([BOOK]) })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'New book' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'New book' }))
    const backdrop = screen.getByRole('dialog').parentElement as HTMLElement
    await userEvent.click(backdrop)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps keyboard focus inside the dialog', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse([BOOK]) })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: 'New book' }))
    const dialog = screen.getByRole('dialog')
    const title = within(dialog).getByLabelText('Title')
    expect(title).toHaveFocus()
    await userEvent.type(title, 'Enables the submit button')

    await userEvent.tab({ shift: true })
    expect(within(dialog).getByRole('button', { name: 'Create book' })).toHaveFocus()
    await userEvent.tab()
    expect(title).toHaveFocus()
  })

  it('reports when books cannot be loaded', async () => {
    mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse({ message: 'Oops' }, 500) })
    renderApp('/')

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load your books: Oops')
  })
})
