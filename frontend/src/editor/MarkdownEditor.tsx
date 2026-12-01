import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import {
  Annotation,
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { recheck } from './languageCheck'
import { mentionsChanged } from './mentions'

/** Marks changes made by code (loading another version), which are not the user's edits. */
const replaced = Annotation.define<boolean>()

export interface MarkdownEditorHandle {
  getText(): string
  /** Replaces the whole document (e.g. after loading a newer version). Not undoable, and not reported as an edit. */
  setText(text: string): void
  /** Moves the cursor to `pos` and scrolls it to the top of the editor. */
  jumpTo(pos: number): void
  focus(): void
  /** Re-runs spelling and grammar checks (after a language change, say). */
  recheck(): void
  /** Re-finds character mentions (after the cast changes). */
  refreshMentions(): void
}

interface MarkdownEditorProps {
  initialText: string
  /** Called on every edit; read the text lazily via the handle to keep typing cheap. */
  onEdit?: () => void
  /** The 1-based line at the top of the viewport, reported as the reader scrolls. */
  onTopLineChange?: (line: number) => void
  /** Ctrl/Cmd+S. */
  onSave?: () => void
  /** The final text, just before the editor is destroyed (e.g. navigating away). */
  onUnmount?: (text: string) => void
  /** Extra CodeMirror extensions, fixed at mount (e.g. spelling and grammar checking). */
  extensions?: Extension
  /** Use the browser's own spellchecker (off when Paul's checker is on, to avoid double underlines). */
  browserSpellcheck?: boolean
  ariaLabel?: string
}

/**
 * Markdown is the source of truth; styling makes it read like a page: chapter headings are
 * large, emphasis is italic, and markdown punctuation is muted.
 */
const writerHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.6em', fontWeight: '600', fontFamily: 'var(--font-serif)' },
  {
    tag: tags.heading2,
    fontSize: '1.25em',
    fontStyle: 'italic',
    fontFamily: 'var(--font-serif)',
  },
  { tag: [tags.heading3, tags.heading4], fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.quote, fontStyle: 'italic', color: 'var(--color-muted)' },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--color-muted)' },
  { tag: tags.link, color: 'var(--color-accent)', textDecoration: 'underline' },
  { tag: tags.monospace, fontFamily: 'ui-monospace, monospace', fontSize: '0.9em' },
])

const writerTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '1.125rem',
    backgroundColor: 'transparent',
    color: 'var(--color-ink)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-serif)',
    lineHeight: '1.7',
    overflow: 'auto',
    overscrollBehavior: 'contain',
  },
  '.cm-content': {
    maxWidth: '42rem',
    margin: '0 auto',
    padding: '2rem 1.25rem 40vh',
    caretColor: 'var(--color-accent)',
  },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--color-accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)',
  },
  '.cm-placeholder': { color: 'var(--color-muted)', fontStyle: 'italic' },
  '.cm-panels': { backgroundColor: 'var(--color-paper)', color: 'var(--color-ink)' },
})

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(
    {
      initialText,
      onEdit,
      onTopLineChange,
      onSave,
      onUnmount,
      ariaLabel,
      extensions,
      browserSpellcheck = true,
    },
    ref,
  ) {
    const host = useRef<HTMLDivElement>(null)
    const view = useRef<EditorView>(null)
    // Keep the latest callbacks without recreating the editor.
    const callbacks = useRef({ onEdit, onTopLineChange, onSave, onUnmount })
    callbacks.current = { onEdit, onTopLineChange, onSave, onUnmount }
    // The editor owns its document after mount; these only seed it.
    const initial = useRef({
      text: initialText,
      label: ariaLabel ?? 'Manuscript',
      extensions: extensions ?? [],
      spellcheck: browserSpellcheck,
    })
    const spellcheckCompartment = useRef(new Compartment())

    useEffect(() => {
      if (!host.current) return
      let lastTopLine = 0
      const reportTopLine = (v: EditorView) => {
        const block = v.lineBlockAtHeight(v.scrollDOM.scrollTop)
        const line = v.state.doc.lineAt(Math.min(block.from, v.state.doc.length)).number
        if (line !== lastTopLine) {
          lastTopLine = line
          callbacks.current.onTopLineChange?.(line)
        }
      }
      const editor = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: initial.current.text,
          extensions: [
            history(),
            search({ top: true }),
            highlightSelectionMatches(),
            keymap.of([
              {
                key: 'Mod-s',
                preventDefault: true,
                run: () => {
                  callbacks.current.onSave?.()
                  return true
                },
              },
              ...searchKeymap,
              ...historyKeymap,
              ...defaultKeymap,
              indentWithTab,
            ]),
            markdown(),
            syntaxHighlighting(writerHighlight),
            EditorView.lineWrapping,
            spellcheckCompartment.current.of(
              EditorView.contentAttributes.of({ spellcheck: String(initial.current.spellcheck) }),
            ),
            initial.current.extensions,
            EditorView.contentAttributes.of({
              autocorrect: 'on',
              autocapitalize: 'sentences',
              'aria-label': initial.current.label,
              'aria-multiline': 'true',
            }),
            placeholder('Start writing… Use “# Chapter 1 – …” for chapters.'),
            writerTheme,
            EditorView.updateListener.of((update) => {
              const byUser = !update.transactions.some((tr) => tr.annotation(replaced))
              if (update.docChanged && byUser) callbacks.current.onEdit?.()
              if (update.docChanged || update.selectionSet || update.viewportChanged)
                reportTopLine(update.view)
            }),
            EditorView.domEventHandlers({
              scroll: (_event, v) => {
                reportTopLine(v)
                return false
              },
            }),
          ],
        }),
      })
      view.current = editor
      return () => {
        callbacks.current.onUnmount?.(editor.state.doc.toString())
        editor.destroy()
        view.current = null
      }
    }, [])

    useEffect(() => {
      view.current?.dispatch({
        effects: spellcheckCompartment.current.reconfigure(
          EditorView.contentAttributes.of({ spellcheck: String(browserSpellcheck) }),
        ),
      })
    }, [browserSpellcheck])

    useImperativeHandle(ref, () => ({
      getText: () => view.current?.state.doc.toString() ?? '',
      setText: (text: string) => {
        const v = view.current
        if (!v) return
        v.dispatch({
          changes: { from: 0, to: v.state.doc.length, insert: text },
          annotations: [Transaction.addToHistory.of(false), replaced.of(true)],
        })
      },
      jumpTo: (pos: number) => {
        const v = view.current
        if (!v) return
        const at = Math.min(pos, v.state.doc.length)
        v.dispatch({
          selection: { anchor: at },
          effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 24 }),
        })
        v.focus()
      },
      focus: () => view.current?.focus(),
      recheck: () => view.current?.dispatch({ effects: recheck.of(null) }),
      refreshMentions: () => view.current?.dispatch({ effects: mentionsChanged.of(null) }),
    }))

    return <div ref={host} className="h-full min-h-0" data-testid="markdown-editor" />
  },
)
