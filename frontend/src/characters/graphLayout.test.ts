import type { Character, Relationship } from '../api/client'
import { autoLayout, NODE_HEIGHT, NODE_WIDTH, positionsFor } from './graphLayout'

const person = (id: number): Character => ({
  id,
  name: `P${id}`,
  aliases: [],
  summary: '',
  description: '',
  colour: null,
  createdAt: '',
  updatedAt: '',
})
const parent = (id: number, from: number, to: number): Relationship => ({
  id,
  fromId: from,
  toId: to,
  type: 'PARENT',
  label: '',
})
const partner = (id: number, a: number, b: number): Relationship => ({
  id,
  fromId: a,
  toId: b,
  type: 'PARTNER',
  label: '',
})

const overlapping = (positions: Record<string, { x: number; y: number }>) => {
  const list = Object.values(positions)
  return list.some((a, i) =>
    list.some(
      (b, j) => i !== j && Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT,
    ),
  )
}

describe('autoLayout', () => {
  // Grandma(1) -> Mum(2) -> Kid(3), Kid2(4); Mum partnered with Dad(5) who has no parents.
  const cast = [1, 2, 3, 4, 5].map(person)
  const rels = [parent(10, 1, 2), parent(11, 2, 3), parent(12, 2, 4), partner(13, 2, 5)]

  it('puts parents above their children', () => {
    const p = autoLayout(cast, rels)
    expect(p[1].y).toBeLessThan(p[2].y)
    expect(p[2].y).toBeLessThan(p[3].y)
    expect(p[3].y).toBe(p[4].y)
  })

  it('puts partners side by side on the same row', () => {
    const p = autoLayout(cast, rels)
    expect(p[5].y).toBe(p[2].y)
    expect(Math.abs(p[5].x - p[2].x)).toBeGreaterThanOrEqual(NODE_WIDTH)
  })

  it('never stacks cards on top of each other', () => {
    expect(overlapping(autoLayout(cast, rels))).toBe(false)
    const crowd = Array.from({ length: 12 }, (_, i) => person(i + 1))
    const crowdRels = [partner(1, 1, 2), partner(2, 3, 4), partner(3, 1, 4)]
    expect(overlapping(autoLayout(crowd, crowdRels))).toBe(false)
  })
})

describe('positionsFor', () => {
  const cast = [1, 2, 3].map(person)

  it('uses saved positions when every character has one', () => {
    const saved = { 1: { x: 5, y: 5 }, 2: { x: 300, y: 5 }, 3: { x: 600, y: 5 } }
    expect(positionsFor(cast, [], saved)).toBe(saved)
  })

  it('lays everything out when nothing is saved', () => {
    const p = positionsFor(cast, [parent(1, 1, 2)], {})
    expect(Object.keys(p)).toEqual(['1', '2', '3'])
    expect(p[1].y).toBeLessThan(p[2].y)
  })

  it('places newcomers below the arranged cards without moving them', () => {
    const saved = { 1: { x: 400, y: 100 }, 2: { x: 0, y: 300 } }
    const p = positionsFor(cast, [], saved)
    expect(p[1]).toEqual(saved[1])
    expect(p[2]).toEqual(saved[2])
    expect(p[3].y).toBeGreaterThanOrEqual(300 + NODE_HEIGHT)
  })
})
