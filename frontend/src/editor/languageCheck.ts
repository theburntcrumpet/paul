import { setDiagnostics, type Action, type Diagnostic } from '@codemirror/lint'
import { StateEffect, type Extension, type Text } from '@codemirror/state'
import { EditorView, ViewPlugin, type PluginValue, type ViewUpdate } from '@codemirror/view'
import type { CheckIssue } from '../api/client'

export interface Paragraph {
  from: number
  to: number
  text: string
}

export type CheckerStatus = 'idle' | 'checking' | 'unavailable'

export interface CheckSettings {
  /** Language code, e.g. en-GB. */
  language: string
  /** Whether checking is switched on. */
  enabled: boolean
}

export interface LanguageCheckOptions {
  /** Read on every run, so the language or on/off can change without rebuilding the editor. */
  settings: { readonly current: CheckSettings }
  check: (text: string, language: string, signal: AbortSignal) => Promise<CheckIssue[]>
  /** Adds a word to the writer's dictionary. */
  addWord: (word: string) => Promise<void>
  onStatus?: (status: CheckerStatus) => void
}

/** Wait this long after typing or scrolling stops before checking. */
export const CHECK_DELAY_MS = 600
/** Paragraphs this many characters either side of the viewport are checked too. */
const LOOKAROUND = 4_000
/** Split paragraphs longer than this (one request each). */
const MAX_CHUNK = 15_000
const CONCURRENCY = 2

/** Dispatch to re-check everything (e.g. after the language changes or checking is switched on). */
export const recheck = StateEffect.define<null>()

/**
 * Splits the lines in [from, to) into paragraphs: runs of non-blank lines. Headings and scene
 * breaks are their own paragraphs; fenced code blocks are skipped. Works on the editor's
 * document, so only the lines near the viewport are visited even in a 150,000-word book.
 */
