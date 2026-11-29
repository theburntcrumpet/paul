import type { Book } from '../api/client'

export const BOOK: Book = {
  id: 1,
  title: 'A Shag for Christmas',
  description: 'A festive novella.',
  tags: ['comedy', 'Christmas'],
  currentVersion: 3,
  wordCount: 31250,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
}
