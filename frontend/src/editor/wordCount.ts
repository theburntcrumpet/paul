/** Tokens that are only markdown syntax or punctuation; mirrors the server's Manuscripts.wordCount. */
const MARKUP_ONLY = /^[#*\-_>`~|=+–—…]+$/

export function wordCount(text: string): number {
  let count = 0
  for (const token of text.split(/\s+/)) {
    if (token && !MARKUP_ONLY.test(token)) count++
  }
  return count
}
