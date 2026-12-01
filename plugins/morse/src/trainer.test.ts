import { expect, test } from 'claude-code/testing'
import { newProgress, type Mode, type Progress } from './course'
import {
  autoAdvance, claudeChanged, DEFAULT_PREFS, initialState, NOTICE_NO_SOUND, passesThrough, pressKey, setMode, soundLost,
  type ClaudeStatus, type Ctx, type Prefs, type Step,
} from './trainer'

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)
const ctxOf = (step: Step, now = 0): Ctx => ({ prefs: step.prefs, progress: step.progress, today: '2026-12-01', now, random: lcg(7) })
const start = (): Step => {
  const prefs = DEFAULT_PREFS, progress = newProgress()
  return { state: initialState(prefs, progress), prefs, progress, effects: [], handled: true }
}
const exerciseOn = (target: string | null, mode: Mode = 'ear', prefs: Partial<Prefs> = {}, claude: ClaudeStatus = 'unknown'): Step => {
  const p: Prefs = { ...DEFAULT_PREFS, introSeen: true, mode, ...prefs }
  const progress: Progress = { ...newProgress(), introduced: 2 }
  const state = { ...initialState(p, progress), screen: 'exercise' as const, target, claude }
  return { state, prefs: p, progress, effects: [], handled: true }
}
const withProgress = (step: Step, patch: Partial<Progress>): Step => ({ ...step, progress: { ...step.progress, ...patch } })
const withState = (step: Step, patch: Partial<Step['state']>): Step => ({ ...step, state: { ...step.state, ...patch } })
const press = (step: Step, ...keys: string[]): Step => {
  let s = step
  for (const key of keys) s = pressKey(s.state, { key }, ctxOf(s))
  return s
}

test('first run: intro → card K (played three times) → card M → exercise', () => {
  let s = press(start(), 'return')
  expect(s.prefs.introSeen).toBe(true); expect(s.state.card).toBe('K')
  expect(s.effects).toContainEqual({ type: 'play', text: 'K K K' })
  s = press(s, 'л')                       // Russian layout, K position
  expect(s.state.card).toBe('M')
  s = press(s, 'm')
  expect(s.state.screen).toBe('exercise'); expect(s.state.target !== null).toBe(true)
  expect(s.progress.introduced).toBe(2)
})
test('by ear: correct answer → ✓, saved, auto-advance in 400 ms', () => {
  const s = press(exerciseOn('K'), 'k')
  expect(s.state.feedback).toEqual({ kind: 'correct' })
  expect(s.effects).toContainEqual({ type: 'saveAnswer', char: 'K', mode: 'ear', outcome: 'correct' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 400 })
})
test('by ear: wrong answer shows the right code and replays it', () => {
  const s = press(exerciseOn('K'), 'm')
  expect(s.state.feedback).toEqual({ kind: 'wrong', expected: 'K', answered: 'M' })
  expect(s.effects).toContainEqual({ type: 'play', text: 'K' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 1500 })
})
test('the cheat strip makes an answer hinted', () => {
  const s = press(exerciseOn('K'), 'tab', 'k')
  expect(s.state.feedback).toEqual({ kind: 'hinted', correct: true })
  expect(s.progress.window).toEqual([])
})
test('silent: type the code, backspace, Enter; ю is a dot', () => {
  const s = press(exerciseOn('R', 'silent'), '.', '-', '-', 'backspace', 'ю', 'return')
  expect(s.state.feedback).toEqual({ kind: 'correct' })
  expect(press(exerciseOn('R', 'silent'), 'return').effects).toEqual([])   // empty code is not an answer
})
test('speed and mode keys, clamped', () => {
  expect(press(exerciseOn('K'), 'up').prefs.wpm).toBe(16)
  expect(press(exerciseOn('K', 'ear', { wpm: 30 }), 'up').prefs.wpm).toBe(30)
  expect(press(exerciseOn('K', 'ear', { wpm: 5 }), '[').prefs.wpm).toBe(5)
  expect(press(exerciseOn('K'), 'right').prefs.mode).toBe('silent')
  const mute = press({ ...exerciseOn('K', 'silent'), state: { ...exerciseOn('K', 'silent').state, soundAvailable: false } }, 'left')
  expect(mute.prefs.mode).toBe('silent'); expect(mute.state.notice).toBe('Sound unavailable — silent mode')
})
test('unmappable key → layout notice, nothing recorded; escape is not taken', () => {
  const s = press(exerciseOn('K'), 'ё')
  expect(s.state.notice).toBe('Switch the keyboard layout to EN'); expect(s.effects).toEqual([])
  expect(press(exerciseOn('K'), 'escape').handled).toBe(false)
})
test('Claude done: pause, OK only when focused, no auto-advance until Enter', () => {
  const answered = press(exerciseOn('K', 'ear', {}, 'busy'), 'k')
  const done = claudeChanged(answered.state, 'idle', true, ctxOf(answered), false)
  expect(done.state.claude).toBe('done'); expect(done.state.pausedByClaude).toBe(true)
  expect(done.effects).toContainEqual({ type: 'play', text: 'OK' })
  expect(claudeChanged(answered.state, 'idle', false, ctxOf(answered), false).effects).toEqual([])
  expect(autoAdvance(done.state, ctxOf(done), true, done.state.exercise).state.awaitingNext).toBe(true)
  expect(press(done, 'return').state.awaitingNext).toBe(false)
})
test('Enter starts the first exercise when the pane opens on an empty screen', () => {
  const s = press(exerciseOn(null), 'return')
  expect(s.state.target !== null).toBe(true)
})
test('Enter always advances a finished exercise (lost timer after a reload)', () => {
  const s = press(exerciseOn('K'), 'k', 'return')
  expect(s.state.awaitingNext).toBe(false); expect(s.state.feedback).toBe(null)
})
test('an unlock shows the new character card next', () => {
  const nearly = withProgress(exerciseOn('K'), { window: Array(19).fill('correct'), groupLength: 5 })
  const s = press(nearly, 'k', 'return')
  expect(s.progress.unlocked).toBe(3); expect(s.state.card).toBe('U')
})


