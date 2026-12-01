/* oxlint-disable react/only-export-components -- mirrors the real module's exports */
/**
 * Stand-in for @excalidraw/excalidraw in Jest: renders the scene's element count and a
 * button that "draws" a rectangle by calling onChange, like the real canvas would.
 */
import { useState } from 'react'

type Element = { id: string; type: string; version: number }

export function getSceneVersion(elements: readonly Element[]) {
  return elements.reduce((sum, e) => sum + e.version, 0)
}

export function serializeAsJSON(elements: readonly Element[], _appState: unknown, files: object) {
  return JSON.stringify({ type: 'excalidraw', version: 2, elements, appState: {}, files })
}

export function Excalidraw(props: {
  initialData: { elements: Element[] }
  onChange: (elements: Element[], appState: object, files: object) => void
  excalidrawAPI?: (api: object) => void
}) {
  const [elements, setElements] = useState<Element[]>(props.initialData.elements)
  props.excalidrawAPI?.({
    updateScene: ({ elements: next }: { elements: Element[] }) => setElements(next),
    addFiles: () => {},
  })
  return (
    <div data-testid="excalidraw">
      <p>{elements.length} shapes</p>
      <button
        type="button"
        onClick={() => {
          const next = [...elements, { id: `r${elements.length}`, type: 'rectangle', version: 1 }]
          setElements(next)
          props.onChange(next, {}, {})
        }}
      >
        Draw rectangle
      </button>
      <button type="button" onClick={() => props.onChange(elements, { scrollX: 10 }, {})}>
        Pan
      </button>
    </div>
  )
}
