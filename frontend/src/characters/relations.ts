import type { Character, Relationship, RelationshipType } from '../api/client'

/** What the user picks when relating "this character" to someone else. */
export type RelationChoice =
  'PARENT_OF' | 'CHILD_OF' | 'PARTNER' | 'SIBLING' | 'FRIEND' | 'RIVAL' | 'OTHER'

export const RELATION_CHOICES: { value: RelationChoice; label: string }[] = [
  { value: 'PARENT_OF', label: 'Parent of' },
  { value: 'CHILD_OF', label: 'Child of' },
  { value: 'PARTNER', label: 'Partner of' },
  { value: 'SIBLING', label: 'Sibling of' },
  { value: 'FRIEND', label: 'Friend of' },
  { value: 'RIVAL', label: 'Rival of' },
  { value: 'OTHER', label: 'Something else…' },
]

/** Turns a choice made on `me`'s page into the stored relationship. */
export function toRelationship(
  choice: RelationChoice,
  me: number,
  other: number,
): { fromId: number; toId: number; type: RelationshipType } {
  switch (choice) {
    case 'PARENT_OF':
      return { fromId: me, toId: other, type: 'PARENT' }
    case 'CHILD_OF':
      return { fromId: other, toId: me, type: 'PARENT' }
    default:
      return { fromId: me, toId: other, type: choice }
  }
}

export interface DescribedRelation {
  relationship: Relationship
  other: Character
  /** e.g. "Parent of", "Child of", "Partner of", "Mentor –" */
  phrase: string
}

const PHRASES: Record<Exclude<RelationshipType, 'PARENT' | 'OTHER'>, string> = {
  PARTNER: 'Partner of',
  SIBLING: 'Sibling of',
  FRIEND: 'Friend of',
  RIVAL: 'Rival of',
}

/** A character's relationships, worded from their point of view, sorted for reading. */
export function relationsOf(
  me: number,
  relationships: Relationship[],
  characters: Character[],
): DescribedRelation[] {
  const byId = new Map(characters.map((c) => [c.id, c]))
  const described: DescribedRelation[] = []
  for (const r of relationships) {
    if (r.fromId !== me && r.toId !== me) continue
    const other = byId.get(r.fromId === me ? r.toId : r.fromId)
    if (!other) continue
    let phrase: string
    if (r.type === 'PARENT') phrase = r.fromId === me ? 'Parent of' : 'Child of'
    else if (r.type === 'OTHER') phrase = `${r.label.charAt(0).toUpperCase()}${r.label.slice(1)} –`
    else phrase = PHRASES[r.type]
    described.push({ relationship: r, other, phrase })
  }
  const order = ['Child of', 'Parent of', 'Partner of', 'Sibling of']
  const rank = (p: string) => (order.indexOf(p) === -1 ? order.length : order.indexOf(p))
  return described.sort(
    (a, b) => rank(a.phrase) - rank(b.phrase) || a.other.name.localeCompare(b.other.name),
  )
}
