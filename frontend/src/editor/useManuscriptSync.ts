import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api, ApiError, isVersionConflict, type Manuscript } from '../api/client'
import { clearDraft, downloadText, loadDraft, saveDraft, type Draft } from './drafts'
import type { MarkdownEditorHandle } from './MarkdownEditor'

export type SaveState =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  /** The network is down; text is safe in this browser and will be saved when it's back. */
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  /** Another device saved first; the user decides what happens to their text. */
  | { kind: 'conflict'; currentVersion: number }
  /** Unsaved text from an earlier session on this device, but the book has moved on since. */
  | { kind: 'stale-draft'; draft: Draft; currentVersion: number }

export interface Notice {
  text: string
}

/** Save this long after typing pauses… */
export const AUTOSAVE_IDLE_MS = 2_000
/** …and at least this often while typing continuously. */
export const AUTOSAVE_MAX_MS = 30_000
/** Keep a copy of unsaved text in IndexedDB this soon after each edit. */
export const DRAFT_DELAY_MS = 750
/** Look for saves from other devices this often while the tab is visible. */
export const REMOTE_CHECK_MS = 60_000
const RETRY_MS = [5_000, 10_000, 30_000, 60_000]

interface Options {
  bookId: number
  title: string
  initial: Manuscript
  editor: RefObject<MarkdownEditorHandle | null>
  /** Called after the editor's text was replaced programmatically (load latest, restore draft). */
  onReplaced: () => void
}

/**
 * Keeps the editor and the server in step across devices:
 *
 * - autosaves shortly after typing pauses (and periodically during long bursts)
 * - keeps unsaved text in IndexedDB, so a closed tab or dead network loses nothing
 * - retries when offline and saves as soon as the connection returns
 * - picks up saves made on other devices when nothing is pending here
 * - never overwrites another device's save silently: a conflict asks the user
 */
