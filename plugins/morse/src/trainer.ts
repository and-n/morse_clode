// The trainer as a pure state machine: a key press (or Claude's status) in, a new state plus
// effects out. Effects are carried out by hooks/register.ts.

import { MAX_GROUP, recordAnswer, stepName, type Mode, type Outcome, type Progress } from './course'
import { nextChar, nextGroup } from './generator'
import { normalizeKey } from './layout'
import { codeOf, KOCH_ORDER, segments } from './morse'

/** `ladder`: by ear, each lesson climbs from single characters to groups of five (`/morse groups`). */
export type Prefs = { mode: Mode; wpm: number; autoOpen: boolean; introSeen: boolean; ladder: boolean }
export const DEFAULT_PREFS: Prefs = { mode: 'ear', wpm: 15, autoOpen: true, introSeen: false, ladder: true }
export const MIN_WPM = 5
export const MAX_WPM = 30
export const NOTICE_LAYOUT = 'Switch the keyboard layout to EN'
export const NOTICE_NO_SOUND = 'Sound unavailable — silent mode'
const MAX_CODE_LENGTH = 6
/** Whether an exercise's target is a group rather than one character. */
export const isGroup = (target: string | null): boolean => target !== null && target.length > 1

export type ClaudeStatus = 'busy' | 'done' | 'waiting' | 'unknown'

export type Feedback =
  | { kind: 'correct' }
  | { kind: 'wrong'; expected: string; answered: string }
  | { kind: 'hinted'; correct: boolean }
  | { kind: 'group'; expected: string; typed: string; hinted: boolean }
  | null

export type TrainerState = {
  screen: 'intro' | 'card' | 'exercise'
  /** The character being introduced on a card. */
  card: string | null
  /** The current exercise: one character, or a group; `null` before the first one. */
  target: string | null
  /** The code typed so far in silent mode; the letters typed so far in a group. */
  typed: string
  /** Counts the screens shown, so a timer set for one exercise never moves a later one on. */
  exercise: number
  /** When the answered exercise is due to move on (engine clock, ms); `null` before an answer. */
  nextAt: number | null
  hintOpen: boolean
  /** The cheat strip was open at some point during this exercise: its answer counts as hinted. */
  hintUsed: boolean
  feedback: Feedback
  /** The exercise is answered and waits to move on. */
  awaitingNext: boolean
  /** Claude finished or needs the person: no automatic next exercise until Enter. */
  pausedByClaude: boolean
  recent: string[]
  claude: ClaudeStatus
  notice: string | null
  soundAvailable: boolean
}

export type Effect =
  | { type: 'play'; text: string }
  | { type: 'savePrefs' }
  | { type: 'saveAnswer'; char: string; mode: Mode; outcome: Outcome }
  | { type: 'saveProgress' }
  | { type: 'scheduleNext'; ms: number }

export type Ctx = { prefs: Prefs; progress: Progress; today: string; now: number; random: () => number }
export type Step = { state: TrainerState; prefs: Prefs; progress: Progress; effects: Effect[]; handled: boolean }

export function initialState(prefs: Prefs, progress: Progress): TrainerState {
  const needsCard = prefs.introSeen && progress.introduced < progress.unlocked
  return {
    screen: !prefs.introSeen ? 'intro' : needsCard ? 'card' : 'exercise',
    card: needsCard ? KOCH_ORDER.charAt(progress.introduced) : null,
    target: null,
    typed: '',
    exercise: 0,
    nextAt: null,
    hintOpen: false,
    hintUsed: false,
    feedback: null,
    awaitingNext: false,
    pausedByClaude: false,
    recent: [],
    claude: 'unknown',
    notice: null,
    soundAvailable: true,
  }
}

const step = (state: TrainerState, ctx: Ctx, effects: Effect[] = [], handled = true): Step =>
  ({ state, prefs: ctx.prefs, progress: ctx.progress, effects, handled })

const canPlay = (s: Pick<TrainerState, 'soundAvailable'>, prefs: Prefs) => prefs.mode === 'ear' && s.soundAvailable
/** Answers climb the group ladder only by ear, with sound, and with groups on. */
export const onLadder = (s: Pick<TrainerState, 'soundAvailable'>, prefs: Prefs) => prefs.ladder && canPlay(s, prefs)

// Key names the trainer uses; every other name (escape, page up, home, …) goes on to the engine.
const USED_NAMES = ['up', 'down', 'left', 'right', 'tab', 'space', ' ', 'return', 'backspace', 'delete']

/** Keys the trainer never uses, whatever its state: the pane hands them on without any work. */
export function passesThrough(key: string): boolean {
  return normalizeKey(key).kind === 'none' && !USED_NAMES.includes(key)
}