test('peeking at the cheat strip and closing it still makes the answer hinted', () => {
  const s = press(exerciseOn('K', 'silent'), 'tab', 'tab', '-', '.', '-', 'return')
  expect(s.state.feedback).toEqual({ kind: 'hinted', correct: true })
  expect(s.progress.window).toEqual([])
  const next = press(s, 'return', 'tab', 'tab')            // a new exercise starts unhinted; peeking hints it
  expect(next.state.hintUsed).toBe(true)
  expect(press(s, 'return').state.hintUsed).toBe(false)
})
test('a strip left open hints the next exercise from its start', () => {
  const s = press(exerciseOn('K'), 'tab', 'k', 'return')
  expect(s.state.hintOpen).toBe(true); expect(s.state.hintUsed).toBe(true)
})
test('an answer given while paused resumes when Claude gets busy again', () => {
  const paused = claudeChanged(exerciseOn('K', 'ear', {}, 'busy').state, 'idle', false, ctxOf(exerciseOn('K')), false)
  const answered = press({ ...exerciseOn('K'), state: paused.state }, 'k')
  expect(answered.effects.some(e => e.type === 'scheduleNext')).toBe(false)
  const busy = claudeChanged(answered.state, 'busy', false, ctxOf(answered), false)
  expect(busy.effects).toContainEqual({ type: 'scheduleNext', ms: 400 })
})
test('the wrong-answer pause outlasts the replay at slow speed', () => {
  const s = press(exerciseOn('0', 'ear', { wpm: 5 }, 'busy'), 'k')
  const next = s.effects.find(e => e.type === 'scheduleNext')
  expect(next !== undefined && next.type === 'scheduleNext' && next.ms >= 4560 + 500).toBe(true)
  expect(press(exerciseOn('K'), 'm').effects).toContainEqual({ type: 'scheduleNext', ms: 1500 })
})
test('delete erases in silent mode; unknown key names are passed on', () => {
  expect(press(exerciseOn('R', 'silent'), '.', '-', 'delete').state.typed).toBe('.')
  for (const key of ['pageup', 'home', 'end', 'pagedown']) expect(press(exerciseOn('K'), key).handled).toBe(false)
})
test('the timer advances only while the pane has the focus', () => {
  const answered = press(exerciseOn('K', 'ear', {}, 'busy'), 'k')
  const away = autoAdvance(answered.state, ctxOf(answered), false, answered.state.exercise)
  expect(away.state.awaitingNext).toBe(true); expect(away.effects).toEqual([])
  expect(autoAdvance(answered.state, ctxOf(answered), true, answered.state.exercise).state.awaitingNext).toBe(false)
})

// Koch groups.
const lower = (text: string) => [...text].map(c => c.toLowerCase())

