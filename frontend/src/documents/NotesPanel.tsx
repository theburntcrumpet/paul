import { useCallback, useRef } from 'react'
import type { BookDocument } from '../api/client'
import { MarkdownEditor, type MarkdownEditorHandle } from '../editor/MarkdownEditor'
import { ConflictBanner, DocumentHeader, DocumentsPanel, DocumentStatus } from './DocumentsPanel'
import { useDocumentSync } from './useDocumentSync'

/** The Notes tab: research, plot ideas, timelines… each its own markdown file. */
export function NotesPanel({ bookId }: { bookId: number }) {
  return (
    <DocumentsPanel
      bookId={bookId}
      kind="notes"
      renderEditor={(doc, onDeleted) => (
        <NoteEditor bookId={bookId} doc={doc} onDeleted={onDeleted} />
      )}
    />
  )
}

function NoteEditor({
  bookId,
  doc,
  onDeleted,
}: {
  bookId: number
  doc: BookDocument
  onDeleted: () => void
}) {
  const editor = useRef<MarkdownEditorHandle>(null)
  const read = useCallback(() => editor.current?.getText() ?? null, [])
  const replace = useCallback((content: string) => editor.current?.setText(content), [])
  const sync = useDocumentSync({ bookId, kind: 'notes', doc, read, replace })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DocumentHeader
        bookId={bookId}
        kind="notes"
        doc={doc}
        status={<DocumentStatus state={sync.state} what="Note" />}
        onRename={(title) => void sync.rename(title)}
        onDeleted={onDeleted}
      />
      {sync.state.kind === 'conflict' && (
        <ConflictBanner
          onKeepMine={() => void sync.keepMine()}
          onLoadTheirs={() => void sync.loadTheirs()}
        />
      )}
      <div className="min-h-0 flex-1">
        <MarkdownEditor
          ref={editor}
          initialText={doc.content}
          ariaLabel={`Note: ${doc.title}`}
          onEdit={sync.edited}
          onSave={() => void sync.saveNow()}
          onUnmount={sync.flush}
        />
      </div>
    </div>
  )
}