export function pressKey(s: TrainerState, input: { key: string }, ctx: Ctx): Step {
  const key = input.key
  switch (key) {
    case 'up':
    case ']':
      return changeSpeed(s, ctx, +1)
    case 'down':
    case '[':
      return changeSpeed(s, ctx, -1)
    case 'left':
    case 'right':
    case '\\':
      return toggleMode(s, ctx)
    case 'tab':
    case '?':
    case ';': {
      const hintOpen = !s.hintOpen
      const hintUsed = s.hintUsed || (hintOpen && s.screen === 'exercise' && s.target !== null && !s.awaitingNext)
      return step({ ...s, hintOpen, hintUsed, notice: null }, ctx)
    }
    case 'space':
    case ' ':
      return replay(s, ctx)
  }

  if (passesThrough(key)) return step(s, ctx, [], false)

  if (s.screen === 'intro') {
    if (key !== 'return') return step(s, ctx)
    const prefs = { ...ctx.prefs, introSeen: true }
    const next = advance(s, { ...ctx, prefs })
    return { ...next, effects: [{ type: 'savePrefs' }, ...next.effects] }
  }

  if (s.screen === 'card') {
    const mapped = normalizeKey(key)
    if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
    if (mapped.kind !== 'char' || mapped.char !== s.card) return step(s, ctx)
    const progress = { ...ctx.progress, introduced: ctx.progress.introduced + 1 }
    const next = advance(s, { ...ctx, progress })
    return { ...next, effects: [{ type: 'saveProgress' }, ...next.effects] }
  }

  // Exercise screen.
  if (key === 'return') {
    if (s.target === null || s.awaitingNext) return advance(s, ctx)
    if (isGroup(s.target)) return s.typed === '' ? step(s, ctx) : answerGroup(s, ctx, s.typed)
    if (ctx.prefs.mode === 'silent' && s.typed !== '') return answer(s, ctx, s.typed === codeOf(s.target), s.typed)
    return step(s, ctx)
  }
  if (s.target === null || s.awaitingNext) return step(s, ctx)

  // A group is typed letter by letter, whatever the mode (a failed clip can switch to silent mid-group).
  if (isGroup(s.target)) {
    if (key === 'backspace' || key === 'delete') return step({ ...s, typed: s.typed.slice(0, -1) }, ctx)
    const mapped = normalizeKey(key)
    if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
    if (mapped.kind !== 'char' || codeOf(mapped.char) === undefined) return step(s, ctx)
    const typed = s.typed + mapped.char
    return typed.length >= s.target.length ? answerGroup(s, ctx, typed) : step({ ...s, typed, notice: null }, ctx)
  }

  if (ctx.prefs.mode === 'silent') {
    // macOS terminals may send Backspace as `delete`.
    if (key === 'backspace' || key === 'delete') return step({ ...s, typed: s.typed.slice(0, -1) }, ctx)
    const mapped = normalizeKey(key)
    if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
    if (mapped.kind === 'char' && (mapped.char === '.' || mapped.char === '-') && s.typed.length < MAX_CODE_LENGTH) {
      return step({ ...s, typed: s.typed + mapped.char, notice: null }, ctx)
    }
    return step(s, ctx)
  }

  if (key === 'backspace' || key === 'delete') return step(s, ctx, [], false)
  const mapped = normalizeKey(key)
  if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
  if (mapped.kind !== 'char' || codeOf(mapped.char) === undefined) return step(s, ctx)
  return answer(s, ctx, mapped.char === s.target, mapped.char)
}

function answer(s: TrainerState, ctx: Ctx, correct: boolean, answered: string): Step {
  const target = s.target!
  const mode = ctx.prefs.mode
  const hinted = s.hintOpen || s.hintUsed
  const outcome: Outcome = hinted ? 'hinted' : correct ? 'correct' : 'wrong'
  const { progress } = recordAnswer(ctx.progress, target, mode, outcome, ctx.today, onLadder(s, ctx.prefs))
  const feedback: Feedback = hinted
    ? { kind: 'hinted', correct }
    : correct ? { kind: 'correct' } : { kind: 'wrong', expected: target, answered }
  const effects: Effect[] = [{ type: 'saveAnswer', char: target, mode, outcome }]
  const replays = !correct && canPlay(s, ctx.prefs)
  if (replays) effects.push({ type: 'play', text: target })
  const ms = nextDelay(outcome, replays ? clipMs(target, ctx.prefs.wpm) : 0)
  if (!s.pausedByClaude) effects.push({ type: 'scheduleNext', ms })
  return {
    state: { ...s, feedback, awaitingNext: true, notice: null, nextAt: ctx.now + ms },
    prefs: ctx.prefs,
    progress,
    effects,
    handled: true,
  }
}