test('by ear, every exercise is as long as the step: pairs at step 2, played whole', () => {
  let s = press(withProgress(exerciseOn('K'), { groupLength: 2 }), 'k', 'return')
  const pair = s.state.target ?? ''
  expect(pair.length).toBe(2)
  expect(s.effects).toContainEqual({ type: 'play', text: pair })
  s = press(s, ...lower(pair), 'return')
  expect(s.state.target?.length).toBe(2)
  expect(press(exerciseOn('K'), 'k', 'return').state.target?.length).toBe(1)   // step 1: singles
})
test('silent mode never brings a group', () => {
  const s = press(withProgress(exerciseOn('R', 'silent'), { groupLength: 3 }), '.', '-', '.', 'return', 'return')
  expect(s.state.target?.length).toBe(1)
})
test('groups off keeps by ear to single characters, and 18 of 20 open a new character', () => {
  const off = withProgress(exerciseOn('K', 'ear', { ladder: false }), { groupLength: 3 })
  expect(press(off, 'k', 'return').state.target?.length).toBe(1)
  const s = press(withProgress(off, { plainWindow: Array(19).fill('correct') }), 'k', 'return')
  expect(s.progress.unlocked).toBe(3); expect(s.state.card).toBe('U')
})
test('by ear, 18 of 20 singles move up to pairs, not to a new character', () => {
  const s = press(withProgress(exerciseOn('K'), { window: Array(19).fill('correct') }), 'k', 'return')
  expect(s.progress.unlocked).toBe(2); expect(s.progress.groupLength).toBe(2)
  expect(s.state.screen).toBe('exercise'); expect(s.state.target?.length).toBe(2)
})
test('stepping up mid-group: the rest goes to the fresh window, the next exercise is one longer', () => {
  const s = press(withProgress(exerciseOn('KM'), { groupLength: 2, window: Array(19).fill('correct') }), 'k', 'm')
  expect(s.progress.groupLength).toBe(3); expect(s.progress.window).toEqual(['correct'])
  expect(press(s, 'return').state.target?.length).toBe(3)
})
test('a group: letters fill in, backspace erases, the fifth submits', () => {
  const typing = press(exerciseOn('KMMKM'), 'k', 'm', 'k', 'backspace', 'm')
  expect(typing.state.typed).toBe('KMM'); expect(typing.state.awaitingNext).toBe(false)
  const s = press(typing, 'л', 'm')                        // Russian layout: л is K
  expect(s.state.feedback).toEqual({ kind: 'group', expected: 'KMMKM', typed: 'KMMKM', hinted: false })
  expect(s.state.awaitingNext).toBe(true)
  expect(s.effects.filter(e => e.type === 'saveAnswer').length).toBe(5)
  expect(s.progress.window).toEqual(Array(5).fill('correct'))
  expect(s.progress.stats.K?.ear.correct).toBe(2); expect(s.progress.stats.M?.ear.correct).toBe(3)
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 400 })
})
test('a wrong group records each position, replays the group and waits for it', () => {
  const s = press(exerciseOn('KMMKM'), 'k', 'm', 'k', 'k', 'm')
  expect(s.progress.window).toEqual(['correct', 'correct', 'wrong', 'correct', 'correct'])
  expect(s.effects).toContainEqual({ type: 'saveAnswer', char: 'M', mode: 'ear', outcome: 'wrong' })
  expect(s.effects).toContainEqual({ type: 'play', text: 'KMMKM' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 4580 })   // 51 units at 80 ms, plus 500
})
test('Enter submits a group early; missing letters are wrong; empty Enter does nothing', () => {
  expect(press(exerciseOn('KMMKM'), 'return').effects).toEqual([])
  expect(press(exerciseOn('KMMKM'), 'backspace').state.typed).toBe('')
  const s = press(exerciseOn('KMMKM'), 'k', 'm', 'return')
  expect(s.state.feedback).toEqual({ kind: 'group', expected: 'KMMKM', typed: 'KM', hinted: false })
  expect(s.progress.window).toEqual(['correct', 'correct', 'wrong', 'wrong', 'wrong'])
})
test('the cheat strip makes the whole group hinted', () => {
  const s = press(exerciseOn('KMMKM'), 'tab', 'tab', 'k', 'm', 'm', 'k', 'm')
  expect(s.state.feedback).toEqual({ kind: 'group', expected: 'KMMKM', typed: 'KMMKM', hinted: true })
  expect(s.progress.window).toEqual([])
  expect(s.progress.stats.M?.ear.hinted).toBe(3)
})
test('switching to silent replaces an unanswered group with a single', () => {
  const s = press(exerciseOn('KMMKM'), 'k', 'right')
  expect(s.prefs.mode).toBe('silent'); expect(s.state.target?.length).toBe(1); expect(s.state.typed).toBe('')
  expect(s.effects).toContainEqual({ type: 'savePrefs' })
  expect(s.progress.window).toEqual([])
})
test('a group on screen in silent mode is still answered by letters', () => {
  const s = press(exerciseOn('KMMKM', 'silent'), '.', 'k', 'm', 'm', 'k', 'm')
  expect(s.state.feedback).toEqual({ kind: 'group', expected: 'KMMKM', typed: 'KMMKM', hinted: false })
  expect(Object.keys(s.progress.stats).sort()).toEqual(['K', 'M'])
  expect(s.effects.some(e => e.type === 'play')).toBe(false)
})
test('an unlock mid-group: the rest goes to the fresh window, the card comes next', () => {
  const nearly = withProgress(exerciseOn('KMMKM'), { window: Array(17).fill('correct'), groupLength: 5 })
  const s = press(nearly, 'k', 'm', 'm', 'k', 'm')
  expect(s.progress.unlocked).toBe(3); expect(s.progress.window).toEqual(['correct', 'correct'])
  expect(press(s, 'return').state.card).toBe('U')
})
test('a hinted wrong single that replays waits for the replay', () => {
  const s = press(exerciseOn('K', 'ear', { wpm: 5 }), 'tab', 'm')
  expect(s.effects).toContainEqual({ type: 'play', text: 'K' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 2660 })   // K at 5 WPM: 9 units of 240 ms, plus 500
})

