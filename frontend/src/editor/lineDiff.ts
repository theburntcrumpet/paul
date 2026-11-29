import { diffLines } from 'diff'

export type DiffRow =
  | { kind: 'same' | 'added' | 'removed'; text: string; oldLine?: number; newLine?: number }
  | { kind: 'gap'; hidden: number }

export interface LineDiff {
  added: number
  removed: number
  rows: DiffRow[]
}

/**
 * Line-by-line comparison of two manuscripts, with unchanged stretches collapsed to `context`
 * lines either side of each change.
 */
export function lineDiff(before: string, after: string, context = 2): LineDiff {
  const full: Exclude<DiffRow, { kind: 'gap' }>[] = []
  let oldLine = 1
  let newLine = 1
  let added = 0
  let removed = 0
  // jsdiff treats a final line without "\n" as different from the same line with one.
  const terminated = (s: string) => (s === '' || s.endsWith('\n') ? s : `${s}\n`)
  for (const part of diffLines(terminated(before), terminated(after))) {
    const lines = part.value.replace(/\n$/, '').split('\n')
    for (const text of lines) {
      if (part.added) {
        full.push({ kind: 'added', text, newLine: newLine++ })
        added++
      } else if (part.removed) {
        full.push({ kind: 'removed', text, oldLine: oldLine++ })
        removed++
      } else {
        full.push({ kind: 'same', text, oldLine: oldLine++, newLine: newLine++ })
      }
    }
  }

  const keep = new Array<boolean>(full.length).fill(false)
  full.forEach((row, i) => {
    if (row.kind !== 'same') {
      for (let j = Math.max(0, i - context); j <= Math.min(full.length - 1, i + context); j++)
        keep[j] = true
    }
  })

  const rows: DiffRow[] = []
  let hidden = 0
  full.forEach((row, i) => {
    if (keep[i]) {
      if (hidden) rows.push({ kind: 'gap', hidden })
      hidden = 0
      rows.push(row)
    } else {
      hidden++
    }
  })
  if (hidden && rows.length) rows.push({ kind: 'gap', hidden })
  return { added, removed, rows }
}
