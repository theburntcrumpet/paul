export function exportKeys(bookId: number) {
  return {
    settings: ['export-settings', bookId] as const,
    jobs: ['export-jobs', bookId] as const,
    typography: ['export-typography', bookId] as const,
  }
}

/** The newest successful export of a format, if any. */
export function latestSucceeded<T extends { format: string; status: string }>(
  jobs: T[],
  format: T['format'],
) {
  return jobs.find((j) => j.format === format && j.status === 'SUCCEEDED')
}
