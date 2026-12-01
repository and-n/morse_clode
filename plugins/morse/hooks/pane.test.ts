import { expect, test } from 'claude-code/testing'
import { newProgress } from '../src/course'
import { DEFAULT_PREFS, initialState } from '../src/trainer'
import { INTRO, paneLines } from './pane'

const session = (trainer: Partial<ReturnType<typeof initialState>>) => {
  const prefs = { ...DEFAULT_PREFS, introSeen: true }
  const progress = { ...newProgress(), introduced: 2 }
  return {
    trainer: { ...initialState(prefs, progress), screen: 'exercise' as const, target: 'K', ...trainer },
    prefs, progress, autoOpenThisSession: true, paneOpen: true, pending: { prefs: null, progress: null },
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
  expect(text('KMMKM', true)).toContain("✓ KMMKM hinted — doesn't count toward your progress")
})

test('the introduction tells about the ladder', () => {
  expect(INTRO.join('\n')).toMatch(/pairs/)
})

test('the footer shows the step by ear on the ladder', () => {
  const s = session({})
  const footer = (groupLength: number, prefs: Partial<typeof s.prefs> = {}) => paneLines(
    { ...s, prefs: { ...s.prefs, ...prefs }, progress: { ...s.progress, groupLength } }, '2026-12-01', true,
  ).map(l => l.text).join('\n')
  expect(footer(1)).toMatch(/step 1\/5: singles · — · 20 to the next step/)
  expect(footer(2)).toMatch(/step 2\/5: pairs/)
  expect(footer(5)).toMatch(/step 5\/5: groups of 5 · — · 20 to the next character/)
  expect(footer(2, { mode: 'silent' })).not.toMatch(/step/)
  expect(footer(2, { ladder: false })).not.toMatch(/step/)
})

test('the footer reads the window of the track in use', () => {
  const s = session({})
  const progress = { ...s.progress, window: ['correct'] as ('correct' | 'wrong')[], plainWindow: ['wrong'] as ('correct' | 'wrong')[] }
  const footer = (mode: 'ear' | 'silent') => paneLines({ ...s, prefs: { ...s.prefs, mode }, progress }, '2026-12-01', true).map(l => l.text).join('\n')
  expect(footer('ear')).toMatch(/· 100 % ·/)
  expect(footer('silent')).toMatch(/· 0 % ·/)
})

test('while Claude waits for you, the pane keeps saying so after Enter', () => {
  const texts = (claude: 'waiting' | 'done') =>
    paneLines(session({ claude, pausedByClaude: false }), '2026-12-01', true).map(l => l.text)
  expect(texts('waiting')).toContain('Claude is waiting for you — answer in the chat')
  expect(texts('done').join('\n')).not.toMatch(/Claude is/)
})
