import { EditorView } from '@codemirror/view'
import { act, screen } from '@testing-library/react'

/**
 * The CodeMirror view rendered by MarkdownEditor. Pass the editor's accessible name (e.g.
 * "Note: Ideas") when more than one is mounted, such as a note beside the hidden manuscript.
 */
export function editorView(label?: string): EditorView {
  const dom = label
    ? (document.querySelector(`.cm-content[aria-label="${label}"]`)?.closest('.cm-editor') ?? null)
    : screen.getByTestId('markdown-editor').querySelector('.cm-editor')
  const view = dom && EditorView.findFromDOM(dom as HTMLElement)
  if (!view) throw new Error(`No editor on the page${label ? ` called "${label}"` : ''}`)
  return view
}

/** Types at the end of the document, as a user would. */
export function typeAtEnd(text: string, label?: string) {
  const view = editorView(label)
  act(() => {
    view.dispatch({
      changes: { from: view.state.doc.length, insert: text },
      selection: { anchor: view.state.doc.length + text.length },
      userEvent: 'input.type',
    })
  })
}

export function editorText(label?: string): string {
  return editorView(label).state.doc.toString()
}
