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

/** "1.2 MB", or "48 KB" below a megabyte. */
export function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
