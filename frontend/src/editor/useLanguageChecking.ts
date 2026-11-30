import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api, type Book } from '../api/client'
import { languageCheck, type CheckerStatus, type CheckSettings } from './languageCheck'
import type { MarkdownEditorHandle } from './MarkdownEditor'

const ENABLED_KEY = 'paul:checking-enabled'

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== 'false'
  } catch {
    return true
  }
}

/**
 * Spelling and grammar checking for the editor: the CodeMirror extension (created once), whether
 * it's switched on (remembered per device), the book's language, and what the checker is doing.
 */
export function useLanguageChecking(book: Book, editor: RefObject<MarkdownEditorHandle | null>) {
  const queryClient = useQueryClient()
  const status = useQuery({
    queryKey: ['check-status'],
    queryFn: api.check.status,
    staleTime: Infinity,
  })
  const available = status.data?.enabled === true
  const languages = useQuery({
    queryKey: ['check-languages'],
    queryFn: api.check.languages,
    enabled: available,
    staleTime: Infinity,
  })

  const [switchedOn, setSwitchedOn] = useState(readEnabled)
  const [checkerStatus, setCheckerStatus] = useState<CheckerStatus>('idle')
  const active = available && switchedOn

  // The extension reads these on every run, so changing them needs no new editor.
  const settings = useRef<CheckSettings>({ language: book.language, enabled: active })
  useEffect(() => {
    settings.current = { language: book.language, enabled: active }
  }, [book.language, active])

  // The checker only reads settings.current when it runs (after render), never during render.
  // oxlint-disable-next-line react/refs
  const [extension] = useState(() =>
    languageCheck({
      settings,
      check: async (text, language, signal) =>
        (await api.check.text(text, language, signal)).matches,
      addWord: async (word) => {
        await api.dictionary.add(word)
        void queryClient.invalidateQueries({ queryKey: ['dictionary'] })
      },
      onStatus: setCheckerStatus,
    }),
  )

  const setEnabled = useCallback(
    (on: boolean) => {
      setSwitchedOn(on)
      try {
        localStorage.setItem(ENABLED_KEY, String(on))
      } catch {
        // per-device preference only
      }
      settings.current = { ...settings.current, enabled: available && on }
      editor.current?.recheck()
    },
    [available, editor],
  )

  const changeLanguage = useMutation({
    mutationFn: (language: string) => api.books.setLanguage(book.id, language),
    onSuccess: (updated) => {
      queryClient.setQueryData(['book', book.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['books'] })
      settings.current = { ...settings.current, language: updated.language }
      editor.current?.recheck()
    },
  })

  // Once we know whether LanguageTool is there, run (or clear) the checks.
  useEffect(() => {
    if (status.isSuccess) editor.current?.recheck()
  }, [status.isSuccess, active, editor])

  return {
    extension,
    /** LanguageTool is configured on the server. */
    available,
    /** Checking is on for this device (and available). */
    active,
    switchedOn,
    setEnabled,
    status: checkerStatus,
    languages: languages.data ?? [],
    language: book.language,
    setLanguage: (language: string) => changeLanguage.mutate(language),
    languageError: changeLanguage.error,
  }
}
