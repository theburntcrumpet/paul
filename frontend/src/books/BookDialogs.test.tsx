import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Book } from '../api/client'
import { BOOK } from '../test/fixtures'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

function libraryWith(books: Book[], routes: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({ ...signedIn(), 'GET /api/books': () => jsonResponse(books), ...routes })
}

describe('edit details', () => {
  it('saves changes and shows the new version', async () => {
    let current = BOOK
    const api = libraryWith([], {
      'GET /api/books': () => jsonResponse([current]),
      'PATCH /api/books/1': (init) => {
        current = { ...current, ...(sentJson(init) as Partial<Book>), currentVersion: 4 }
        return jsonResponse(current)
      },
    })
    renderApp('/')

    await userEvent.click(
      await screen.findByRole('button', { name: 'Edit details of A Shag for Christmas' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Edit details' })
    expect(within(dialog).getByText(/creates a new version/)).toBeInTheDocument()
    const title = within(dialog).getByLabelText('Title')
    expect(title).toHaveValue('A Shag for Christmas')
    expect(within(dialog).getByLabelText(/Description/)).toHaveValue('A festive novella.')

    await userEvent.clear(title)
    await userEvent.type(title, 'A Shag for Christmas (2nd edition)')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove comedy' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const card = (
      await screen.findByRole('heading', { name: 'A Shag for Christmas (2nd edition)' })
    ).closest('li') as HTMLElement
    expect(card).toHaveTextContent('v4')
    const call = api.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(sentJson(call?.[1])).toEqual({
      title: 'A Shag for Christmas (2nd edition)',
      description: 'A festive novella.',
      tags: ['Christmas'],
    })
  })

  it('shows validation errors and keeps the dialog open', async () => {
    libraryWith([BOOK], {
      'PATCH /api/books/1': () =>
        jsonResponse({ code: 'INVALID_TAG', message: 'Tags must be at most 40 characters' }, 400),
    })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /Edit details of/ }))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(
      await within(dialog).findByText('Tags must be at most 40 characters'),
    ).toBeInTheDocument()
  })

  it('discards edits on cancel', async () => {
    const api = libraryWith([BOOK])
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /Edit details of/ }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Title'), ' changed')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: /Edit details of/ }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Title')).toHaveValue(
      'A Shag for Christmas',
    )
  })
})

describe('delete book', () => {
  it('only deletes after typing "delete me"', async () => {
    let books = [BOOK]
    const api = libraryWith([], {
      'GET /api/books': () => jsonResponse(books),
      'DELETE /api/books/1': () => {
        books = []
        return jsonResponse(undefined, 204)
      },
    })
    renderApp('/')

    await userEvent.click(
      await screen.findByRole('button', { name: 'Delete A Shag for Christmas' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Delete book?' })
    expect(dialog).toHaveTextContent('permanently deletes A Shag for Christmas')
    const confirm = within(dialog).getByLabelText(/to confirm/)
    expect(confirm).toHaveFocus()
    const submit = within(dialog).getByRole('button', { name: 'Delete book' })

    expect(submit).toBeDisabled()
    await userEvent.type(confirm, 'delete')
    expect(submit).toBeDisabled()
    await userEvent.type(confirm, ' me')
    expect(submit).toBeEnabled()
    await userEvent.click(submit)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText('No books yet')).toBeInTheDocument()
    const call = api.mock.calls.find(([, init]) => init?.method === 'DELETE')
    expect(call?.[0]).toBe('/api/books/1')
    expect(sentJson(call?.[1])).toEqual({ confirm: 'delete me' })
  })

  it('accepts the phrase regardless of case and surrounding spaces', async () => {
    libraryWith([BOOK])
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /^Delete / }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/to confirm/), '  Delete Me ')

    expect(within(dialog).getByRole('button', { name: 'Delete book' })).toBeEnabled()
  })

  it('does not submit with Enter until confirmed', async () => {
    const api = libraryWith([BOOK])
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /^Delete / }))
    await userEvent.type(screen.getByLabelText(/to confirm/), 'nope{Enter}')

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  })

  it('keeps the book and clears the phrase when cancelled', async () => {
    libraryWith([BOOK])
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /^Delete / }))
    await userEvent.type(screen.getByLabelText(/to confirm/), 'delete me')
    await userEvent.click(screen.getByRole('button', { name: 'Keep book' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'A Shag for Christmas' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Delete / }))
    expect(screen.getByLabelText(/to confirm/)).toHaveValue('')
  })

  it('shows server errors', async () => {
    libraryWith([BOOK], {
      'DELETE /api/books/1': () => jsonResponse({ message: 'Book not found' }, 404),
    })
    renderApp('/')

    await userEvent.click(await screen.findByRole('button', { name: /^Delete / }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/to confirm/), 'delete me')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete book' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Book not found')
  })
})
