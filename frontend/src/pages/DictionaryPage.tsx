import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api, ApiError } from '../api/client'
import { Button, Field, FormError } from '../components/forms'

const KEY = ['dictionary'] as const

/** The writer's own words: never flagged as misspellings. */
export function DictionaryPage() {
  const queryClient = useQueryClient()
  const words = useQuery({ queryKey: KEY, queryFn: api.dictionary.list })
  const [word, setWord] = useState('')
  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY })
  const add = useMutation({
    mutationFn: (w: string) => api.dictionary.add(w),
    onSuccess: () => {
      setWord('')
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: api.dictionary.remove, onSuccess: refresh })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (word.trim()) add.mutate(word)
  }

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 md:px-8">
      <Link to="/settings" className="text-sm text-accent hover:underline">
        ← Settings
      </Link>
      <h1 className="mt-2 font-serif text-3xl">My dictionary</h1>
      <p className="mt-2 text-muted">
        Words here are never marked as spelling mistakes: character names, dialect, invented words.
        You can also add a word from its underline in the editor.
      </p>

      <form
        onSubmit={submit}
        aria-label="Add a word"
        className="mt-6 flex items-end gap-2"
        noValidate
      >
        <div className="flex-1">
          <Field
            label="Word"
            name="word"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={word}
            onChange={(e) => setWord(e.target.value)}
            error={add.error instanceof ApiError ? add.error.message : undefined}
          />
        </div>
        <Button type="submit" disabled={!word.trim() || add.isPending}>
          Add
        </Button>
      </form>

      {words.isError && <FormError>Couldn’t load your dictionary: {words.error.message}</FormError>}
      {words.data?.length === 0 && <p className="mt-6 text-muted">No words yet.</p>}
      {words.data && words.data.length > 0 && (
        <ul aria-label="Words" className="mt-6 flex flex-wrap gap-2">
          {words.data.map((w) => (
            <li key={w} className="flex items-center gap-1 rounded-full bg-line px-3 py-1">
              {w}
              <button
                type="button"
                aria-label={`Remove ${w}`}
                className="-mr-1 rounded-full px-1 text-muted hover:text-ink"
                onClick={() => remove.mutate(w)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
