import { expect, test } from 'claude-code/testing'
import { newProgress } from '../src/course'
import { DEFAULT_PREFS, initialState } from '../src/trainer'
import { INTRO, paneLines } from './pane'

const session = (trainer: Partial<ReturnType<typeof initialState>>) => {
  const prefs = { ...DEFAULT_PREFS, introSeen: true }
  const progress = { ...newProgress(), introduced: 2 }
  return {
    trainer: { ...initialState(prefs, progress), screen: 'exercise' as const, target: 'K', ...trainer },
    prefs, progress, autoOpenThisSession: true, paneOpen: true,
  }
}

test('an answered exercise always says how to go on', () => {
  const lines = paneLines(session({ awaitingNext: true, feedback: { kind: 'correct' } }), '2026-12-01', true).map(l => l.text)
  expect(lines).toContain('Enter — next')
  expect(paneLines(session({}), '2026-12-01', true).map(l => l.text)).not.toContain('Enter — next')
})

test('an unfocused pane says, first, how to practise in it', () => {
  const texts = (focused: boolean) => paneLines(session({}), '2026-12-01', focused).map(l => l.text)
  expect(texts(false)[0]).toMatch(/Ctrl\+X Tab or click here/)
  expect(texts(true).join('\n')).not.toMatch(/Ctrl\+X Tab/)
})

test('the introduction says how to answer in both modes', () => {
  const intro = INTRO.join('\n')
  expect(intro).toMatch(/By ear: .*press its key/)
  expect(intro).toMatch(/Silent: .*type its code with \. and -, then Enter/)
})

test('a silent exercise says which keys type a code and echoes them as typed', () => {
  const silent = (trainer: Parameters<typeof session>[0]) => {
    const s = session(trainer)
    return paneLines({ ...s, prefs: { ...s.prefs, mode: 'silent' } }, '2026-12-01', true).map(l => l.text)
  }
  expect(silent({})).toContain('Character K — type its code (. dot, - dash, Enter)')
  expect(silent({})).toContain('Your code: _')
  expect(silent({ typed: '-.' })).toContain('Your code: -._   ─·')
  expect(silent({ typed: '-.-', awaitingNext: true, feedback: { kind: 'correct' } })).toContain('Your code: -.-   ─·─')
})

test('a group exercise shows the letters typed so far', () => {
  const lines = paneLines(session({ target: 'KMMKM', typed: 'KM' }), '2026-12-01', true).map(l => l.text)
  expect(lines).toContain('♪ Group of 5 — type what you hear: K M _ _ _')
})

test('a group answer: right; wrong with the missed codes; hinted', () => {
  const text = (typed: string, hinted = false) => paneLines(session({
    target: 'KMMKM', typed, awaitingNext: true, feedback: { kind: 'group', expected: 'KMMKM', typed, hinted },
  }), '2026-12-01', true).map(l => l.text)
  expect(text('KMMKM')).toContain('✓ KMMKM')
  const wrong = text('KMK')
  expect(wrong).toContain('✗ KMMKM — you typed KMK__')
  expect(wrong).toContain('Missed: 3 M ──  ·  5 M ──')            // KMK lines up with K M _ K _
  expect(wrong).toContain('Enter — next')
  expect(text('KMMKM', true)).toContain("✓ KMMKM hinted — doesn't count toward the next character")
})

test('the introduction keeps to single characters', () => {
  expect(INTRO.join('\n')).not.toMatch(/group/)
})

test('the footer says when groups are on', () => {
  const s = session({})
  const footer = (groups: boolean) => paneLines({ ...s, prefs: { ...s.prefs, groups } }, '2026-12-01', true).map(l => l.text).join('\n')
  expect(footer(true)).toMatch(/by ear \+ groups/)
  expect(footer(false)).not.toMatch(/groups/)
})
