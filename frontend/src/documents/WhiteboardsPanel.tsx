import { lazy, Suspense } from 'react'
import { DocumentsPanel } from './DocumentsPanel'

// Excalidraw is large; only load it when a whiteboard is opened.
const WhiteboardEditor = lazy(() => import('./WhiteboardEditor'))

/** The Whiteboards tab: freehand sketches, maps and plans for the book. */
export function WhiteboardsPanel({ bookId }: { bookId: number }) {
  return (
    <DocumentsPanel
      bookId={bookId}
      kind="whiteboards"
      renderEditor={(doc, onDeleted) => (
        <Suspense fallback={<p className="p-6 text-muted">Opening the whiteboard…</p>}>
          <WhiteboardEditor bookId={bookId} doc={doc} onDeleted={onDeleted} />
        </Suspense>
      )}
    />
  )
}
