import type { Character, Relationship } from '../api/client'
import { relationsOf, toRelationship } from './relations'

const person = (id: number, name: string): Character => ({
  id,
  name,
  aliases: [],
  summary: '',
  description: '',
  colour: null,
  createdAt: '',
  updatedAt: '',
})

const mum = person(1, 'Mum')
const dad = person(2, 'Dad')
const son = person(3, 'Son')
const pal = person(4, 'Pal')
const rels: Relationship[] = [
  { id: 10, fromId: 1, toId: 3, type: 'PARENT', label: '' },
  { id: 11, fromId: 1, toId: 2, type: 'PARTNER', label: '' },
  { id: 12, fromId: 3, toId: 4, type: 'OTHER', label: 'mentor' },
  { id: 13, fromId: 2, toId: 4, type: 'RIVAL', label: '' },
]
const everyone = [mum, dad, son, pal]

describe('relationsOf', () => {
  it('words relationships from each character’s point of view', () => {
    expect(relationsOf(1, rels, everyone).map((r) => `${r.phrase} ${r.other.name}`)).toEqual([
      'Parent of Son',
      'Partner of Dad',
    ])
    expect(relationsOf(3, rels, everyone).map((r) => `${r.phrase} ${r.other.name}`)).toEqual([
      'Child of Mum',
      'Mentor – Pal',
    ])
    expect(relationsOf(4, rels, everyone).map((r) => `${r.phrase} ${r.other.name}`)).toEqual([
      'Rival of Dad',
      'Mentor – Son',
    ])
  })

  it('skips relationships to characters that no longer exist', () => {
    expect(relationsOf(1, rels, [mum])).toEqual([])
  })
})

describe('toRelationship', () => {
  it('stores "child of" as the other character being the parent', () => {
    expect(toRelationship('CHILD_OF', 3, 1)).toEqual({ fromId: 1, toId: 3, type: 'PARENT' })
    expect(toRelationship('PARENT_OF', 1, 3)).toEqual({ fromId: 1, toId: 3, type: 'PARENT' })
    expect(toRelationship('FRIEND', 1, 3)).toEqual({ fromId: 1, toId: 3, type: 'FRIEND' })
  })
})