/**
 * Which characters of `expected` the typed letters account for: a longest common subsequence, so a
 * dropped or an extra letter costs one character, not every one after it.
 */
export function matchedPositions(expected: string, typed: string): boolean[] {
  const e = [...expected], t = [...typed]
  // rest[i][j]: the longest common subsequence of e from i and t from j.
  const rest = Array.from({ length: e.length + 1 }, () => Array<number>(t.length + 1).fill(0))
  for (let i = e.length - 1; i >= 0; i--) {
    for (let j = t.length - 1; j >= 0; j--) {
      const row = rest[i]!, below = rest[i + 1]!
      row[j] = e[i] === t[j] ? below[j + 1]! + 1 : Math.max(below[j]!, row[j + 1]!)
    }
  }
  const matched = e.map(() => false)
  let i = 0, j = 0
  while (i < e.length && j < t.length) {
    if (e[i] === t[j]) {
      matched[i] = true
      i++; j++
    } else if (rest[i + 1]![j]! >= rest[i]![j + 1]!) i++
    else j++
  }
  return matched
}

/**
 * Scores a group: each character is one by-ear answer (all hinted if the cheat strip was opened
 * during the group), right when the typed letters account for it in order. A wrong group plays again.
 */
function answerGroup(s: TrainerState, ctx: Ctx, typed: string): Step {
  const expected = s.target ?? ''
  const hinted = s.hintOpen || s.hintUsed
  let progress = ctx.progress
  const matched = matchedPositions(expected, typed)
  const allRight = typed === expected
  const effects: Effect[] = []
  for (const [i, char] of [...expected].entries()) {
    const correct = matched[i] ?? false
    const outcome: Outcome = hinted ? 'hinted' : correct ? 'correct' : 'wrong'
    progress = recordAnswer(progress, char, 'ear', outcome, ctx.today, onLadder(s, ctx.prefs)).progress
    effects.push({ type: 'saveAnswer', char, mode: 'ear', outcome })
  }
  const replayMs = !allRight && canPlay(s, ctx.prefs) ? clipMs(expected, ctx.prefs.wpm) : 0
  if (replayMs > 0) effects.push({ type: 'play', text: expected })
  const ms = nextDelay(allRight ? 'correct' : 'wrong', replayMs)
  if (!s.pausedByClaude) effects.push({ type: 'scheduleNext', ms })
  return {
    state: {
      ...s, typed, feedback: { kind: 'group', expected, typed, hinted }, awaitingNext: true, notice: null,
      nextAt: ctx.now + ms,
    },
    prefs: ctx.prefs,
    progress,
    effects,
    handled: true,
  }
}

/** How long a clip of `text` lasts at `wpm`, in milliseconds. */
function clipMs(text: string, wpm: number): number {
  const parts = segments(text, wpm)
  const last = parts.at(-1)
  return last === undefined ? 0 : Math.round((last.start + last.duration) * 1000)
}

/** After a replay, at least 1.5 s and the replay plus half a second; else 1.5 s after a wrong answer, 400 ms after any other. */
function nextDelay(outcome: Outcome, replayMs: number): number {
  if (replayMs > 0) return Math.max(1500, replayMs + 500)
  return outcome === 'wrong' ? 1500 : 400
}

/** The next card if a character still needs its introduction, else the next exercise. */
export function advance(s: TrainerState, ctx: Ctx): Step {
  const cleared = {
    ...s, typed: '', feedback: null, awaitingNext: false, pausedByClaude: false, notice: null, hintUsed: s.hintOpen,
    exercise: s.exercise + 1, nextAt: null,
  }
  const p = ctx.progress
  if (p.introduced < p.unlocked) {
    const card = KOCH_ORDER.charAt(p.introduced)
    const effects: Effect[] = canPlay(s, ctx.prefs) ? [{ type: 'play', text: `${card} ${card} ${card}` }] : []
    return step({ ...cleared, screen: 'card', card, target: null }, ctx, effects)
  }
  // On the ladder, every exercise is as long as the lesson's step; otherwise a single character.
  const length = onLadder(s, ctx.prefs) ? p.groupLength : 1
  const target = length > 1 ? nextGroup(p, s.recent, ctx.random, length) : nextChar(p, s.recent, ctx.random)
  const recent = [...s.recent, ...target].slice(-2)
  const effects: Effect[] = canPlay(s, ctx.prefs) ? [{ type: 'play', text: target }] : []
  // The first run of a new length says what changed.
  const notice = length > 1 && [...(s.target ?? '')].length !== length ? stepNotice(length) : null
  return step({ ...cleared, screen: 'exercise', card: null, target, recent, notice }, ctx, effects)
}

