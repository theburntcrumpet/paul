import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { api, type CoverInfo } from '../api/client'
import { Button, FormError } from '../components/forms'
import { exportKeys } from './keys'

/** The Kindle cover image (1600 × 2560 px is ideal), used by EPUB exports. */
export function CoverUpload({ bookId, cover }: { bookId: number; cover: CoverInfo | null }) {
  const queryClient = useQueryClient()
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  // Changes after each upload so the preview isn't served from the browser's cache.
  const [revision, setRevision] = useState(0)
  const refresh = () => {
    setRevision((r) => r + 1)
    void queryClient.invalidateQueries({ queryKey: exportKeys(bookId).settings })
  }
  const upload = useMutation({
    mutationFn: (file: File) => api.exports.uploadCover(bookId, file),
    onSuccess: refresh,
    onSettled: () => {
      if (input.current) input.current.value = ''
    },
  })
  const remove = useMutation({
    mutationFn: () => api.exports.deleteCover(bookId),
    onSuccess: refresh,
  })

  return (
    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
      {cover && (
        <img
          src={`${api.exports.coverUrl(bookId)}?v=${revision}`}
          alt="Kindle cover"
          className="h-40 w-auto self-start rounded border border-line"
        />
      )}
      <div className="flex flex-col gap-2 text-sm">
        {cover ? (
          <p>
            Cover: {cover.width} × {cover.height} px {cover.type}
          </p>
        ) : (
          <p className="text-muted">No cover yet. Kindle covers are ideally 1600 × 2560 px.</p>
        )}
        {cover?.warnings.map((w) => (
          <p key={w} className="text-amber-800 dark:text-amber-300">
            {w}
          </p>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={inputId}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line px-4 font-medium hover:bg-line/60"
          >
            {cover ? 'Replace cover…' : 'Choose cover image…'}
          </label>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) upload.mutate(file)
            }}
          />
          {cover && (
            <Button variant="secondary" onClick={() => remove.mutate()} disabled={remove.isPending}>
              Remove cover
            </Button>
          )}
          {upload.isPending && <span role="status">Uploading…</span>}
        </div>
        <FormError>{upload.error?.message ?? remove.error?.message}</FormError>
      </div>
    </div>
  )
}
