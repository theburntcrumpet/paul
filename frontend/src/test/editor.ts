import { EditorView } from '@codemirror/view'
import { act, screen } from '@testing-library/react'

/** The CodeMirror view rendered by MarkdownEditor. */
export function editorView(): EditorView {
  const dom = screen.getByTestId('markdown-editor').querySelector('.cm-editor')
  const view = dom && EditorView.findFromDOM(dom as HTMLElement)
  if (!view) throw new Error('No editor on the page')
  return view
}

/** Types at the end of the document, as a user would. */
export function typeAtEnd(text: string) {
  const view = editorView()
  act(() => {
    view.dispatch({
      changes: { from: view.state.doc.length, insert: text },
      selection: { anchor: view.state.doc.length + text.length },
      userEvent: 'input.type',
    })
  })
}

export function editorText(): string {
  return editorView().state.doc.toString()
}