export function useManuscriptSync({ bookId, title, initial, editor, onReplaced }: Options) {
  const queryClient = useQueryClient()
  const base = useRef(initial.version)
  const savedText = useRef(initial.content)
  const [state, setStateValue] = useState<SaveState>({ kind: 'saved' })
  const stateRef = useRef<SaveState>(state)
  const [notice, setNotice] = useState<Notice>()

  const timers = useRef<{
    idle?: ReturnType<typeof setTimeout>
    max?: ReturnType<typeof setTimeout>
    draft?: ReturnType<typeof setTimeout>
    retry?: ReturnType<typeof setTimeout>
  }>({})
  const inFlight = useRef(false)
  const saveAgain = useRef(false)
  const retries = useRef(0)
  /** The latest `save`, for timers that outlive the render that scheduled them. */
  const saveRef = useRef<(options: { autosave: boolean }) => Promise<void>>(async () => {})

  const setState = useCallback((next: SaveState) => {
    stateRef.current = next
    setStateValue(next)
  }, [])

  /** The editor's text, or null once the editor is gone (never treat that as "empty"). */
  const currentKind = (): SaveState['kind'] => stateRef.current.kind

  const text = useCallback((): string | null => editor.current?.getText() ?? null, [editor])
  const blocked = () => {
    const kind = stateRef.current.kind
    return kind === 'conflict' || kind === 'stale-draft'
  }

  const clearTimers = useCallback(() => {
    const t = timers.current
    clearTimeout(t.idle)
    clearTimeout(t.max)
    clearTimeout(t.retry)
    t.idle = t.max = t.retry = undefined
  }, [])

  const accept = useCallback(
    (version: number, content: string, wordCount: number) => {
      base.current = version
      savedText.current = content
      queryClient.setQueryData<Manuscript>(['manuscript', bookId], { version, content, wordCount })
      void queryClient.invalidateQueries({ queryKey: ['book', bookId] })
      void queryClient.invalidateQueries({ queryKey: ['books'] })
      void queryClient.invalidateQueries({ queryKey: ['versions', bookId] })
    },
    [bookId, queryClient],
  )

  const save = useCallback(
    async ({
      autosave,
      content: given,
      force = false,
    }: {
      autosave: boolean
      /** Text to save instead of reading the editor (used as the editor unmounts). */
      content?: string
      /** Save even if the text matches what this device last saved (resolving a conflict). */
      force?: boolean
    }) => {
      if (blocked()) return
      if (inFlight.current) {
        saveAgain.current = true
        return
      }
      const content = given ?? text()
      if (content === null) return
      clearTimers()
      if (!force && content === savedText.current) {
        setState({ kind: 'saved' })
        void clearDraft(bookId)
        return
      }
      inFlight.current = true
      setState({ kind: 'saving' })
      try {
        const result = await api.books.saveContent(bookId, base.current, content, autosave)
        retries.current = 0
        accept(result.version, content, result.wordCount)
        const now = text()
        if (now === null || now === content) {
          setState({ kind: 'saved' })
          void clearDraft(bookId)
        } else {
          setState({ kind: 'dirty' })
          saveAgain.current = true
        }
      } catch (e) {
        if (isVersionConflict(e)) {
          setState({ kind: 'conflict', currentVersion: e.body.currentVersion })
        } else if (e instanceof ApiError && e.status === 401) {
          // Signed out: the route guard takes over; the draft keeps the text.
          setState({ kind: 'dirty' })
        } else {
          const offline = !(e instanceof ApiError)
          setState(offline ? { kind: 'offline' } : { kind: 'error', message: e.message })
          const delay = RETRY_MS[Math.min(retries.current++, RETRY_MS.length - 1)]
          timers.current.retry = setTimeout(() => void saveRef.current({ autosave: true }), delay)
        }
      } finally {
        inFlight.current = false
        if (saveAgain.current && !blocked()) {
          saveAgain.current = false
          timers.current.idle = setTimeout(
            () => void saveRef.current({ autosave: true }),
            AUTOSAVE_IDLE_MS,
          )
        }
      }
    },
    [accept, bookId, clearTimers, setState, text],
  )
  useEffect(() => {
    saveRef.current = save
  }, [save])

  /** Call on every edit. */
  const edited = useCallback(() => {
    const kind = stateRef.current.kind
    if (kind === 'saved' || kind === 'error') setState({ kind: 'dirty' })
    setNotice(undefined)
    const t = timers.current
    clearTimeout(t.draft)
    t.draft = setTimeout(() => {
      const content = text()
      if (content === null) return
      void saveDraft(bookId, {
        baseVersion: base.current,
        content,
        updatedAt: new Date().toISOString(),
      })
    }, DRAFT_DELAY_MS)
    if (blocked()) return
    clearTimeout(t.idle)
    t.idle = setTimeout(() => void save({ autosave: true }), AUTOSAVE_IDLE_MS)
    t.max ??= setTimeout(() => void save({ autosave: true }), AUTOSAVE_MAX_MS)
  }, [bookId, save, setState, text])

  const replaceWith = useCallback(
    (manuscript: Manuscript) => {
      accept(manuscript.version, manuscript.content, manuscript.wordCount)
      editor.current?.setText(manuscript.content)
      onReplaced()
    },
    [accept, editor, onReplaced],
  )

  /** Conflict / stale draft: throw away this device's text and show what's on the server. */
  const loadLatest = useCallback(async () => {
    clearTimers()
    const latest = await api.books.content(bookId)
    replaceWith(latest)
    await clearDraft(bookId)
    setState({ kind: 'saved' })
  }, [bookId, clearTimers, replaceWith, setState])

  /**
   * Conflict / stale draft: save this device's text on top of the latest version. Nothing is
   * lost: the other device's save stays in the history.
   */
  const keepMine = useCallback(async () => {
    const current = stateRef.current
    if (current.kind === 'conflict') {
      base.current = current.currentVersion
    } else if (current.kind === 'stale-draft') {
      base.current = current.currentVersion
      editor.current?.setText(current.draft.content)
      onReplaced()
    } else {
      return
    }
    setState({ kind: 'dirty' })
    await save({ autosave: false, force: true })
  }, [editor, onReplaced, save, setState])

  const downloadMine = useCallback(() => {
    const current = stateRef.current
    const mine = current.kind === 'stale-draft' ? current.draft.content : (text() ?? '')
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'book'
    downloadText(`${slug}-unsaved.md`, mine)
  }, [text, title])

  /** If nothing is pending here and another device saved, show its version. */
  const checkRemote = useCallback(async () => {
    if (stateRef.current.kind !== 'saved' || inFlight.current) return
    try {
      const book = await api.books.get(bookId)
      if (book.currentVersion <= base.current || stateRef.current.kind !== 'saved') return
      const latest = await api.books.content(bookId)
      if (stateRef.current.kind !== 'saved' || latest.version <= base.current) return
      replaceWith(latest)
      setNotice({ text: 'Updated with changes saved on another device.' })
    } catch {
      // Offline or signed out; the next check or save will deal with it.
    }
  }, [bookId, replaceWith])

  // Recover unsaved text from a previous session on this device.
  useEffect(() => {
    let cancelled = false
    void loadDraft(bookId).then((draft) => {
      if (cancelled || !draft || draft.content === initial.content) {
        if (draft && draft.content === initial.content) void clearDraft(bookId)
        return
      }
      if (draft.baseVersion === initial.version) {
        editor.current?.setText(draft.content)
        onReplaced()
        setNotice({ text: 'Restored changes you hadn’t saved yet on this device.' })
        setState({ kind: 'dirty' })
        timers.current.idle = setTimeout(() => void save({ autosave: true }), AUTOSAVE_IDLE_MS)
      } else {
        setState({ kind: 'stale-draft', draft, currentVersion: initial.version })
      }
    })
    return () => {
      cancelled = true
    }
    // Runs once per opened book.
  }, [bookId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Save when leaving: tab hidden, page closing, or navigating away inside the app.
  useEffect(() => {
    const flush = () => {
      const kind = stateRef.current.kind
      if (kind === 'dirty' || kind === 'offline' || kind === 'error') void save({ autosave: true })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
      else void checkRemote()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const kind = stateRef.current.kind
      if (kind !== 'saved') {
        flush()
        e.preventDefault()
      }
    }
    const onOnline = () => {
      if (stateRef.current.kind === 'offline' || stateRef.current.kind === 'error') {
        void save({ autosave: true })
      }
    }
    const onFocus = () => void checkRemote()
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void checkRemote()
    }, REMOTE_CHECK_MS)

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('pagehide', flush)
    window.addEventListener('online', onOnline)
    window.addEventListener('focus', onFocus)
    const t = timers.current
    return () => {
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('focus', onFocus)
      // The editor saves its final text via flushOnUnmount; the editor is already gone here.
      clearTimeout(t.draft)
      clearTimeout(t.idle)
      clearTimeout(t.max)
      clearTimeout(t.retry)
    }
  }, [checkRemote, save])

  /**
   * Restores an older version's text as a new version. Unsaved edits are saved first, so they
   * stay in the history too; nothing is discarded.
   */
  const revertTo = useCallback(
    async (version: number) => {
      const kind = stateRef.current.kind
      if (kind === 'conflict' || kind === 'stale-draft') {
        throw new Error('Resolve the unsaved changes first')
      }
      if (kind !== 'saved') {
        await save({ autosave: false })
        // save() updates the state; re-read it rather than trusting the narrowing from above.
        if (currentKind() !== 'saved') {
          throw new Error('Your latest changes couldn’t be saved, so nothing was restored')
        }
      }
      clearTimers()
      const [result, old] = await Promise.all([
        api.books.revert(bookId, version, base.current),
        api.books.versionContent(bookId, version),
      ])
      replaceWith({ version: result.version, content: old.content, wordCount: result.wordCount })
      await clearDraft(bookId)
      setState({ kind: 'saved' })
      setNotice({ text: `Restored the text from version ${version}.` })
    },
    [bookId, clearTimers, replaceWith, save, setState],
  )

  /** Called by the editor as it unmounts, with its final text. */
  const flushOnUnmount = useCallback(
    (content: string) => {
      if (content === savedText.current) return
      void saveDraft(bookId, {
        baseVersion: base.current,
        content,
        updatedAt: new Date().toISOString(),
      })
      void save({ autosave: true, content })
    },
    [bookId, save],
  )

  return {
    state,
    notice,
    edited,
    flushOnUnmount,
    revertTo,
    /** The version this editor's text is based on. */
    baseVersion: () => base.current,
    currentText: () => text() ?? '',
    saveNow: () => save({ autosave: false }),
    loadLatest,
    keepMine,
    downloadMine,
    discardDraft: async () => {
      await clearDraft(bookId)
      setState({ kind: 'saved' })
    },
  }
}