const stepNotice = (length: number) =>
  `Step ${length}/${MAX_GROUP}: ${stepName(length)} — type ${length === 2 ? 'both' : `all ${length}`} characters you hear`

/**
 * The timer set for `exercise` moves on to the next exercise. Does nothing once that exercise is
 * gone (Enter moved on early), while paused for Claude, or while the pane doesn't have the focus
 * (the person went back to the chat: no sound outside the pane).
 */
export function autoAdvance(s: TrainerState, ctx: Ctx, paneFocused: boolean, exercise: number): Step {
  const current = s.exercise === exercise
  return current && s.awaitingNext && !s.pausedByClaude && paneFocused ? advance(s, ctx) : step(s, ctx)
}

/**
 * Claude's session status changed. `soundPlaying`: a clip is still sounding, so "OK" would cut it
 * off and run on from it (─── ─·─ sounds like more characters); the banner says it instead.
 */
export function claudeChanged(
  s: TrainerState, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean, ctx: Ctx, soundPlaying: boolean,
): Step {
  const claude: ClaudeStatus = status === 'idle' ? 'done' : status
  if (claude === 'busy') {
    // An answer given during the pause has no timer yet: give it what is left of its delay.
    const ms = Math.max(nextDelay('correct', 0), (s.nextAt ?? 0) - ctx.now)
    const effects: Effect[] = s.pausedByClaude && s.awaitingNext ? [{ type: 'scheduleNext', ms }] : []
    return step({ ...s, claude, pausedByClaude: false }, ctx, effects)
  }
  if (s.claude !== 'busy') return step({ ...s, claude }, ctx)
  const effects: Effect[] = paneFocused && canPlay(s, ctx.prefs) && !soundPlaying ? [{ type: 'play', text: 'OK' }] : []
  return step({ ...s, claude, pausedByClaude: true }, ctx, effects)
}

function changeSpeed(s: TrainerState, ctx: Ctx, delta: number): Step {
  const wpm = Math.min(MAX_WPM, Math.max(MIN_WPM, ctx.prefs.wpm + delta))
  if (wpm === ctx.prefs.wpm) return step(s, ctx)
  return { ...step(s, { ...ctx, prefs: { ...ctx.prefs, wpm } }), effects: [{ type: 'savePrefs' }] }
}

function toggleMode(s: TrainerState, ctx: Ctx): Step {
  return setMode(s, ctx, ctx.prefs.mode === 'ear' ? 'silent' : 'ear')
}

/**
 * Every change of mode: the pane's arrows, `/morse mode`, lost sound. An unanswered exercise starts
 * afresh where the old one no longer fits: by ear, a run of the step's length that plays (the
 * character was shown as text in silent mode); silent, a single in place of a group. A pause for
 * Claude stays.
 */
export function setMode(s: TrainerState, ctx: Ctx, mode: Mode): Step {
  if (mode === ctx.prefs.mode) return step(s, ctx)
  if (mode === 'ear' && !s.soundAvailable) return step({ ...s, notice: NOTICE_NO_SOUND }, ctx)
  const changed = { ...ctx, prefs: { ...ctx.prefs, mode } }
  const unanswered = s.screen === 'exercise' && s.target !== null && !s.awaitingNext
  if (unanswered && (mode === 'ear' || isGroup(s.target))) {
    const fresh = advance(s, changed)
    return {
      ...fresh,
      state: { ...fresh.state, pausedByClaude: s.pausedByClaude },
      effects: [{ type: 'savePrefs' }, ...fresh.effects],
    }
  }
  // An answered exercise keeps what was typed on screen until the next one.
  return { ...step({ ...s, typed: s.awaitingNext ? s.typed : '', notice: null }, changed), effects: [{ type: 'savePrefs' }] }
}

/**
 * No player (not macOS, or `afplay` failed): silent mode for this session, and say so. Not a
 * choice, so not stored: a later session tries sound again.
 */
export function soundLost(s: TrainerState, ctx: Ctx): Step {
  const next = setMode({ ...s, soundAvailable: false }, ctx, 'silent')
  const effects = next.effects.filter(e => e.type !== 'savePrefs')
  return { ...next, state: { ...next.state, notice: NOTICE_NO_SOUND }, effects }
}

function replay(s: TrainerState, ctx: Ctx): Step {
  if (!canPlay(s, ctx.prefs)) return step(s, ctx)
  if (s.screen === 'card' && s.card) return step(s, ctx, [{ type: 'play', text: `${s.card} ${s.card} ${s.card}` }])
  if (s.screen === 'exercise' && s.target) return step(s, ctx, [{ type: 'play', text: s.target }])
  return step(s, ctx)
}
