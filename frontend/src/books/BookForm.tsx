import { useId, useState, type FormEvent } from 'react'
import { ApiError, type BookInput } from '../api/client'
import { Button, Field, FormError } from '../components/forms'
import { TagInput } from '../components/TagInput'

interface BookFormProps {
  initial?: BookInput
  submitLabel: string
  pendingLabel: string
  pending: boolean
  error: unknown
  onSubmit: (input: BookInput) => void
  onCancel: () => void
}

const FIELD_FOR_CODE: Record<string, 'title' | 'description' | 'tags'> = {
  INVALID_TITLE: 'title',
  INVALID_DESCRIPTION: 'description',
  INVALID_TAG: 'tags',
  TOO_MANY_TAGS: 'tags',
}

/** Title, description and tags: shared by "New book" and "Edit details". */
export function BookForm({
  initial,
  submitLabel,
  pendingLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: BookFormProps) {
  const descriptionId = useId()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [tags, setTags] = useState<string[]>(initial?.tags ?? [])

  const apiError = error instanceof ApiError ? error : undefined
  const errorField = apiError?.code ? FIELD_FOR_CODE[apiError.code] : undefined
  const formError =
    error && !errorField ? (apiError?.message ?? 'Something went wrong.') : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit({ title: title.trim(), description: description.trim(), tags })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FormError>{formError}</FormError>
      <Field
        label="Title"
        name="title"
        required
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        error={errorField === 'title' ? apiError?.message : undefined}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={descriptionId} className="text-sm font-medium">
          Description <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={descriptionId}
          name="description"
          rows={4}
          maxLength={5000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-invalid={errorField === 'description' ? true : undefined}
          className="rounded-md border border-line bg-transparent px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
        {errorField === 'description' && (
          <p className="text-sm text-red-700 dark:text-red-400">{apiError?.message}</p>
        )}
      </div>
      <TagInput label="Tags" value={tags} onChange={setTags} />
      {errorField === 'tags' && (
        <p className="-mt-3 text-sm text-red-700 dark:text-red-400">{apiError?.message}</p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !title.trim()}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  )
}