// Final review fixes.
test('sound lost mid-group: a fresh single in silent mode, with the notice', () => {
  const typing = press(exerciseOn('KMMKM'), 'k')
  const s = soundLost(typing.state, ctxOf(typing))
  expect(s.prefs.mode).toBe('silent'); expect(s.state.target?.length).toBe(1); expect(s.state.typed).toBe('')
  expect(s.state.notice).toBe(NOTICE_NO_SOUND); expect(s.state.soundAvailable).toBe(false)
  expect(s.effects.some(e => e.type === 'savePrefs')).toBe(false); expect(s.progress.window).toEqual([])   // not a choice: not stored
  const already = exerciseOn('K', 'silent')
  expect(soundLost(already.state, ctxOf(already)).effects).toEqual([])   // nothing to change, nothing to save
})
test('a mode set from outside the pane treats a group as the arrows do; the same mode changes nothing', () => {
  const group = press(exerciseOn('KMMKM'), 'k', 'm')
  expect(setMode(group.state, ctxOf(group), 'silent').state.target?.length).toBe(1)
  const same = setMode(group.state, ctxOf(group), 'ear')
  expect(same.state.typed).toBe('KM'); expect(same.effects).toEqual([])
})
test('a dropped letter costs one answer, not the rest of the group', () => {
  const s = press(exerciseOn('KMMKM'), 'k', 'm', 'k', 'm', 'return')
  expect(s.progress.window).toEqual(['correct', 'correct', 'wrong', 'correct', 'correct'])
})
test('an extra letter costs one answer, not the rest of the group', () => {
  const s = press(exerciseOn('KMMKM'), 'm', 'k', 'm', 'm', 'k')
  expect(s.progress.window).toEqual(['correct', 'correct', 'correct', 'correct', 'wrong'])
  expect(s.effects).toContainEqual({ type: 'play', text: 'KMMKM' })
})
test('a timer from an earlier exercise does not move a later one on', () => {
  const answered = press(exerciseOn('K'), 'm')                 // wrong: its timer is set for this exercise
  const stale = answered.state.exercise
  const next = press(answered, 'return', 'm')                   // Enter early, then answer the next one
  expect(next.state.awaitingNext).toBe(true)
  expect(autoAdvance(next.state, ctxOf(next), true, stale).state.awaitingNext).toBe(true)
  expect(autoAdvance(next.state, ctxOf(next), true, next.state.exercise).state.awaitingNext).toBe(false)
})

