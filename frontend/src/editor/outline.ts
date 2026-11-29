export interface OutlineEntry {
  /** 1 for `#` (chapters), 2 for `##` (sections such as "Three Years Later"). */
  level: 1 | 2
  /** Heading text without the hashes, e.g. "Chapter 3 – 24th December". */
  text: string
  /** "Chapter 3" when the heading follows the `Chapter N – subtitle` convention, else the text. */
  title: string
  /** The part after the dash, e.g. "24th December"; empty if there isn't one. */
  subtitle: string
  /** Character offset of the start of the heading line. */
  from: number
  /** 1-based line number of the heading. */
  line: number
}

const CHAPTER = /^(Chapter\s+\S+)\s*[–—-]\s*(.+)$/

/**
 * Finds `#` and `##` headings, skipping fenced code blocks. Walks the text once without
 * splitting it into an array, so it stays fast for novel-length manuscripts.
 */
export function parseOutline(text: string): OutlineEntry[] {
  const entries: OutlineEntry[] = []
  let inFence = false
  let lineNo = 1
  let start = 0
  while (start <= text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    const line =
      text.charCodeAt(end - 1) === 13 ? text.slice(start, end - 1) : text.slice(start, end)

    if (line.startsWith('```') || line.startsWith('~~~')) {
      inFence = !inFence
    } else if (!inFence && line.charCodeAt(0) === 35 /* # */) {
      const match = /^(#{1,2})[ \t]+(.+?)[ \t#]*$/.exec(line)
      if (match) {
        const heading = match[2].trim()
        const chapter = match[1].length === 1 ? CHAPTER.exec(heading) : null
        entries.push({
          level: match[1].length as 1 | 2,
          text: heading,
          title: chapter ? chapter[1] : heading,
          subtitle: chapter ? chapter[2].trim() : '',
          from: start,
          line: lineNo,
        })
      }
    }
    if (end === text.length) break
    start = end + 1
    lineNo++
  }
  return entries
}

/** The entry the reader is in: the last heading at or above `line`. */
export function activeEntry(entries: OutlineEntry[], line: number): OutlineEntry | undefined {
  let lo = 0
  let hi = entries.length - 1
  let found: OutlineEntry | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (entries[mid].line <= line) {
      found = entries[mid]
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}
