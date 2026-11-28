import { expect, test, type Page } from '@playwright/test'
import {
  apiCall,
  chooseNewPassword,
  expectLibrary,
  SIGNED_OUT,
  signIn,
  uniqueName,
} from './helpers'

/** The library card for a book, found by its exact title. */
function card(page: Page, title: string) {
  return page
    .getByRole('list', { name: 'Books' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
}

async function createBook(page: Page, title: string, description: string, tags: string[]) {
  await page.goto('/')
  await expectLibrary(page)
  const open = page.getByRole('button', { name: /^(New book|Create your first book)$/ })
  await open.first().click()
  const dialog = page.getByRole('dialog', { name: 'New book' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByLabel(/Description/).fill(description)
  await dialog.getByLabel('Tags', { exact: true }).fill(`${tags.join(', ')},`)
  await dialog.getByRole('button', { name: 'Create book' }).click()
  await expect(dialog).toBeHidden()
}

test('a book is created, renamed, re-tagged and deleted', async ({ page }) => {
  const title = uniqueName('Novella ')
  const renamed = `${title} (revised)`

  await createBook(page, title, 'A festive novella.', ['comedy', 'Christmas'])

  const created = card(page, title)
  await expect(created).toContainText('A festive novella.')
  await expect(
    created.getByRole('list', { name: `Tags for ${title}` }).getByRole('listitem'),
  ).toHaveText(['Christmas', 'comedy'])
  await expect(created).toContainText('0 words · v1')

  // It survives a reload: it was really stored.
  await page.reload()
  await expect(card(page, title)).toBeVisible()

  await card(page, title)
    .getByRole('button', { name: `Edit details of ${title}` })
    .click()
  const edit = page.getByRole('dialog', { name: 'Edit details' })
  await edit.getByLabel('Title').fill(renamed)
  await edit.getByRole('button', { name: 'Remove comedy' }).click()
  await edit.getByLabel('Tags', { exact: true }).fill('romance,')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toBeHidden()

  const updated = card(page, renamed)
  await expect(updated).toContainText('v2')
  await expect(
    updated.getByRole('list', { name: `Tags for ${renamed}` }).getByRole('listitem'),
  ).toHaveText(['Christmas', 'romance'])
  await expect(card(page, title)).toHaveCount(0)

  await updated.getByRole('button', { name: `Delete ${renamed}` }).click()
  const del = page.getByRole('dialog', { name: 'Delete book?' })
  const confirm = del.getByRole('button', { name: 'Delete book' })
  await expect(confirm).toBeDisabled()
  await del.getByLabel(/to confirm/).fill('delete me')
  await confirm.click()
  await expect(del).toBeHidden()

  await expect(card(page, renamed)).toHaveCount(0)
  await page.reload()
  await expectLibrary(page)
  await expect(card(page, renamed)).toHaveCount(0)
})

test('deleting is refused by the server without the confirmation phrase', async ({ page }) => {
  const title = uniqueName('Guarded ')
  const created = await apiCall(page, 'POST', '/api/books', { title })
  expect(created.status()).toBe(201)
  const { id } = (await created.json()) as { id: number }

  const refused = await apiCall(page, 'DELETE', `/api/books/${id}`, { confirm: 'yes' })
  expect(refused.status()).toBe(400)
  expect(await refused.json()).toMatchObject({ code: 'CONFIRMATION_REQUIRED' })

  await page.goto('/')
  await expect(card(page, title)).toBeVisible()

  const deleted = await apiCall(page, 'DELETE', `/api/books/${id}`, { confirm: 'delete me' })
  expect(deleted.status()).toBe(204)
})

test('every user can see and edit every book', async ({ page, browser }) => {
  const title = uniqueName('Shared ')
  const username = uniqueName('reader')
  expect((await apiCall(page, 'POST', '/api/books', { title })).status()).toBe(201)
  expect(
    (await apiCall(page, 'POST', '/api/users', { username, password: 'temporary-pass' })).status(),
  ).toBe(201)

  const theirs = await browser.newContext({ storageState: SIGNED_OUT })
  const theirPage = await theirs.newPage()
  await signIn(theirPage, username, 'temporary-pass')
  await chooseNewPassword(theirPage, 'temporary-pass', 'their-own-password')
  await expectLibrary(theirPage)

  await expect(card(theirPage, title)).toBeVisible()
  await card(theirPage, title)
    .getByRole('button', { name: `Edit details of ${title}` })
    .click()
  const edit = theirPage.getByRole('dialog', { name: 'Edit details' })
  await edit.getByLabel(/Description/).fill('Edited by a second user.')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toBeHidden()
  await theirs.close()

  await page.goto('/')
  await expect(card(page, title)).toContainText('Edited by a second user.')
})