// Deferred minors.
test('switching mode after a group is answered keeps what was typed', () => {
  const s = press(exerciseOn('KMMKM'), 'k', 'm', 'k', 'k', 'm', 'right')
  expect(s.prefs.mode).toBe('silent'); expect(s.state.typed).toBe('KMKKM')
})
test('Claude getting busy again waits out a replay still playing', () => {
  const base = exerciseOn('KMMKM', 'ear', {}, 'busy')
  let s: Step = { ...base, state: claudeChanged(base.state, 'idle', false, ctxOf(base), false).state }
  for (const key of ['k', 'm', 'k', 'k', 'm']) s = pressKey(s.state, { key }, ctxOf(s, 1000))  // wrong: due at 1000 + 4580
  expect(s.effects.some(e => e.type === 'scheduleNext')).toBe(false)
  expect(claudeChanged(s.state, 'busy', false, ctxOf(s, 3000), false).effects).toContainEqual({ type: 'scheduleNext', ms: 2580 })
  expect(claudeChanged(s.state, 'busy', false, ctxOf(s, 60000), false).effects).toContainEqual({ type: 'scheduleNext', ms: 400 })
})
test('no "OK" over a clip that is still playing', () => {
  const answered = press(exerciseOn('KMMKM', 'ear', {}, 'busy'), 'k', 'm', 'k', 'k', 'm')
  const done = claudeChanged(answered.state, 'idle', true, ctxOf(answered), true)
  expect(done.effects).toEqual([]); expect(done.state.pausedByClaude).toBe(true)
  expect(claudeChanged(answered.state, 'idle', true, ctxOf(answered), false).effects).toContainEqual({ type: 'play', text: 'OK' })
})

test('the ladder is on by default and starts with single characters', () => {
  expect(DEFAULT_PREFS.ladder).toBe(true); expect(newProgress().groupLength).toBe(1)
})

// Ladder review fixes.
test('switching to by ear starts a fresh exercise of the step\'s length, and plays it', () => {
  const s = press(withProgress(exerciseOn('K', 'silent'), { groupLength: 3 }), 'left')
  expect(s.prefs.mode).toBe('ear'); expect(s.state.target?.length).toBe(3)
  expect(s.effects).toContainEqual({ type: 'play', text: s.state.target })
  expect(s.effects).toContainEqual({ type: 'savePrefs' })
  const single = press(exerciseOn('K', 'silent'), 'left')
  expect(single.effects.some(e => e.type === 'play')).toBe(true)
  const answered = press(exerciseOn('K', 'silent'), '-', '.', '-', 'return', 'left')   // answered: stays on screen
  expect(answered.state.feedback).toEqual({ kind: 'correct' }); expect(answered.state.target).toBe('K')
})
test('switching mode keeps the pause for Claude', () => {
  const pausedPair = withState(exerciseOn('KM'), { pausedByClaude: true, claude: 'done' })
  expect(press(pausedPair, 'left').state.pausedByClaude).toBe(true)
  const pausedSilent = withState(exerciseOn('K', 'silent'), { pausedByClaude: true, claude: 'done' })
  expect(press(pausedSilent, 'left').state.pausedByClaude).toBe(true)
})
test('a step up is announced on the first run of the new length only', () => {
  const s = press(withProgress(exerciseOn('K'), { window: Array(19).fill('correct') }), 'k', 'return')
  expect(s.state.notice).toBe('Step 2/5: pairs — type both characters you hear')
  const next = press(s, ...lower(s.state.target ?? ''), 'return')
  expect(next.state.target?.length).toBe(2); expect(next.state.notice).toBe(null)
  const three = press(withProgress(exerciseOn('KM'), { groupLength: 3 }), 'k', 'm', 'return')
  expect(three.state.notice).toBe('Step 3/5: groups of 3 — type all 3 characters you hear')
  expect(press(exerciseOn('K'), 'k', 'return').state.notice).toBe(null)                // singles: nothing to announce
})
test('groups off with a group on screen: it counts on the plain track', () => {
  const s = press(withProgress(exerciseOn('KM', 'ear', { ladder: false }), { groupLength: 2 }), 'k', 'm')
  expect(s.progress.plainWindow).toEqual(['correct', 'correct']); expect(s.progress.window).toEqual([])
})
test('keys the trainer never uses pass straight through, with no work done', () => {
  for (const key of ['escape', 'pageup', 'home', 'f5']) expect(passesThrough(key)).toBe(true)
  for (const key of ['k', 'return', 'backspace', 'delete', 'tab', 'space', ' ', 'up', 'down', 'left', 'right', '.', '-', 'л', 'ю', '[', ']', '\\', '?', ';']) {
    expect(passesThrough(key)).toBe(false)
  }
})
