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

test('a silent exercise says which keys type a code', () => {
  const s = session({ typed: '-.' })
  const lines = paneLines({ ...s, prefs: { ...s.prefs, mode: 'silent' } }, '2026-12-01', true).map(l => l.text)
  expect(lines).toContain('Character K — type its code (. dot, - dash, Enter): ─·_')
})
