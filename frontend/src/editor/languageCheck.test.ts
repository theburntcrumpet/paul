import { forEachDiagnostic, type Diagnostic } from '@codemirror/lint'
import { EditorState, Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act } from '@testing-library/react'
import type { CheckIssue } from '../api/client'
import {
  CHECK_DELAY_MS,
  languageCheck,
  paragraphsIn,
  recheck,
  type CheckerStatus,
  type CheckSettings,
} from './languageCheck'

describe('paragraphsIn', () => {
  const doc = Text.of([
    '# Chapter 1 – Snow', // 1
    '', // 2
    'First paragraph,', // 3
    'still first.', // 4
    '', // 5
    '* * *', // 6
    '', // 7
    '```', // 8
    'code is skipped', // 9
    '```', // 10
    'Last one.', // 11
  ])

  it('splits on blank lines, keeps headings separate and skips code', () => {
    const paragraphs = paragraphsIn(doc, 0, doc.length)
    expect(paragraphs.map((p) => p.text)).toEqual([
      '# Chapter 1 – Snow',
      'First paragraph,\nstill first.',
      '* * *',
      'Last one.',
    ])
    for (const p of paragraphs) expect(doc.sliceString(p.from, p.to)).toBe(p.text)
  })

  it('starts at the beginning of the paragraph containing the range start', () => {
    const middle = doc.line(4).from + 2
    expect(paragraphsIn(doc, middle, middle)[0].text).toBe('First paragraph,\nstill first.')
  })
})

const issue = (offset: number, length: number, extra: Partial<CheckIssue> = {}): CheckIssue => ({
  offset,
  length,
  message: 'Possible spelling mistake',
  shortMessage: null,
  replacements: ['cold', 'could'],
  ruleId: 'SPELL',
  category: 'Typo',
  issueType: 'misspelling',
  ...extra,
})

function diagnostics(view: EditorView): (Diagnostic & { text: string })[] {
  const found: (Diagnostic & { text: string })[] = []
  forEachDiagnostic(view.state, (d, from, to) =>
    found.push({ ...d, from, to, text: view.state.sliceDoc(from, to) }),
  )
  return found
}

function setup(doc: string, respond: (text: string, language: string) => CheckIssue[]) {
  const settings = { current: { language: 'en-GB', enabled: true } as CheckSettings }
  const check = jest.fn(async (text: string, language: string) => respond(text, language))
  const addWord = jest.fn(async () => {})
  const statuses: CheckerStatus[] = []
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: languageCheck({ settings, check, addWord, onStatus: (s) => statuses.push(s) }),
    }),
  })
  return { view, check, addWord, settings, statuses }
}

const settle = () => act(() => jest.advanceTimersByTimeAsync(CHECK_DELAY_MS + 50))

beforeEach(() => jest.useFakeTimers({ advanceTimers: true }))
afterEach(() => {
  jest.useRealTimers()
  document.body.innerHTML = ''
})

describe('languageCheck', () => {
  it('checks each paragraph and underlines issues at the right place', async () => {
    const { view, check, statuses } = setup('# Snow\n\nIt was colld.', (text) =>
      text.includes('colld') ? [issue(7, 5)] : [],
    )
    await settle()

    expect(check).toHaveBeenCalledTimes(2)
    expect(check.mock.calls.map((c) => c[0])).toEqual(['# Snow', 'It was colld.'])
    expect(diagnostics(view)).toMatchObject([
      { text: 'colld', severity: 'error', message: 'Possible spelling mistake', source: 'Typo' },
    ])
    expect(statuses).toContain('checking')
    expect(statuses.at(-1)).toBe('idle')
    view.destroy()
  })

  it('maps grammar to warnings and style to hints', async () => {
    const { view } = setup('He dont care. Very very nice.', () => [
      issue(3, 4, { issueType: 'grammar' }),
      issue(14, 9, { issueType: 'style' }),
    ])
    await settle()

    expect(diagnostics(view).map((d) => [d.text, d.severity])).toEqual([
      ['dont', 'warning'],
      ['Very very', 'info'],
    ])
    view.destroy()
  })

  it('only re-checks paragraphs that changed', async () => {
    const { view, check } = setup('One para.\n\nTwo para.', () => [])
    await settle()
    expect(check).toHaveBeenCalledTimes(2)

    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: ' More.' } })
    })
    await settle()

    expect(check).toHaveBeenCalledTimes(3)
    expect(check.mock.calls[2][0]).toBe('Two para. More.')
    view.destroy()
  })

  it('applies a suggested replacement', async () => {
    const { view } = setup('It was colld.', () => [issue(7, 5)])
    await settle()

    const [d] = diagnostics(view)
    act(() => d.actions![0].apply(view, d.from, d.to))

    expect(view.state.doc.toString()).toBe('It was cold.')
    view.destroy()
  })

  it('adds a word to the dictionary and stops flagging it', async () => {
    const { view, addWord } = setup('Crumpet said hi.', () => [issue(0, 7, { replacements: [] })])
    await settle()

    const [d] = diagnostics(view)
    const add = d.actions!.find((a) => a.name === 'Add to dictionary')!
    await act(async () => add.apply(view, d.from, d.to))
    await settle()

    expect(addWord).toHaveBeenCalledWith('Crumpet')
    expect(diagnostics(view)).toEqual([])
    view.destroy()
  })

  it('can ignore an issue for the rest of the session', async () => {
    const { view } = setup('He dont care.', () => [
      issue(3, 4, { issueType: 'grammar', ruleId: 'CONTRACTION' }),
    ])
    await settle()

    const [d] = diagnostics(view)
    expect(d.actions!.some((a) => a.name === 'Add to dictionary')).toBe(false)
    await act(async () => d.actions!.find((a) => a.name === 'Ignore')!.apply(view, d.from, d.to))
    await settle()

    expect(diagnostics(view)).toEqual([])
    view.destroy()
  })

  it('re-checks in the new language and clears everything when switched off', async () => {
    const { view, check, settings } = setup('Bonjour.', (_text, language) =>
      language === 'en-GB' ? [issue(0, 7)] : [],
    )
    await settle()
    expect(diagnostics(view)).toHaveLength(1)

    settings.current = { language: 'fr-FR', enabled: true }
    act(() => view.dispatch({ effects: recheck.of(null) }))
    await settle()
    expect(check.mock.calls.at(-1)?.[1]).toBe('fr-FR')
    expect(diagnostics(view)).toEqual([])

    settings.current = { language: 'en-GB', enabled: false }
    act(() => view.dispatch({ effects: recheck.of(null) }))
    await settle()
    expect(diagnostics(view)).toEqual([])
    view.destroy()
  })

  it('reports when the checker is unavailable and stops asking', async () => {
    const settings = { current: { language: 'en-GB', enabled: true } }
    const statuses: CheckerStatus[] = []
    const check = jest.fn(async () => {
      throw new Error('503')
    })
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: 'One.\n\nTwo.\n\nThree.',
        extensions: languageCheck({
          settings,
          check,
          addWord: async () => {},
          onStatus: (s) => statuses.push(s),
        }),
      }),
    })
    await settle()

    expect(statuses.at(-1)).toBe('unavailable')
    const calls = check.mock.calls.length
    act(() => view.dispatch({ changes: { from: 0, insert: 'x' } }))
    await settle()
    expect(check.mock.calls.length).toBe(calls)
    view.destroy()
  })
})
