import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { FormError } from '../components/forms'
import { Heading } from './Heading'
import { exportKeys } from './keys'

/** Paragraphs whose curly quotes won't balance after the typography pass. */
export function TypographyReport({ bookId }: { bookId: number }) {
  const report = useQuery({
    queryKey: exportKeys(bookId).typography,
    queryFn: () => api.exports.typography(bookId),
  })

  return (
    <>
      <Heading>Quote check</Heading>
      {report.isError && <FormError>Couldn’t check the quotes: {report.error.message}</FormError>}
      {report.data?.warnings.length === 0 && (
        <p className="mt-3 text-sm">✓ Opening and closing quotes balance in every paragraph.</p>
      )}
      {report.data && report.data.warnings.length > 0 && (
        <>
          <p className="mt-3 text-sm">
            {report.data.warnings.length === 1
              ? '1 paragraph has'
              : `${report.data.warnings.length} paragraphs have`}{' '}
            unbalanced quotes. That’s fine when speech carries on into the next paragraph; otherwise
            a quote mark is probably missing.
          </p>
          <ul aria-label="Unbalanced quotes" className="mt-3 flex flex-col gap-2">
            {report.data.warnings.map((w) => (
              <li key={w.line} className="rounded-md border border-line px-3 py-2 text-sm">
                <span className="text-muted">
                  {w.chapter ? `${w.chapter} · ` : ''}line {w.line} · {w.opening} “ and {w.closing}{' '}
                  ”
                </span>
                <span className="mt-1 block font-serif">{w.excerpt}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
