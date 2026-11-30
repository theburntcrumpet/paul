import type { Book } from '../api/client'

export const BOOK: Book = {
  id: 1,
  title: 'A Shag for Christmas',
  description: 'A festive novella.',
  tags: ['comedy', 'Christmas'],
  currentVersion: 3,
  wordCount: 31250,
  versionsToKeep: -1,
  versionCount: 3,
  language: 'en-GB',
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
}

export const MANUSCRIPT = [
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
