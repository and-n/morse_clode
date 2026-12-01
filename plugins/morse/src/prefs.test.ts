import { expect, test } from 'claude-code/testing'
import { loadPrefs, loadProgress, prefsToStore } from './prefs'
import { DEFAULT_PREFS } from './trainer'

test('corrupt or foreign stored values fall back or clamp', () => {
  expect(loadPrefs(undefined)).toEqual(DEFAULT_PREFS)
  expect(loadPrefs('nonsense')).toEqual(DEFAULT_PREFS)
  expect(loadPrefs({ v: 2, wpm: 20 })).toEqual(DEFAULT_PREFS)
  expect(loadPrefs({ v: 1, mode: 'silent', wpm: 999, autoOpen: false, introSeen: true }).wpm).toBe(30)
  expect(loadPrefs({ v: 1, wpm: Number.NaN }).wpm).toBe(15)
  const p = loadProgress({ v: 1, unlocked: 0, introduced: 9, window: ['correct', 'maybe'], stats: {}, practiceDays: ['x', '2026-12-01'] })
  expect(p.unlocked).toBe(2); expect(p.introduced).toBe(2); expect(p.window).toEqual(['correct']); expect(p.practiceDays).toEqual(['2026-12-01'])
  expect(loadProgress({ v: 1, unlocked: 99 }).unlocked).toBe(36)
  expect(loadProgress({ v: 1, stats: { K: { ear: { correct: 3, wrong: -1, hinted: 'x' } }, '%': {} } }).stats)
    .toEqual({ K: { ear: { correct: 3, wrong: 0, hinted: 0 }, silent: { correct: 0, wrong: 0, hinted: 0 } } })
})

test('the ladder is on unless turned off; the old opt-in "groups" pref is ignored', () => {
  expect(loadPrefs({ v: 1, mode: 'ear' }).ladder).toBe(true)
  expect(loadPrefs({ v: 1, groups: false }).ladder).toBe(true)
  expect(loadPrefs({ v: 1, ladder: false }).ladder).toBe(false)
  expect(loadPrefs({ v: 1, ladder: 'no' }).ladder).toBe(true)
})
test('the group length is stored with the progress: 1 when absent, clamped to 1–5', () => {
  expect(loadProgress({ v: 1 }).groupLength).toBe(1)
  expect(loadProgress({ v: 1, groupLength: 3 }).groupLength).toBe(3)
  expect(loadProgress({ v: 1, groupLength: 9 }).groupLength).toBe(5)
  expect(loadProgress({ v: 1, groupLength: 0 }).groupLength).toBe(1)
})
test('the silent track has its own window in the store', () => {
  expect(loadProgress({ v: 1 }).plainWindow).toEqual([])
  expect(loadProgress({ v: 1, plainWindow: ['wrong', 'maybe', 'correct'] }).plainWindow).toEqual(['wrong', 'correct'])
})
test('progress from before the two windows: both tracks go on from the old window', () => {
  const p = loadProgress({ v: 1, window: ['correct', 'wrong'] })
  expect(p.window).toEqual(['correct', 'wrong']); expect(p.plainWindow).toEqual(['correct', 'wrong'])
})
test('the stored mode changes only with a switch made here', () => {
  const ear = { ...DEFAULT_PREFS, mode: 'ear' as const }, silent = { ...DEFAULT_PREFS, mode: 'silent' as const }
  expect(prefsToStore(ear, { ...ear, wpm: 18 }, 'silent')).toEqual({ ...silent, wpm: 18 })   // a speed change keeps it
  expect(prefsToStore(ear, silent, 'ear').mode).toBe('silent')                                // a switch here stores it
  expect(prefsToStore(ear, { ...ear, wpm: 18 }, undefined).mode).toBe('ear')                  // nothing stored: our own
})
