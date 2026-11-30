import { del, get, set } from 'idb-keyval'

/** Unsaved editor text kept in this browser so nothing is lost if the tab closes or the network drops. */
export interface Draft {
  /** The server version the text was based on. */
  baseVersion: number
  content: string
  /** When the draft was last written (ISO). */
  updatedAt: string
}

const key = (bookId: number) => `paul:draft:${bookId}`

// IndexedDB can be unavailable (private browsing, storage blocked); drafts are a safety net, so
// failures are swallowed rather than breaking the editor.

export async function loadDraft(bookId: number): Promise<Draft | undefined> {
  try {
    return await get<Draft>(key(bookId))
  } catch {
    return undefined
  }
}

export async function saveDraft(bookId: number, draft: Draft): Promise<void> {
  try {
    await set(key(bookId), draft)
  } catch {
    // ignore
  }
}

export async function clearDraft(bookId: number): Promise<void> {
  try {
    await del(key(bookId))
  } catch {
    // ignore
  }
}

/** Offers text as a .md download from the browser (no server round trip). */
export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
