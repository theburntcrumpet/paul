import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { jsonResponse, mockApi, renderApp, sentJson, signedIn } from '../test/render'

describe('my dictionary', () => {
  it('is reached from settings and lists, adds and removes words', async () => {
    let words = ['Crumpet']
    const api = mockApi({
      ...signedIn(),
      'GET /api/dictionary': () => jsonResponse(words),
      'POST /api/dictionary': (init) => {
        const { word } = sentJson(init) as { word: string }
        words = [...words, word.trim()]
        return jsonResponse({ word: word.trim() }, 201)
      },
      'DELETE /api/dictionary/t%E2%80%99kettle': () => {
        words = words.filter((w) => w !== 't’kettle')
        return jsonResponse(undefined, 204)
      },
    })
    renderApp('/settings')

    await userEvent.click(await screen.findByRole('link', { name: /My dictionary/ }))
    const list = await screen.findByRole('list', { name: 'Words' })
    expect(within(list).getByText('Crumpet')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Word'), 't’kettle')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await within(list).findByText('t’kettle')).toBeInTheDocument()
    expect(screen.getByLabelText('Word')).toHaveValue('')

    await userEvent.click(within(list).getByRole('button', { name: 'Remove t’kettle' }))
    await waitFor(() => expect(within(list).queryByText('t’kettle')).toBeNull())
    expect(api.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true)
  })

  it('shows an empty state and validation errors', async () => {
    mockApi({
      ...signedIn(),
      'GET /api/dictionary': () => jsonResponse([]),
      'POST /api/dictionary': () =>
        jsonResponse(
          { code: 'INVALID_WORD', message: 'Add a single word of up to 100 characters' },
          400,
        ),
    })
    renderApp('/settings/dictionary')

    expect(await screen.findByText('No words yet.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Word'), 'two words')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Add a single word of up to 100 characters')).toBeInTheDocument()
  })
})
