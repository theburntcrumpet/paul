import { RangeSetBuilder, StateEffect, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type PluginValue,
  type ViewUpdate,
} from '@codemirror/view'
import type { Character } from '../api/client'

export interface MentionTarget {
  id: number
  name: string
  colour: string | null
}

export interface MentionsOptions {
  /** Read whenever mentions are recomputed, so the cast can change without a new editor. */
  characters: { readonly current: Character[] }
  onOpen: (characterId: number) => void
}

/** Dispatch after the cast changes, to re-find mentions. */
export const mentionsChanged = StateEffect.define<null>()

/** Escapes text for use inside a RegExp. */
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A matcher for every character's name and aliases: case-sensitive (names are proper nouns,
 * so "Will" doesn't match "will"), whole words only, longest first so "Paul Hardcastle" wins
 * over "Paul". Possessives such as "Paul’s" still match "Paul".
 */
export function mentionMatcher(characters: Character[]): {
  regex: RegExp
  lookup: Map<string, MentionTarget>
} | null {
  const lookup = new Map<string, MentionTarget>()
  for (const c of characters) {
    const target = { id: c.id, name: c.name, colour: c.colour }
    for (const term of [c.name, ...c.aliases]) {
      if (term.trim() && !lookup.has(term)) lookup.set(term, target)
    }
  }
  if (lookup.size === 0) return null
  const terms = [...lookup.keys()].sort((a, b) => b.length - a.length).map(escape)
  return {
    regex: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${terms.join('|')})(?![\\p{L}\\p{N}_])`, 'gu'),
    lookup,
  }
}

/** Finds mentions in `text`, which starts at document position `offset`. */
export function findMentions(
  text: string,
  offset: number,
  matcher: NonNullable<ReturnType<typeof mentionMatcher>>,
): { from: number; to: number; target: MentionTarget }[] {
  const found: { from: number; to: number; target: MentionTarget }[] = []
  matcher.regex.lastIndex = 0
  for (const m of text.matchAll(matcher.regex)) {
    const target = matcher.lookup.get(m[0])
    if (target) found.push({ from: offset + m.index, to: offset + m.index + m[0].length, target })
  }
  return found
}

class MentionsPlugin implements PluginValue {
  decorations: DecorationSet
  private readonly options: MentionsOptions

  constructor(view: EditorView, options: MentionsOptions) {
    this.options = options
    this.decorations = this.build(view)
  }

  update(update: ViewUpdate) {
    const changed = update.transactions.some((tr) => tr.effects.some((e) => e.is(mentionsChanged)))
    if (changed || update.docChanged || update.viewportChanged) {
      this.decorations = this.build(update.view)
    }
  }

  private build(view: EditorView): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>()
    const matcher = mentionMatcher(this.options.characters.current)
    if (!matcher) return builder.finish()
    for (const { from, to } of view.visibleRanges) {
      for (const m of findMentions(view.state.sliceDoc(from, to), from, matcher)) {
        builder.add(
          m.from,
          m.to,
          Decoration.mark({
            class: 'cm-mention',
            attributes: {
              'data-character-id': String(m.target.id),
              title: `${m.target.name} – click for details`,
              style: m.target.colour ? `text-decoration-color: ${m.target.colour}` : '',
            },
          }),
        )
      }
    }
    return builder.finish()
  }
}

const mentionTheme = EditorView.baseTheme({
  '.cm-mention': {
    textDecorationLine: 'underline',
    textDecorationStyle: 'dotted',
    textDecorationThickness: '2px',
    textUnderlineOffset: '4px',
    textDecorationColor: 'var(--color-accent)',
    cursor: 'pointer',
  },
})

/** Underlines character names and aliases in the manuscript; clicking one opens the character. */
export function characterMentions(options: MentionsOptions): Extension {
  return [
    ViewPlugin.define((view) => new MentionsPlugin(view, options), {
      decorations: (plugin) => plugin.decorations,
    }),
    EditorView.domEventHandlers({
      click: (event) => {
        // Plain clicks only: leave modified clicks and drag-selections alone.
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return false
        const mention = (event.target as HTMLElement | null)?.closest?.('.cm-mention')
        const id = mention?.getAttribute('data-character-id')
        if (!id || !window.getSelection()?.isCollapsed) return false
        options.onOpen(Number(id))
        return false
      },
    }),
    mentionTheme,
  ]
}
