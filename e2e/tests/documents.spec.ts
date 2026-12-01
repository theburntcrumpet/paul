import { expect, test, type Page } from '@playwright/test'
import { apiCall, uniqueName } from './helpers'

interface Doc {
  id: number
  title: string
  revision: number
  content: string
}

async function newBook(page: Page): Promise<number> {
  const created = await apiCall(page, 'POST', '/api/books', { title: uniqueName('Notes ') })
  return ((await created.json()) as { id: number }).id
}

async function list(page: Page, bookId: number, kind: 'notes' | 'whiteboards') {
  return (await (await page.request.get(`/api/books/${bookId}/${kind}`)).json()) as Doc[]
}

async function get(page: Page, bookId: number, kind: 'notes' | 'whiteboards', id: number) {
  return (await (await page.request.get(`/api/books/${bookId}/${kind}/${id}`)).json()) as Doc
}

const noteEditor = (page: Page, title: string) =>
  page.locator(`.cm-content[aria-label="Note: ${title}"]`)

/** An Excalidraw toolbar button, found by its tooltip (e.g. "Rectangle — R or 2"). */
const tool = (board: ReturnType<Page['getByRole']>, name: string) =>
  board.locator(`.App-toolbar label[title^="${name} —"]`)

async function typeInto(page: Page, editor: ReturnType<typeof noteEditor>, text: string) {
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

test('notes are written, autosaved, renamed and deleted', async ({ page, isMobile }) => {
  const bookId = await newBook(page)
  await page.goto(`/books/${bookId}`)
  await page.getByRole('tab', { name: 'Notes' }).click()
  await expect(page.getByText(/No notes yet/)).toBeVisible()

  await page.getByRole('button', { name: 'New note' }).click()
  const editor = noteEditor(page, 'Untitled note')
  await typeInto(page, editor, 'The pub has two doors')
  await expect(page.getByRole('status', { name: 'Note save status: Saved' })).toBeVisible({
    timeout: 10_000,
  })

  const [note] = await list(page, bookId, 'notes')
  expect((await get(page, bookId, 'notes', note.id)).content).toBe('The pub has two doors')

  const title = page.getByLabel('Title', { exact: true })
  await title.fill('Research')
  await title.press('Enter')
  await expect.poll(async () => (await list(page, bookId, 'notes'))[0].title).toBe('Research')

  // Still there after a reload, and still editable without a conflict.
  await page.reload()
  if (isMobile) await expect(page.getByRole('list', { name: 'Notes' })).toBeVisible()
  await page
    .getByRole('list', { name: 'Notes' })
    .getByRole('button', { name: /Research/ })
    .click()
  await expect(noteEditor(page, 'Research')).toContainText('The pub has two doors')
  await typeInto(page, noteEditor(page, 'Research'), ', front and back.')
  await expect(page.getByRole('status', { name: 'Note save status: Saved' })).toBeVisible({
    timeout: 10_000,
  })
  expect((await get(page, bookId, 'notes', note.id)).content).toBe(
    'The pub has two doors, front and back.',
  )

  await page.getByRole('button', { name: 'Delete…' }).click()
  await page.getByRole('button', { name: 'Delete “Research”' }).click()
  await expect.poll(async () => (await list(page, bookId, 'notes')).length).toBe(0)
})

test('a note saved on another device is never overwritten silently', async ({ page }) => {
  const bookId = await newBook(page)
  const created = await apiCall(page, 'POST', `/api/books/${bookId}/notes`, {
    title: 'Timeline',
    content: '1999',
  })
  const { id } = (await created.json()) as Doc
  await page.goto(`/books/${bookId}?tab=notes`)
  await page
    .getByRole('list', { name: 'Notes' })
    .getByRole('button', { name: /Timeline/ })
    .click()
  const editor = noteEditor(page, 'Timeline')
  await expect(editor).toContainText('1999')

  // Another device saves first.
  expect(
    (
      await apiCall(page, 'PUT', `/api/books/${bookId}/notes/${id}`, {
        baseRevision: 1,
        content: '1999, 2004',
      })
    ).status(),
  ).toBe(200)
  await typeInto(page, editor, ' – phone')

  const alert = page.getByRole('alert')
  await expect(alert).toContainText('changed on another device', { timeout: 10_000 })
  expect((await get(page, bookId, 'notes', id)).content).toBe('1999, 2004')

  await alert.getByRole('button', { name: /Load theirs/ }).click()
  await expect(editor).toHaveText('1999, 2004')
})

test('whiteboards are drawn on and saved, using fonts served by Paul', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Drawing with a mouse is covered on desktop')
  const external: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http'))
      external.push(r.url())
  })

  const bookId = await newBook(page)
  await page.goto(`/books/${bookId}?tab=whiteboards`)
  await expect(page.getByText(/No whiteboards yet/)).toBeVisible()
  await page.getByRole('button', { name: 'New whiteboard' }).click()
  const board = page.getByRole('region', { name: 'Whiteboard: Untitled whiteboard' })
  const canvas = board.locator('canvas.interactive')
  await expect(canvas).toBeVisible({ timeout: 15_000 })

  // Pick the rectangle tool from Excalidraw's toolbar, then drag out a box.
  await tool(board, 'Rectangle').click()
  await expect(board.getByRole('radio', { name: 'Rectangle' })).toBeChecked()
  const box = (await canvas.boundingBox())!
  // Excalidraw opens a style panel on the left when a tool is picked, so draw on the right.
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const
  await page.mouse.move(...at(0.55, 0.3))
  await page.mouse.down()
  await page.mouse.move(...at(0.8, 0.5), { steps: 8 })
  await page.mouse.up()
  // And some text, which needs Excalidraw's handwriting font.
  await tool(board, 'Text').click()
  await expect(board.getByRole('radio', { name: 'Text' })).toBeChecked()
  await page.mouse.click(...at(0.6, 0.75))
  await page.keyboard.type('The Red Lion')
  await page.keyboard.press('Escape')

  await expect(page.getByRole('status', { name: 'Whiteboard save status: Saved' })).toBeVisible({
    timeout: 10_000,
  })
  await expect
    .poll(async () => {
      const [summary] = await list(page, bookId, 'whiteboards')
      const scene = JSON.parse((await get(page, bookId, 'whiteboards', summary.id)).content) as {
        elements: { type: string; text?: string }[]
      }
      return scene.elements.map((e) => e.text ?? e.type).sort()
    })
    .toEqual(['The Red Lion', 'rectangle'])

  // The drawing comes back after a reload.
  await page.reload()
  await page
    .getByRole('list', { name: 'Whiteboards' })
    .getByRole('button', { name: /Untitled whiteboard/ })
    .click()
  await expect(
    page
      .getByRole('region', { name: 'Whiteboard: Untitled whiteboard' })
      .locator('canvas.interactive'),
  ).toBeVisible()

  expect(external).toEqual([])
  const font = await page.request.get('/excalidraw-assets/fonts/Virgil/Virgil-Regular.woff2')
  expect(font.status()).toBe(200)
})
