import dagre from '@dagrejs/dagre'
import type { Character, Position, Relationship } from '../api/client'

export const NODE_WIDTH = 180
export const NODE_HEIGHT = 64
const GAP = 40

/**
 * Arranges characters as a family tree: parents above children (dagre, top to bottom), and
 * partners placed side by side. Other relationships don't affect the layout. Gives a tidy
 * starting point; the writer can drag things wherever they like afterwards.
 */
export function autoLayout(
  characters: Character[],
  relationships: Relationship[],
): Record<string, Position> {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'TB', nodesep: GAP, ranksep: 90, marginx: 20, marginy: 20 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const c of characters) {
    g.setNode(String(c.id), { width: NODE_WIDTH, height: NODE_HEIGHT })
  }
  const ids = new Set(characters.map((c) => c.id))
  for (const r of relationships) {
    if (r.type === 'PARENT' && ids.has(r.fromId) && ids.has(r.toId)) {
      g.setEdge(String(r.fromId), String(r.toId))
    }
  }
  dagre.layout(g)

  const positions: Record<string, Position> = {}
  for (const c of characters) {
    const node = g.node(String(c.id))
    // dagre gives centres; React Flow positions are top-left corners.
    positions[c.id] = {
      x: Math.round(node.x - NODE_WIDTH / 2),
      y: Math.round(node.y - NODE_HEIGHT / 2),
    }
  }

  // Put partners on the same row, next to each other, without landing on someone else.
  for (const r of relationships) {
    if (r.type !== 'PARTNER') continue
    const a = positions[r.fromId]
    const b = positions[r.toId]
    if (!a || !b || (a.y === b.y && Math.abs(a.x - b.x) <= NODE_WIDTH + GAP)) continue
    const [anchor, mover] =
      hasParents(r.fromId, relationships) || !hasParents(r.toId, relationships)
        ? [r.fromId, r.toId]
        : [r.toId, r.fromId]
    const target = { x: positions[anchor].x + NODE_WIDTH + GAP, y: positions[anchor].y }
    while (
      Object.entries(positions).some(([id, p]) => id !== String(mover) && overlaps(p, target))
    ) {
      target.x += NODE_WIDTH + GAP
    }
    positions[mover] = target
  }
  return positions
}

/** Positions for every character: saved ones where we have them, auto-layout for the rest. */
export function positionsFor(
  characters: Character[],
  relationships: Relationship[],
  saved: Record<string, Position>,
): Record<string, Position> {
  const missing = characters.filter((c) => !saved[c.id])
  if (missing.length === 0) return saved
  const auto = autoLayout(characters, relationships)
  const result: Record<string, Position> = {}
  // Newcomers go below everything already placed, so they never cover existing cards.
  const placedBottom = Math.max(
    0,
    ...characters.filter((c) => saved[c.id]).map((c) => saved[c.id].y + NODE_HEIGHT),
  )
  let nextX = 20
  for (const c of characters) {
    if (saved[c.id]) {
      result[c.id] = saved[c.id]
    } else if (missing.length === characters.length) {
      result[c.id] = auto[c.id]
    } else {
      result[c.id] = { x: nextX, y: placedBottom + 60 }
      nextX += NODE_WIDTH + GAP
    }
  }
  return result
}

function hasParents(id: number, relationships: Relationship[]) {
  return relationships.some((r) => r.type === 'PARENT' && r.toId === id)
}

function overlaps(a: Position, b: Position) {
  return Math.abs(a.x - b.x) < NODE_WIDTH + GAP / 2 && Math.abs(a.y - b.y) < NODE_HEIGHT
}
