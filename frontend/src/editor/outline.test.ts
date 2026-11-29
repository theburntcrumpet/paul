import { MANUSCRIPT } from '../test/fixtures'
import { activeEntry, parseOutline } from './outline'
import { wordCount } from './wordCount'

describe('parseOutline', () => {
  it('finds chapters and sections with their positions', () => {
    const outline = parseOutline(MANUSCRIPT)

    expect(
      outline.map(({ level, title, subtitle, line }) => ({ level, title, subtitle, line })),
    ).toEqual([
      { level: 1, title: 'Chapter 1', subtitle: '23rd December', line: 1 },
      { level: 1, title: 'Chapter 2', subtitle: '24th December', line: 9 },
      { level: 2, title: 'Three Years Later', subtitle: '', line: 13 },
    ])
    for (const entry of outline) {
      expect(MANUSCRIPT.slice(entry.from).startsWith('#')).toBe(true)
    }
  })

  it('keeps headings that do not follow the chapter convention as they are', () => {
    expect(parseOutline('# Prologue\n# Chapter One - Snow\n# Epilogue #')).toMatchObject([
      { title: 'Prologue', subtitle: '' },
      { title: 'Chapter One', subtitle: 'Snow' },
      { title: 'Epilogue', subtitle: '' },
    ])
  })

  it('ignores deeper headings, hashtags, code fences and CRLF line endings', () => {
    const text = [
      '### Not a chapter',
      '#hashtag',
      '```',
      '# inside code',
      '```',
      '# Chapter 1 – Real\r',
      '',
    ].join('\n')

    expect(parseOutline(text)).toMatchObject([{ title: 'Chapter 1', subtitle: 'Real', line: 6 }])
  })

  it('handles empty documents', () => {
    expect(parseOutline('')).toEqual([])
  })

  it('stays fast on a novel-length manuscript', () => {
    const chapter = `# Chapter N – Some date\n\n${'All work and no play makes Jack a dull boy. '.repeat(400)}\n\n`
    const novel = chapter.repeat(60) // ~ 150,000 words
    const started = performance.now()
    const outline = parseOutline(novel)
    expect(outline).toHaveLength(60)
    expect(performance.now() - started).toBeLessThan(200)
  })
})

describe('activeEntry', () => {
  const outline = parseOutline(MANUSCRIPT)

  it('is the last heading at or above the line', () => {
    expect(activeEntry(outline, 1)?.title).toBe('Chapter 1')
    expect(activeEntry(outline, 8)?.title).toBe('Chapter 1')
    expect(activeEntry(outline, 9)?.title).toBe('Chapter 2')
    expect(activeEntry(outline, 100)?.title).toBe('Three Years Later')
  })

  it('is nothing before the first heading', () => {
    expect(activeEntry(parseOutline('Intro\n\n# Chapter 1 – x'), 1)).toBeUndefined()
    expect(activeEntry([], 5)).toBeUndefined()
  })
})

describe('wordCount', () => {
  it.each([
    ['', 0],
    ['   ', 0],
    ['# Chapter 1 – 24th December\n\nIt was cold.', 7],
    ['Before.\n\n* * *\n\nAfter.', 2],
    ['She paused — then … nothing.', 4],
  ])('counts %j as %i words, like the server', (text, expected) => {
    expect(wordCount(text)).toBe(expected)
  })
})
