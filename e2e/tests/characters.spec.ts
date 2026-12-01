import { expect, test, type Page } from '@playwright/test'
import { apiCall, uniqueName } from './helpers'

interface Cast {
  characters: { id: number; name: string; summary: string; aliases: string[] }[]
  relationships: { fromId: number; toId: number; type: string; label: string }[]
  layout: Record<string, { x: number; y: number }>
}

async function newBook(page: Page, manuscript?: string): Promise<number> {
  const created = await apiCall(page, 'POST', '/api/books', { title: uniqueName('Cast ') })
  const { id } = (await created.json()) as { id: number }
  if (manuscript) {
    await apiCall(page, 'PUT', `/api/books/${id}/content`, { baseVersion: 1, content: manuscript })
  }
  return id
}

async function addCharacter(page: Page, bookId: number, name: string, extra: object = {}) {
  const r = await apiCall(page, 'POST', `/api/books/${bookId}/characters`, { name, ...extra })
  expect(r.status()).toBe(201)
  return ((await r.json()) as { id: number }).id
}

async function cast(page: Page, bookId: number): Promise<Cast> {
  return (await (await page.request.get(`/api/books/${bookId}/characters`)).json()) as Cast
}

test('characters are added, described and related in the Characters tab', async ({
  page,
  isMobile,
}) => {
  const bookId = await newBook(page)
  await page.goto(`/books/${bookId}`)
  await page.getByRole('tab', { name: 'Characters' }).click()
  await expect(page).toHaveURL(/tab=characters/)

  const newCharacter = page.getByRole('form', { name: 'New character' })
  for (const name of ['Maggie', 'Paul', 'Tom']) {
    await newCharacter.getByLabel('New character').fill(name)
    await newCharacter.getByRole('button', { name: 'Add' }).click()
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible()
    // On phones the details replace the list; go back to it.
    if (isMobile) await page.getByRole('button', { name: '← All characters' }).click()
  }

  await page.getByRole('list', { name: 'Characters' }).getByRole('button', { name: /Paul/ }).click()
  const details = page.getByRole('form', { name: 'Details of Paul' })
  await details.getByLabel('Summary').fill('Landlord of the Red Lion')
  await details.getByLabel('Also known as', { exact: true }).fill('Paulie,')
  await details.getByLabel('Description').fill('Gruff, generous, always polishing a glass.')
  await details.getByRole('button', { name: 'Save character' }).click()
  await expect(details.getByRole('button', { name: 'Save character' })).toBeDisabled()

  const relate = page.getByRole('form', { name: 'Add a relationship' })
  await relate.getByLabel('Paul is…').selectOption({ label: 'Partner of' })
  await relate.getByLabel('Character').selectOption({ label: 'Maggie' })
  await relate.getByRole('button', { name: 'Add' }).click()
  await relate.getByLabel('Paul is…').selectOption({ label: 'Parent of' })
  await relate.getByLabel('Character').selectOption({ label: 'Tom' })
  await relate.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('list', { name: 'Relationships of Paul' })).toContainText(
    'Parent of Tom',
  )
  await expect(page.getByRole('list', { name: 'Relationships of Paul' })).toContainText(
    'Partner of Maggie',
  )

  // Everything survives a reload, and Tom sees it from his side.
  await page.reload()
  await page.getByRole('list', { name: 'Characters' }).getByRole('button', { name: /Tom/ }).click()
  await expect(page.getByRole('list', { name: 'Relationships of Tom' })).toContainText(
    'Child of Paul',
  )
  const saved = await cast(page, bookId)
  expect(saved.characters.find((c) => c.name === 'Paul')).toMatchObject({
    summary: 'Landlord of the Red Lion',
    aliases: ['Paulie'],
  })
})

