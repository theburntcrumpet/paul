import { Excalidraw, getSceneVersion, serializeAsJSON } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { BookDocument } from '../api/client'
import { ConflictBanner, DocumentHeader, DocumentStatus } from './DocumentsPanel'
import { useDocumentSync } from './useDocumentSync'

// Fonts are served by Paul itself (copied at build time), never from a public CDN.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH =
  '/excalidraw-assets/'

type Scene = Parameters<typeof serializeAsJSON>
type Elements = Scene[0]
type AppState = Scene[1]
type Files = Scene[2]
interface ExcalidrawApi {
  updateScene: (scene: { elements: Elements; appState?: Partial<AppState> }) => void
  addFiles: (files: unknown[]) => void
}

function parse(content: string) {
  try {
    const scene = JSON.parse(content) as {
      elements?: Elements
      appState?: Partial<AppState>
      files?: Files
    }
    return {
      elements: scene.elements ?? [],
      appState: { ...(scene.appState ?? {}), collaborators: new Map() },
      files: scene.files ?? {},
    }
  } catch {
    return { elements: [] as unknown as Elements, appState: {}, files: {} as Files }
  }
}

function prefersDark() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

/** One whiteboard: an Excalidraw canvas that autosaves its scene. */
export default function WhiteboardEditor({
  bookId,
  doc,
  onDeleted,
}: {
  bookId: number
  doc: BookDocument
  onDeleted: () => void
}) {
  const initial = useMemo(() => parse(doc.content), [doc.content])
  const latest = useRef<string | null>(doc.content)
  const lastVersion = useRef(getSceneVersion(initial.elements))
  const filesCount = useRef(Object.keys(initial.files).length)
  const api = useRef<ExcalidrawApi | null>(null)
  const [dark] = useState(prefersDark)

  const read = useCallback(() => latest.current, [])
  const replace = useCallback((content: string) => {
    const scene = parse(content)
    latest.current = content
    lastVersion.current = getSceneVersion(scene.elements)
    api.current?.addFiles(Object.values(scene.files))
    api.current?.updateScene({ elements: scene.elements })
  }, [])
  const sync = useDocumentSync({ bookId, kind: 'whiteboards', doc, read, replace })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DocumentHeader
        bookId={bookId}
        kind="whiteboards"
        doc={doc}
        status={<DocumentStatus state={sync.state} what="Whiteboard" />}
        onRename={(title) => void sync.rename(title)}
        onDeleted={onDeleted}
      />
      {sync.state.kind === 'conflict' && (
        <ConflictBanner
          onKeepMine={() => void sync.keepMine()}
          onLoadTheirs={() => void sync.loadTheirs()}
        />
      )}
      <div
        className="relative min-h-[24rem] flex-1"
        aria-label={`Whiteboard: ${doc.title}`}
        role="region"
      >
        <Excalidraw
          initialData={initial}
          theme={dark ? 'dark' : 'light'}
          excalidrawAPI={(instance: unknown) => {
            api.current = instance as ExcalidrawApi
          }}
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              export: { saveFileToDisk: true },
            },
          }}
          onChange={(elements: Elements, appState: AppState, files: Files) => {
            // onChange also fires for selection, scrolling and zoom; only save real drawing changes.
            const version = getSceneVersion(elements)
            const fileCount = Object.keys(files).length
            if (version === lastVersion.current && fileCount === filesCount.current) return
            lastVersion.current = version
            filesCount.current = fileCount
            latest.current = serializeAsJSON(elements, appState, files, 'local')
            sync.edited()
          }}
        />
      </div>
    </div>
  )
}
