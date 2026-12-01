import { expect, test } from 'claude-code/testing'
import { newProgress } from '../src/course'
import { DEFAULT_PREFS, initialState } from '../src/trainer'
import { paneLines } from './pane'

const session = (trainer: Partial<ReturnType<typeof initialState>>) => {
  const prefs = { ...DEFAULT_PREFS, introSeen: true }
  const progress = { ...newProgress(), introduced: 2 }
  return {
    trainer: { ...initialState(prefs, progress), screen: 'exercise' as const, target: 'K', ...trainer },
    prefs, progress, autoOpenThisSession: true, paneOpen: true,
  }
}

test('an answered exercise always says how to go on', () => {
  const lines = paneLines(session({ awaitingNext: true, feedback: { kind: 'correct' } }), '2026-12-01').map(l => l.text)
  expect(lines).toContain('Enter — next')
  expect(paneLines(session({}), '2026-12-01').map(l => l.text)).not.toContain('Enter — next')
})
