import { crc32, deflateSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { apiCall, uniqueName } from './helpers'

/**
 * Golden-file tests for the publishing export: a small sample manuscript goes through the real
 * pandoc → XeLaTeX → pdffonts and pandoc → EPUBCheck pipelines in the container image.
 */

/** Pages the sample typesets to at 6 × 9 in with Crimson Text. Update it if the design changes. */
const GOLDEN_PAGES = 11

function sampleManuscript() {
  const paragraph = (chapter: number, n: number) =>
    `"Well," said Paul, "that's paragraph ${n} of chapter ${chapter}..." He put t'kettle on - ` +
    `the old one - and *waited*. Prices rose by 50% & the #1 cafe's {menu} cost $5_000 ~ ^roughly.`
  const chapters = [1, 2, 3].map((c) =>
    [
      `# Chapter ${c} - ${20 + c}th December`,
      '',
      ...Array.from({ length: 8 }, (_, n) => [paragraph(c, n), '']).flat(),
      '## Three Years Later',
      '',
      '* * *',
      '',
      'A scene with **bold**, an image ![a secret](/etc/passwd) and \\input{/etc/passwd}.',
      '',
    ].join('\n'),
  )
  // One paragraph whose quotes don't balance, for the quote check.
  return ['"Before it all began, she said.', '', ...chapters].join('\n')
}

/** A plain PNG, built by hand so the test needs no image library. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.writeUInt8(8, 8) // bit depth
  header.writeUInt8(2, 9) // RGB
  const row = Buffer.alloc(1 + width * 3, 0x60)
  row[0] = 0 // no filter
  const pixels = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function bookWithManuscript(page: Page) {
  const title = uniqueName('Export ')
  const created = await apiCall(page, 'POST', '/api/books', { title })
  const { id } = (await created.json()) as { id: number }
  const saved = await apiCall(page, 'PUT', `/api/books/${id}/content`, {
    baseVersion: 1,
    content: sampleManuscript(),
  })
  expect(saved.status()).toBe(200)
  return { id, title }
}

interface Job {
  id: number
  status: string
  result: Record<string, unknown>
}

test('exports a KDP paperback PDF and a valid Kindle EPUB', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Exports are slow to build; the export page on mobile is checked below')
  test.setTimeout(300_000)
  const { id, title } = await bookWithManuscript(page)

  await page.goto(`/books/${id}`)
  await page.getByRole('link', { name: 'Export', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/books/${id}/export$`))
  await expect(page.getByRole('heading', { name: `Export “${title}”` })).toBeVisible()
  await expect(page.getByText('1 paragraph has unbalanced quotes', { exact: false })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Unbalanced quotes' })).toContainText(
    '“Before it all began, she said.',
  )

  await page.getByLabel('Author name').fill('Matt Crumpet')
  await page.getByLabel('Choose cover image…').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: png(1600, 2560),
  })
  await expect(page.getByText('Cover: 1600 × 2560 px PNG')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Kindle cover' })).toBeVisible()

  // Paperback PDF.
  await page.getByRole('button', { name: 'Export paperback PDF' }).click()
  const pdfLink = page.getByRole('link', { name: 'Download PDF' })
  await expect(pdfLink).toBeVisible({ timeout: 180_000 })
  await expect(page.getByText(/✓ All \d+ fonts are embedded, as KDP requires\./)).toBeVisible()

  const jobs = (await (await page.request.get(`/api/books/${id}/export/jobs`)).json()) as Job[]
  const pdfJob = jobs.find((j) => j.status === 'SUCCEEDED')!
  const pdf = pdfJob.result as {
    pageCount: number
    allFontsEmbedded: boolean
    fonts: { name: string; embedded: boolean }[]
    innerMargin: number
  }
  expect(pdf.pageCount).toBe(GOLDEN_PAGES)
  expect(pdf.allFontsEmbedded).toBe(true)
  expect(pdf.fonts.length).toBeGreaterThanOrEqual(2)
  for (const font of pdf.fonts) expect(font.name).toMatch(/CrimsonText-/)
  expect(pdf.innerMargin).toBe(0.8)

  const pdfDownload = await Promise.all([page.waitForEvent('download'), pdfLink.click()]).then(
    ([d]) => d,
  )
  expect(pdfDownload.suggestedFilename()).toBe(`${title}.pdf`)
  const pdfBytes = await readFile((await pdfDownload.path())!)
  expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')

  // The cover calculator picks up the page count: spine = pages × 0.0025 in on cream.
  const spine = Math.round(GOLDEN_PAGES * 0.0025 * 1000) / 1000
  await expect(page.getByLabel('Cover size')).toContainText(`Spine width${spine} in`)

  // Kindle EPUB, with the cover.
  await page.getByRole('button', { name: 'Export Kindle EPUB' }).click()
  const epubLink = page.getByRole('link', { name: 'Download EPUB' })
  await expect(epubLink).toBeVisible({ timeout: 120_000 })
  const epubCard = page.getByRole('listitem', { name: /Kindle EPUB export/ })
  await expect(epubCard).toContainText('✓ EPUBCheck found no errors')
  await expect(epubCard).toContainText('with cover')

  const epubDownload = await Promise.all([page.waitForEvent('download'), epubLink.click()]).then(
    ([d]) => d,
  )
  expect(epubDownload.suggestedFilename()).toBe(`${title}.epub`)
  const epubBytes = await readFile((await epubDownload.path())!)
  // An EPUB is a zip whose first entry is the uncompressed "mimetype" file.
  expect(epubBytes.subarray(0, 2).toString('latin1')).toBe('PK')
  expect(epubBytes.subarray(30, 58).toString('latin1')).toBe('mimetypeapplication/epub+zip')
})

test('the export options fit a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone layout only')
  const { id } = await bookWithManuscript(page)

  await page.goto(`/books/${id}/export`)

  await expect(page.getByLabel('Author name')).toBeVisible()
  await expect(page.getByLabel('Trim size')).toHaveValue('T6X9')
  await expect(page.getByRole('button', { name: 'Export paperback PDF' })).toBeEnabled()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})
