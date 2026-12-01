import { expect, test } from 'claude-code/testing'
import { answersToUnlock, newProgress, recordAnswer, streakDays, type Outcome, type Progress } from './course'

const DAY = '2026-12-01'
const run = (p: Progress, outcomes: Outcome[]) => {
  let last: string | undefined
  for (const o of outcomes) { const r = recordAnswer(p, 'K', 'ear', o, DAY); p = r.progress; last = r.unlocked ?? last }
  return { p, last }
}
const n = (o: Outcome, k: number): Outcome[] => Array(k).fill(o)

test('19 correct do not unlock; the 20th unlocks U', () => {
  expect(run(newProgress(), n('correct', 19)).p.unlocked).toBe(2)
  const r = run(newProgress(), n('correct', 20))
  expect(r.p.unlocked).toBe(3); expect(r.last).toBe('U'); expect(r.p.window).toEqual([])
})
test('18 of 20 unlock, 17 of 20 do not', () => {
  expect(run(newProgress(), [...n('wrong', 2), ...n('correct', 18)]).p.unlocked).toBe(3)
  const p = run(newProgress(), [...n('wrong', 3), ...n('correct', 17)]).p
  expect(p.unlocked).toBe(2); expect(answersToUnlock(p)).toBe(1)
})
test('hinted answers tally but never count toward unlocking', () => {
  const p = run(newProgress(), [...n('hinted', 20), ...n('correct', 19)]).p
  expect(p.unlocked).toBe(2); expect(p.stats.K.ear.hinted).toBe(20); expect(p.stats.K.ear.correct).toBe(19)
})
test('nothing unlocks past the 36th character', () => {
  expect(run({ ...newProgress(), unlocked: 36 }, n('correct', 20)).p.unlocked).toBe(36)
})
test('answers to unlock and streaks', () => {
  expect(answersToUnlock(newProgress())).toBe(20)
  expect(answersToUnlock(run(newProgress(), n('correct', 18)).p)).toBe(2)
  const days = (d: string[]) => ({ ...newProgress(), practiceDays: d })
  expect(streakDays(days(['2026-11-29', '2026-11-30', '2026-12-01']), DAY)).toBe(3)
  expect(streakDays(days(['2026-11-29', '2026-11-30']), DAY)).toBe(2)
  expect(streakDays(days(['2026-11-28']), DAY)).toBe(0)
  expect(run(newProgress(), ['correct']).p.practiceDays).toEqual([DAY])
})
