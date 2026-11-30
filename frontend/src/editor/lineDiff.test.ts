import { lineDiff } from './lineDiff'

describe('lineDiff', () => {
  it('reports added and removed lines', () => {
    const diff = lineDiff('one\ntwo\nthree', 'one\n2\nthree\nfour')

    expect(diff.added).toBe(2)
    expect(diff.removed).toBe(1)
    expect(diff.rows).toEqual([
      { kind: 'same', text: 'one', oldLine: 1, newLine: 1 },
      { kind: 'removed', text: 'two', oldLine: 2 },
      { kind: 'added', text: '2', newLine: 2 },
      { kind: 'same', text: 'three', oldLine: 3, newLine: 3 },
      { kind: 'added', text: 'four', newLine: 4 },
    ])
  })

  it('collapses long unchanged stretches around changes', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n')
    const after = before.replace('line 10', 'line ten')

    const { rows } = lineDiff(before, after, 2)

    expect(rows[0]).toEqual({ kind: 'gap', hidden: 7 })
    expect(
      rows.filter((r) => r.kind === 'same').map((r) => (r.kind === 'same' ? r.text : '')),
    ).toEqual(['line 8', 'line 9', 'line 11', 'line 12'])
    expect(rows.at(-1)).toEqual({ kind: 'gap', hidden: 8 })
  })

  it('has no rows when nothing changed', () => {
    expect(lineDiff('same\ntext', 'same\ntext')).toEqual({ added: 0, removed: 0, rows: [] })
  })

  it('treats everything as added when starting from empty', () => {
    expect(lineDiff('', 'Hello\nWorld')).toMatchObject({ added: 2, removed: 0 })
  })
})