export function paragraphsIn(doc: Text, from: number, to: number): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let line = doc.lineAt(Math.max(0, from))
  // Start at the beginning of the paragraph containing `from`.
  while (line.number > 1 && doc.line(line.number - 1).text.trim() !== '') {
    line = doc.line(line.number - 1)
  }
  const end = doc.lineAt(Math.min(doc.length, to)).number
  let current: Paragraph | null = null
  let inFence = false
  const flush = () => {
    if (current && current.text.trim()) paragraphs.push(current)
    current = null
  }
  for (let n = line.number; n <= doc.lines; n++) {
    const l = doc.line(n)
    const text = l.text
    if (/^\s*(```|~~~)/.test(text)) {
      flush()
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (text.trim() === '') {
      flush()
      if (n > end) break
      continue
    }
    if (/^\s*#{1,6}\s/.test(text)) {
      flush()
      paragraphs.push({ from: l.from, to: l.to, text })
      if (n >= end) break
      continue
    }
    if (current) {
      const c: Paragraph = current
      c.text += `\n${text}`
      c.to = l.to
    } else {
      current = { from: l.from, to: l.to, text }
    }
    if (current && current.text.length > MAX_CHUNK) flush()
  }
  flush()
  return paragraphs
}

const SEVERITY: Record<string, Diagnostic['severity']> = {
  misspelling: 'error',
  grammar: 'warning',
}

class LanguageCheckPlugin implements PluginValue {
  /** Results per language + paragraph text; positions are relative to the paragraph. */
  private cache = new Map<string, CheckIssue[]>()
  private pending = new Set<string>()
  private queue: { key: string; text: string; language: string }[] = []
  private running = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private aborts = new Set<AbortController>()
  private ignored = new Set<string>()
  private ownWords = new Set<string>()
  private unavailable = false
  private destroyed = false
  private readonly view: EditorView
  private readonly options: LanguageCheckOptions

  constructor(view: EditorView, options: LanguageCheckOptions) {
    this.view = view
    this.options = options
    this.schedule()
  }

  update(update: ViewUpdate) {
    const forced = update.transactions.some((tr) => tr.effects.some((e) => e.is(recheck)))
    if (forced) {
      this.unavailable = false
      this.queue = []
      this.aborts.forEach((a) => a.abort())
    }
    if (forced || update.docChanged || update.viewportChanged) this.schedule()
  }

  destroy() {
    this.destroyed = true
    clearTimeout(this.timer)
    this.aborts.forEach((a) => a.abort())
  }

  private schedule() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.run(), CHECK_DELAY_MS)
  }

  private visibleParagraphs(): Paragraph[] {
    const { from, to } = this.view.viewport
    const doc = this.view.state.doc
    return paragraphsIn(doc, Math.max(0, from - LOOKAROUND), Math.min(doc.length, to + LOOKAROUND))
  }

  private run() {
    if (this.destroyed) return
    if (!this.options.settings.current.enabled) {
      this.show([])
      return
    }
    const language = this.options.settings.current.language
    for (const p of this.visibleParagraphs()) {
      const key = `${language}\u0000${p.text}`
      if (!this.cache.has(key) && !this.pending.has(key) && !this.unavailable) {
        this.pending.add(key)
        this.queue.push({ key, text: p.text, language })
      }
    }
    this.pump()
    this.render()
  }

  private pump() {
    while (this.running < CONCURRENCY && this.queue.length > 0) {
      const job = this.queue.shift()!
      this.running++
      this.options.onStatus?.('checking')
      const abort = new AbortController()
      this.aborts.add(abort)
      this.options
        .check(job.text, job.language, abort.signal)
        .then((issues) => {
          this.cache.set(job.key, issues)
          if (this.cache.size > 5_000) this.cache.delete(this.cache.keys().next().value!)
        })
        .catch((e: unknown) => {
          if (!abort.signal.aborted) {
            this.unavailable = true
            this.queue = []
            void e
          }
        })
        .finally(() => {
          this.aborts.delete(abort)
          this.pending.delete(job.key)
          this.running--
          if (this.destroyed) return
          if (this.running === 0 && this.queue.length === 0) {
            this.options.onStatus?.(this.unavailable ? 'unavailable' : 'idle')
          }
          this.render()
          this.pump()
        })
    }
  }

  /** Shows cached issues for the paragraphs currently near the viewport. */
  private render() {
    if (this.destroyed || !this.options.settings.current.enabled) return
    const language = this.options.settings.current.language
    const diagnostics: Diagnostic[] = []
    for (const p of this.visibleParagraphs()) {
      const issues = this.cache.get(`${language}\u0000${p.text}`)
      if (!issues) continue
      for (const issue of issues) {
        const from = p.from + issue.offset
        const to = from + issue.length
        if (to > p.to || issue.length === 0) continue
        const word = p.text.slice(issue.offset, issue.offset + issue.length)
        if (this.ignored.has(`${issue.ruleId}\u0000${word}`)) continue
        if (issue.issueType === 'misspelling' && this.ownWords.has(word.toLowerCase())) continue
        diagnostics.push(this.diagnostic(issue, from, to, word))
      }
    }
    this.show(diagnostics)
  }

  private show(diagnostics: Diagnostic[]) {
    // Dispatching from inside an update is not allowed; defer to the next tick.
    queueMicrotask(() => {
      if (!this.destroyed) this.view.dispatch(setDiagnostics(this.view.state, diagnostics))
    })
  }

  private diagnostic(issue: CheckIssue, from: number, to: number, word: string): Diagnostic {
    const actions: Action[] = issue.replacements.slice(0, 3).map((replacement) => ({
      name: replacement,
      apply: (view: EditorView, start: number, end: number) => {
        view.dispatch({ changes: { from: start, to: end, insert: replacement } })
      },
    }))
    if (issue.issueType === 'misspelling') {
      actions.push({
        name: 'Add to dictionary',
        apply: () => {
          this.ownWords.add(word.toLowerCase())
          this.render()
          void this.options.addWord(word)
        },
      })
    }
    actions.push({
      name: 'Ignore',
      apply: () => {
        this.ignored.add(`${issue.ruleId}\u0000${word}`)
        this.render()
      },
    })
    return {
      from,
      to,
      severity: SEVERITY[issue.issueType ?? ''] ?? 'info',
      source: issue.category ?? undefined,
      message: issue.message,
      actions,
    }
  }
}

const checkTheme = EditorView.baseTheme({
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy #c0392b',
    textUnderlineOffset: '3px',
  },
  '.cm-lintRange-warning': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy #d68910',
    textUnderlineOffset: '3px',
  },
  '.cm-lintRange-info': {
    backgroundImage: 'none',
    textDecoration: 'underline dotted #2e86c1',
    textUnderlineOffset: '3px',
  },
  '.cm-tooltip-lint': {
    fontFamily: 'system-ui, sans-serif',
    fontSize: '0.9rem',
    maxWidth: '24rem',
  },
  '.cm-diagnosticAction': {
    borderRadius: '0.375rem',
    padding: '0.15rem 0.5rem',
    marginTop: '0.35rem',
  },
})

/** Spelling and grammar checking for the paragraphs the writer can see. */
export function languageCheck(options: LanguageCheckOptions): Extension {
  return [ViewPlugin.define((view) => new LanguageCheckPlugin(view, options)), checkTheme]
}
