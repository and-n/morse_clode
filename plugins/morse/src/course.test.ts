import { expect, test } from 'claude-code/testing'
import { answersToUnlock, newProgress, nextGoal, recordAnswer, streakDays, windowAccuracy, type Outcome, type Progress } from './course'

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
  expect(r.p.unlocked).toBe(3); expect(r.last).toBe('U'); expect(r.p.plainWindow).toEqual([])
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

// The group ladder.
const nearly = (patch: Partial<Progress> = {}): Progress => ({ ...newProgress(), window: n('correct', 19) as ('correct' | 'wrong')[], ...patch })
test('on the ladder, 18 of 20 raise the group length; after fives, a new character and singles again', () => {
  let r = recordAnswer(nearly(), 'K', 'ear', 'correct', DAY, true)
  expect(r.progress.groupLength).toBe(2); expect(r.progress.unlocked).toBe(2)
  expect(r.progress.window).toEqual([]); expect(r.unlocked).toBe(undefined)
  r = recordAnswer(nearly({ groupLength: 5 }), 'K', 'ear', 'correct', DAY, true)
  expect(r.progress.unlocked).toBe(3); expect(r.progress.groupLength).toBe(1); expect(r.unlocked).toBe('U')
})
test('off the ladder (silent, or groups off), 18 of 20 open a new character and reset the length', () => {
  const r = recordAnswer({ ...newProgress(), groupLength: 3, plainWindow: n('correct', 19) as ('correct' | 'wrong')[] }, 'K', 'silent', 'correct', DAY, false)
  expect(r.progress.unlocked).toBe(3); expect(r.progress.groupLength).toBe(1); expect(r.unlocked).toBe('U')
})
test('with every character unlocked, the ladder still climbs to fives and stays there', () => {
  expect(recordAnswer(nearly({ unlocked: 36, groupLength: 2 }), 'K', 'ear', 'correct', DAY, true).progress.groupLength).toBe(3)
  const top = recordAnswer(nearly({ unlocked: 36, groupLength: 5 }), 'K', 'ear', 'correct', DAY, true).progress
  expect(top.groupLength).toBe(5); expect(top.unlocked).toBe(36)
  expect(answersToUnlock({ ...newProgress(), unlocked: 36, groupLength: 2 }, true)).toBe(20)
  expect(answersToUnlock({ ...newProgress(), unlocked: 36, groupLength: 5 }, true)).toBe(0)
  expect(answersToUnlock({ ...newProgress(), unlocked: 36, groupLength: 2 }, false)).toBe(0)
})

test('each track keeps its own window: a mode switch neither skips steps nor costs answers', () => {
  let r = recordAnswer(nearly({ groupLength: 2 }), 'K', 'silent', 'correct', DAY, false)   // 19 right by ear, then silent
  expect(r.progress.unlocked).toBe(2); expect(r.progress.groupLength).toBe(2)
  expect(r.progress.window.length).toBe(19); expect(r.progress.plainWindow).toEqual(['correct'])
  r = recordAnswer(r.progress, 'K', 'ear', 'correct', DAY, true)                            // back by ear: the 20th
  expect(r.progress.groupLength).toBe(3); expect(r.progress.plainWindow).toEqual(['correct'])
})
test('a new character clears both windows', () => {
  const p = { ...nearly(), plainWindow: n('correct', 19) as ('correct' | 'wrong')[] }
  const r = recordAnswer(p, 'K', 'silent', 'correct', DAY, false)
  expect(r.progress.unlocked).toBe(3); expect(r.progress.window).toEqual([]); expect(r.progress.plainWindow).toEqual([])
})
test('accuracy and the goal line read the track in use; nothing claims "all unlocked" while a step remains', () => {
  const p = { ...newProgress(), window: ['correct'] as ('correct' | 'wrong')[], plainWindow: ['wrong'] as ('correct' | 'wrong')[] }
  expect(windowAccuracy(p, true)).toBe(1); expect(windowAccuracy(p, false)).toBe(0)
  expect(nextGoal(newProgress(), true)).toBe('20 to the next step')
  expect(nextGoal(newProgress(), false)).toBe('20 to the next character')
  expect(nextGoal({ ...newProgress(), unlocked: 36, window: n('correct', 20) as ('correct' | 'wrong')[] }, true)).toBe('1 to the next step')
  expect(nextGoal({ ...newProgress(), unlocked: 36, groupLength: 5 }, true)).toBe('all characters unlocked')
  expect(nextGoal({ ...newProgress(), unlocked: 36 }, false)).toBe('all characters unlocked')
})
