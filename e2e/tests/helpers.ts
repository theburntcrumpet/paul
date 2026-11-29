import { expect, type Page } from '@playwright/test'

/** Password the setup project gives the first-run admin account. Test-only. */
export const ADMIN_PASSWORD = process.env.PAUL_E2E_ADMIN_PASSWORD ?? 'e2e-admin-password'
/** The server's out-of-the-box initial admin password (PAUL_ADMIN_PASSWORD default). */
export const INITIAL_ADMIN_PASSWORD = process.env.PAUL_INITIAL_ADMIN_PASSWORD ?? 'admin'

export const REMEMBER_ME_COOKIE = 'paul-remember-me'

/** A storage state with nothing in it: a brand-new browser. */
export const SIGNED_OUT = { cookies: [], origins: [] }

export function uniqueName(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export async function signIn(page: Page, username: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

export async function chooseNewPassword(page: Page, current: string, next: string) {
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await page.getByLabel('Temporary password').fill(current)
  await page.getByLabel('New password', { exact: true }).fill(next)
  await page.getByLabel('Confirm new password').fill(next)
  await page.getByRole('button', { name: 'Save new password' }).click()
}

/**
 * Calls the API with the page's cookies, echoing the CSRF cookie like the app does. Loads the
 * app first if needed so the XSRF-TOKEN cookie exists.
 */
export async function apiCall(
  page: Page,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  data?: unknown,
) {
  let token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value
  if (!token) {
    await page.goto('/')
    token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value
  }
  return page.request.fetch(url, { method, data, headers: { 'X-XSRF-TOKEN': token ?? '' } })
}

export async function expectLibrary(page: Page) {
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
}