test('the family tree shows the cast, can be tidied, and remembers where cards are', async ({
  page,
  isMobile,
}) => {
  const bookId = await newBook(page)
  const mum = await addCharacter(page, bookId, 'Mum')
  const son = await addCharacter(page, bookId, 'Son')
  await addCharacter(page, bookId, 'Stranger')
  await apiCall(page, 'POST', `/api/books/${bookId}/relationships`, {
    fromId: mum,
    toId: son,
    type: 'PARENT',
  })

  await page.goto(`/books/${bookId}?tab=characters`)
  await page.getByRole('radio', { name: 'Family tree' }).click()
  const graph = page.getByRole('figure', { name: 'Relationship graph' })
  const card = (name: string) => graph.locator('.react-flow__node').filter({ hasText: name })
  for (const name of ['Mum', 'Son', 'Stranger']) await expect(card(name)).toBeVisible()

  // Parents sit above their children.
  const mumBox = (await card('Mum').boundingBox())!
  const sonBox = (await card('Son').boundingBox())!
  expect(mumBox.y).toBeLessThan(sonBox.y)

  await page.getByRole('button', { name: 'Tidy up' }).click()
  await expect.poll(async () => Object.keys((await cast(page, bookId)).layout).length).toBe(3)

  test.skip(isMobile, 'Dragging cards is covered on desktop')
  const before = (await cast(page, bookId)).layout[String(son)]
  const box = (await card('Son').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2 + 80, { steps: 10 })
  await page.mouse.up()
  await expect
    .poll(async () => (await cast(page, bookId)).layout[String(son)].x)
    .toBeGreaterThan(before.x + 50)
})

test('dragging between cards relates characters', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Connecting handles needs a precise pointer; covered on desktop')
  const bookId = await newBook(page)
  await addCharacter(page, bookId, 'Ann')
  await addCharacter(page, bookId, 'Bea')

  await page.goto(`/books/${bookId}?tab=characters`)
  await page.getByRole('radio', { name: 'Family tree' }).click()
  const graph = page.getByRole('figure', { name: 'Relationship graph' })
  const ann = graph.locator('.react-flow__node').filter({ hasText: 'Ann' })
  const bea = graph.locator('.react-flow__node').filter({ hasText: 'Bea' })
  await expect(bea).toBeVisible()

  await ann.locator('.react-flow__handle-bottom').dragTo(bea.locator('.react-flow__handle-top'))
  const dialog = page.getByRole('dialog', { name: 'How are Ann and Bea related?' })
  await dialog.getByLabel('Siblings').check()
  await dialog.getByRole('button', { name: 'Relate them' }).click()
  await expect(dialog).toBeHidden()

  await expect
    .poll(async () => (await cast(page, bookId)).relationships.map((r) => r.type))
    .toEqual(['SIBLING'])
  await expect(graph.getByText('siblings')).toBeVisible()
})

test('character names in the manuscript open their details', async ({ page }) => {
  const bookId = await newBook(page, '# Chapter 1 – Snow\n\nEvie wiped the bar while Adam watched.')
  const eve = await addCharacter(page, bookId, 'Eve', {
    aliases: ['Evie'],
    summary: 'The landlady',
    description: 'Sharp as a tack.',
    colour: '#aa3355',
  })
  const adam = await addCharacter(page, bookId, 'Adam')
  await apiCall(page, 'POST', `/api/books/${bookId}/relationships`, {
    fromId: eve,
    toId: adam,
    type: 'PARTNER',
  })

  await page.goto(`/books/${bookId}`)
  const mention = page.locator('.cm-mention', { hasText: 'Evie' })
  await expect(mention).toBeVisible()
  await expect(page.locator('.cm-mention')).toHaveCount(2)

  await mention.click()
  const card = page.getByRole('article', { name: 'About Eve' })
  await expect(card).toContainText('The landlady')
  await expect(card).toContainText('Partner of Adam')
  await expect(card).toContainText('Sharp as a tack.')

  await card.getByRole('button', { name: 'Edit in the Characters tab →' }).click()
  await expect(page).toHaveURL(new RegExp(`tab=characters&character=${eve}`))
  await expect(page.getByRole('form', { name: 'Details of Eve' })).toBeVisible()
})
