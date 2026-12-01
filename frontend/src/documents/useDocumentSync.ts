import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, isRevisionConflict, type BookDocument, type DocumentKind } from '../api/client'

export type DocumentSaveState =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; currentRevision: number }

/** Save this long after the last change. */
export const DOCUMENT_SAVE_DELAY_MS = 1_500
const RETRY_MS = 10_000

/**
 * Autosaves a note or whiteboard. Saving replaces the content, but sends the revision it
 * started from, so a save from another device is never silently overwritten: the user chooses.
 */
export function useDocumentSync({
  bookId,
  kind,
  doc,
  read,
  replace,
}: {
  bookId: number
  kind: DocumentKind
  doc: BookDocument
  /** Current content, or null if the editor is gone. */
  read: () => string | null
  /** Shows content loaded from the server (after "load theirs"). */
  replace: (content: string) => void
}) {
  const queryClient = useQueryClient()
  const revision = useRef(doc.revision)
  const saved = useRef(doc.content)
  const [state, setStateValue] = useState<DocumentSaveState>({ kind: 'saved' })
  const stateRef = useRef<DocumentSaveState>(state)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const inFlight = useRef(false)
  const again = useRef(false)
  /** The latest `save`, for timers that outlive the render that scheduled them. */
  const saveRef = useRef<() => Promise<void>>(async () => {})

  const setState = useCallback((next: DocumentSaveState) => {
    stateRef.current = next
    setStateValue(next)
  }, [])

  const save = useCallback(
    async (opts: { content?: string; force?: boolean; title?: string } = {}) => {
      if (stateRef.current.kind === 'conflict' && !opts.force) return
      if (inFlight.current) {
        again.current = true
        return
      }
      clearTimeout(timer.current)
      const content = opts.content ?? read()
      if (content === null) return
      if (!opts.force && opts.title === undefined && content === saved.current) {
        setState({ kind: 'saved' })
        return
      }
      inFlight.current = true
      setState({ kind: 'saving' })
      try {
        const result = await api.documents.save(bookId, kind, doc.id, revision.current, {
          content,
          ...(opts.title !== undefined ? { title: opts.title } : {}),
        })
        revision.current = result.revision
        saved.current = content
        void queryClient.invalidateQueries({ queryKey: ['documents', bookId, kind] })
        const now = read()
        setState(now === null || now === content ? { kind: 'saved' } : { kind: 'dirty' })
        if (now !== null && now !== content) again.current = true
      } catch (e) {
        if (isRevisionConflict(e)) {
          setState({ kind: 'conflict', currentRevision: e.body.currentRevision })
        } else {
          setState({ kind: 'error', message: e instanceof Error ? e.message : 'Unknown error' })
          timer.current = setTimeout(() => void saveRef.current(), RETRY_MS)
        }
      } finally {
        inFlight.current = false
        if (again.current && stateRef.current.kind !== 'conflict') {
          again.current = false
          timer.current = setTimeout(() => void saveRef.current(), DOCUMENT_SAVE_DELAY_MS)
        }
      }
    },
    [bookId, kind, doc.id, read, setState, queryClient],
  )
  useEffect(() => {
    saveRef.current = () => save()
  }, [save])

  /** Call on every change. */
  const edited = useCallback(() => {
    if (stateRef.current.kind === 'conflict') return
    if (stateRef.current.kind !== 'saving') setState({ kind: 'dirty' })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void saveRef.current(), DOCUMENT_SAVE_DELAY_MS)
  }, [setState])

  /** Save on leaving, using the editor's final content (it may already be gone). */
  const flush = useCallback(
    (content: string) => {
      if (content !== saved.current && stateRef.current.kind !== 'conflict') void save({ content })
    },
    [save],
  )

  const loadTheirs = useCallback(async () => {
    const latest = await api.documents.get(bookId, kind, doc.id)
    revision.current = latest.revision
    saved.current = latest.content
    replace(latest.content)
    setState({ kind: 'saved' })
  }, [bookId, kind, doc.id, replace, setState])

  const keepMine = useCallback(async () => {
    const current = stateRef.current
    if (current.kind !== 'conflict') return
    revision.current = current.currentRevision
    await save({ force: true })
  }, [save])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (stateRef.current.kind !== 'saved') e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      clearTimeout(timer.current)
    }
  }, [])

  return {
    state,
    edited,
    flush,
    saveNow: () => save(),
    loadTheirs,
    keepMine,
    /** Renames, saving the current content with it so title and content share one revision. */
    rename: (title: string) => save({ title }),
  }
}
