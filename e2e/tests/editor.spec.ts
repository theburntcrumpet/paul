import { expect, test, type Page } from '@playwright/test'
import { ADMIN_STATE } from '../playwright.config'
import { apiCall, uniqueName } from './helpers'

const CHAPTERED = [
  '# Chapter 1 – 23rd December',
  '',
  'Snow had settled on the village.',
  '',
  '* * *',
  '',
  'Later that night.',
  '',
  '# Chapter 2 – 24th December',
  '',
  'Christmas Eve.',
  '',
  '## Three Years Later',
  '',
  'Everything had changed.',
].join('\n')

/** Creates a book through the API, optionally with a manuscript; returns its id. */
async function createBook(page: Page, content?: string): Promise<number> {
  const created = await apiCall(page, 'POST', '/api/books', { title: uniqueName('Editor ') })
  expect(created.status()).toBe(201)
  const { id } = (await created.json()) as { id: number }
  if (content !== undefined) {
    const saved = await apiCall(page, 'PUT', `/api/books/${id}/content`, {
      baseVersion: 1,
      content,
    })
    expect(saved.status()).toBe(200)
  }
  return id
}

function editor(page: Page) {
  return page.locator('.cm-content')
}

function saveStatus(page: Page) {
  return page.getByRole('status', { name: /^Save status:/ })
}

async function typeAtEnd(page: Page, text: string) {
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  // Line breaks go in as text input, the way phone keyboards send them: with an Android user
  // agent CodeMirror ignores desktop-style Enter key events, which real devices never send.
  const android = await page.evaluate(() => /Android/.test(navigator.userAgent))
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      if (android) await page.keyboard.insertText('\n')
      else await page.keyboard.press('Enter')
    }
    await page.keyboard.type(lines[i])
  }
}

async function serverText(page: Page, id: number) {
  const response = await page.request.get(`/api/books/${id}/content`)
  return (await response.json()) as { content: string; version: number }
}

test('writing is autosaved and survives a reload', async ({ page }) => {
  const id = await createBook(page)
  await page.goto(`/books/${id}`)
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved')

  await typeAtEnd(page, '# Chapter 1 – Snow\n\nIt was cold.')
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Unsaved changes')
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved', { timeout: 10_000 })
  expect((await serverText(page, id)).content).toBe('# Chapter 1 – Snow\n\nIt was cold.')

  await page.reload()
  await expect(editor(page)).toContainText('It was cold.')
  await expect(page.getByText('6 words')).toBeVisible()
})

test('the outline lists chapters and jumps to them', async ({ page, isMobile }) => {
  const filler = Array.from(
    { length: 200 },
    (_, i) => `Paragraph ${i + 1} of the first chapter.`,
  ).join('\n\n')
  const id = await createBook(page, CHAPTERED.replace('Later that night.', filler))
  await page.goto(`/books/${id}`)

  let outline = page.getByRole('complementary', { name: 'Outline' })
  if (isMobile) {
    await page.getByRole('button', { name: 'Chapters' }).click()
    outline = page.getByRole('dialog', { name: 'Chapters' })
  }
  const chapters = outline.getByRole('navigation', { name: 'Chapters' }).getByRole('button')
  await expect(chapters).toHaveText([
    'Chapter 123rd December',
    'Chapter 224th December',
    'Three Years Later',
  ])

  const target = page.locator('.cm-line', { hasText: '## Three Years Later' })
  await expect(target).not.toBeInViewport()
  await chapters.filter({ hasText: 'Three Years Later' }).click()
  await expect(target).toBeInViewport()
})

test('saves made on another device appear here; conflicting edits ask first', async ({
  browser,
  page,
}) => {
  const id = await createBook(page, 'Shared opening line.')
  const laptop = page
  const phoneContext = await browser.newContext({ storageState: ADMIN_STATE })
  const phone = await phoneContext.newPage()
  await laptop.goto(`/books/${id}`)
  await phone.goto(`/books/${id}`)
  await expect(saveStatus(phone)).toHaveAccessibleName('Save status: Saved')

  // Laptop writes; the idle phone picks it up when it regains focus.
  await typeAtEnd(laptop, ' Laptop sentence.')
  await expect(saveStatus(laptop)).toHaveAccessibleName('Save status: Saved', { timeout: 10_000 })
  await phone.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(editor(phone)).toContainText('Shared opening line. Laptop sentence.')
  await expect(phone.getByText('Updated with changes saved on another device.')).toBeVisible()

  // Both edit at once: the second save is a conflict, never a silent overwrite.
  await typeAtEnd(laptop, ' More from the laptop.')
  await expect(saveStatus(laptop)).toHaveAccessibleName('Save status: Saved', { timeout: 10_000 })
  await typeAtEnd(phone, ' Typed on the phone.')
  const conflict = phone.getByRole('alert')
  await expect(conflict).toContainText('saved on another device', { timeout: 10_000 })
  expect((await serverText(page, id)).content).toBe(
    'Shared opening line. Laptop sentence. More from the laptop.',
  )

  await conflict.getByRole('button', { name: 'Keep mine' }).click()
  await expect(saveStatus(phone)).toHaveAccessibleName('Save status: Saved')
  expect((await serverText(page, id)).content).toBe(
    'Shared opening line. Laptop sentence. Typed on the phone.',
  )

  // The laptop's version is still in the history.
  await phone.getByRole('button', { name: 'History' }).click()
  const history = phone.getByRole('dialog', { name: 'Version history' })
  await expect(
    history.getByRole('list', { name: 'Versions' }).getByRole('listitem').first(),
  ).toContainText('Saved')
  await phoneContext.close()
})

