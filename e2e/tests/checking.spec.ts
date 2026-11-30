import { expect, test, type Page } from '@playwright/test'
import { apiCall, uniqueName } from './helpers'

/** LanguageTool can take a moment to warm up after the stack starts. */
const CHECK_TIMEOUT = 20_000

async function bookWith(page: Page, content: string, language?: string): Promise<number> {
  const created = await apiCall(page, 'POST', '/api/books', { title: uniqueName('Checked ') })
  const { id } = (await created.json()) as { id: number }
  expect(
    (await apiCall(page, 'PUT', `/api/books/${id}/content`, { baseVersion: 1, content })).status(),
  ).toBe(200)
  if (language) {
    expect((await apiCall(page, 'PATCH', `/api/books/${id}`, { language })).status()).toBe(200)
  }
  return id
}

const underline = (page: Page, word: string) =>
  page.locator('.cm-lintRange', { hasText: new RegExp(`^${word}$`) })

test.beforeEach(async ({ page }) => {
  // Make sure checking is on for this browser (it's remembered per device).
  await page.addInitScript(() => localStorage.removeItem('paul:checking-enabled'))
})

test('the server checks markdown prose and reports where problems are', async ({ page }) => {
  const text = '# Chapter 1 – Snow\n\n* * *\n\nIt was *colld* outside.'
  const response = await apiCall(page, 'POST', '/api/check', { text, language: 'en-GB' })
  expect(response.status()).toBe(200)
  const { matches } = (await response.json()) as {
    matches: { offset: number; length: number; issueType: string; replacements: string[] }[]
  }
  const spelling = matches.filter((m) => m.issueType === 'misspelling')
  expect(spelling.map((m) => text.slice(m.offset, m.offset + m.length))).toEqual(['colld'])
  expect(spelling[0].replacements).toContain('cold')
})

test('mistakes are underlined and can be fixed from the suggestion', async ({ page }) => {
  const id = await bookWith(page, '# Chapter 1 – Snow\n\n* * *\n\nIt was colld outside.')
  await page.goto(`/books/${id}`)
  await expect(page.getByRole('checkbox', { name: 'Check spelling & grammar' })).toBeChecked()
  await expect(page.locator('.cm-content')).toHaveAttribute('spellcheck', 'false')

  const mistake = underline(page, 'colld')
  await expect(mistake).toBeVisible({ timeout: CHECK_TIMEOUT })
  // Markdown syntax (heading hashes, the scene break) is never flagged.
  await expect(page.locator('.cm-lintRange')).toHaveCount(1)

  await mistake.hover()
  await page.getByRole('button', { name: 'Action: cold.', exact: true }).click()

  await expect(page.locator('.cm-content')).toContainText('It was cold outside.')
  await expect(page.locator('.cm-lintRange')).toHaveCount(0, { timeout: CHECK_TIMEOUT })
  await expect(page.getByRole('status', { name: 'Save status: Saved' })).toBeVisible({
    timeout: 10_000,
  })
})

test('words added to the dictionary stay accepted', async ({ page }) => {
  // Letters only: LanguageTool doesn't treat words containing digits as misspellings.
  const name = `Zorbl${Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`
  const id = await bookWith(page, `${name} walked to the shop.`)
  await page.goto(`/books/${id}`)

  const flagged = underline(page, name)
  await expect(flagged).toBeVisible({ timeout: CHECK_TIMEOUT })
  await flagged.hover()
  await page.getByRole('button', { name: 'Action: Add to dictionary.', exact: true }).click()
  await expect(flagged).toHaveCount(0)

  await page.reload()
  await expect(page.locator('.cm-content')).toContainText(name)
  // Give the checker time to run, then confirm it still isn't flagged.
  await page.waitForTimeout(2_000)
  await expect(underline(page, name)).toHaveCount(0)

  await page.goto('/settings/dictionary')
  const words = page.getByRole('list', { name: 'Words' })
  const entry = words.getByRole('listitem').filter({ hasText: name })
  await expect(entry).toBeVisible()
  await words.getByRole('button', { name: `Remove ${name}` }).click()
  await expect(entry).toHaveCount(0)
})

test('changing the book language re-checks in that language', async ({ page }) => {
  const id = await bookWith(page, 'Das Haus ist sehr schön und der Garten ist groß.')
  await page.goto(`/books/${id}`)

  await expect(page.locator('.cm-lintRange').first()).toBeVisible({ timeout: CHECK_TIMEOUT })

  await page.getByRole('combobox', { name: 'Book language' }).selectOption('de-DE')
  await expect(page.locator('.cm-lintRange')).toHaveCount(0, { timeout: CHECK_TIMEOUT })

  const book = await page.request.get(`/api/books/${id}`)
  expect(((await book.json()) as { language: string }).language).toBe('de-DE')
})

test('checking can be switched off, leaving the browser spellchecker', async ({ page }) => {
  const id = await bookWith(page, 'It was colld outside.')
  await page.goto(`/books/${id}`)
  await expect(underline(page, 'colld')).toBeVisible({ timeout: CHECK_TIMEOUT })

  await page.getByRole('checkbox', { name: 'Check spelling & grammar' }).uncheck()

  await expect(page.locator('.cm-lintRange')).toHaveCount(0, { timeout: 5_000 })
  await expect(page.locator('.cm-content')).toHaveAttribute('spellcheck', 'true')
})
