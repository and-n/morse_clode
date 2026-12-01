import { expect, test } from 'claude-code/testing'
import { loadPrefs, loadProgress } from './prefs'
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

test('groups: off when stored prefs predate them, kept when set', () => {
  expect(loadPrefs({ v: 1, mode: 'ear' }).groups).toBe(false)
  expect(loadPrefs({ v: 1, groups: true }).groups).toBe(true)
  expect(loadPrefs({ v: 1, groups: 'yes' }).groups).toBe(false)
})