test('an old version can be compared and restored, and nothing is lost', async ({ page }) => {
  const id = await createBook(page, 'First draft.')
  expect(
    (
      await apiCall(page, 'PUT', `/api/books/${id}/content`, {
        baseVersion: 2,
        content: 'Second draft.',
      })
    ).status(),
  ).toBe(200)
  await page.goto(`/books/${id}`)
  await expect(editor(page)).toContainText('Second draft.')

  await page.getByRole('button', { name: 'History' }).click()
  const history = page.getByRole('dialog', { name: 'Version history' })
  await history.getByRole('button', { name: 'Compare version 2' }).click()
  const diff = history.getByRole('region', { name: 'Differences between version 2 and now' })
  await expect(diff).toContainText('First draft.')
  await expect(diff).toContainText('Second draft.')

  await history.getByRole('button', { name: 'Restore version 2…' }).click()
  await history.getByRole('button', { name: 'Yes, restore version 2' }).click()
  await expect(history).toBeHidden()

  await expect(editor(page)).toHaveText('First draft.')
  await expect(page.getByText('Restored the text from version 2.')).toBeVisible()
  const now = await serverText(page, id)
  expect(now).toMatchObject({ version: 4, content: 'First draft.' })
  const v3 = await page.request.get(`/api/books/${id}/versions/3/content`)
  expect(((await v3.json()) as { content: string }).content).toBe('Second draft.')
})

test('the manuscript downloads as markdown', async ({ page }) => {
  const id = await createBook(page, CHAPTERED)
  await page.goto(`/books/${id}`)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download .md' }).click(),
  ])

  expect(download.suggestedFilename()).toMatch(/^editor-.*\.md$/)
  const path = await download.path()
  const { readFile } = await import('node:fs/promises')
  expect(await readFile(path, 'utf-8')).toBe(CHAPTERED)
})

test('writing offline is kept and saved when the connection returns', async ({ page, context }) => {
  const id = await createBook(page, 'Before the tunnel.')
  await page.goto(`/books/${id}`)
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved')

  await context.setOffline(true)
  await typeAtEnd(page, ' In the tunnel.')
  await expect(saveStatus(page)).toHaveAccessibleName(
    'Save status: Offline – kept on this device',
    {
      timeout: 10_000,
    },
  )

  await context.setOffline(false)
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved', { timeout: 15_000 })
  expect((await serverText(page, id)).content).toBe('Before the tunnel. In the tunnel.')
})

test('unsaved text survives closing the tab while offline', async ({ page, context }) => {
  const id = await createBook(page, 'Opening.')
  await page.goto(`/books/${id}`)
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved')

  // Genuinely offline, so even the save attempted as the tab closes can't get through.
  await context.setOffline(true)
  await typeAtEnd(page, ' Never reached the server.')
  await expect(saveStatus(page)).toHaveAccessibleName(
    'Save status: Offline – kept on this device',
    {
      timeout: 10_000,
    },
  )
  await page.close()
  await context.setOffline(false)
  expect((await serverText(await context.newPage(), id)).content).toBe('Opening.')

  // Reopen the book in the same browser.
  const again = await context.newPage()
  await again.goto(`/books/${id}`)
  await expect(
    again.getByText('Restored changes you hadn’t saved yet on this device.'),
  ).toBeVisible()
  await expect(editor(again)).toContainText('Opening. Never reached the server.')
  await expect(saveStatus(again)).toHaveAccessibleName('Save status: Saved', { timeout: 10_000 })
  expect((await serverText(again, id)).content).toBe('Opening. Never reached the server.')
})

test('a novel-length manuscript opens quickly and stays responsive', async ({ page, isMobile }) => {
  test.slow()
  const paragraph =
    'The snow fell softly over the rooftops while somebody, somewhere, put the kettle on. '.repeat(
      10,
    )
  const chapters = Array.from(
    { length: 60 },
    (_, i) => `# Chapter ${i + 1} – Day ${i + 1}\n\n${`${paragraph}\n\n`.repeat(17)}`,
  )
  const novel = chapters.join('\n') // ≈ 150,000 words
  const id = await createBook(page, novel)

  const started = Date.now()
  await page.goto(`/books/${id}`)
  await expect(editor(page)).toBeVisible()
  await expect(page.getByText(/^1[45]\d,\d{3} words$/)).toBeVisible()
  const openMs = Date.now() - started
  expect(openMs).toBeLessThan(5_000)

  if (!isMobile) {
    await expect(
      page.getByRole('complementary', { name: 'Outline' }).getByRole('button'),
    ).toHaveCount(60)
  }

  // Typing 40 characters at the end of 150k words: each keystroke must be handled promptly.
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  const typingStarted = Date.now()
  await page.keyboard.type(' The end, at last, after all that snow!!', { delay: 0 })
  const typingMs = Date.now() - typingStarted
  expect(typingMs).toBeLessThan(4_000)
  await expect(saveStatus(page)).toHaveAccessibleName('Save status: Saved', { timeout: 15_000 })
  expect(
    (await serverText(page, id)).content.endsWith('The end, at last, after all that snow!!'),
  ).toBe(true)
})
