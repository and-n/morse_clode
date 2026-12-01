// The trainer as a pure state machine: a key press (or Claude's status) in, a new state plus
// effects out. Effects are carried out by hooks/actions.ts.

import { recordAnswer, type Mode, type Outcome, type Progress } from './course'
import { nextChar } from './generator'
import { normalizeKey } from './layout'
import { codeOf, KOCH_ORDER } from './morse'

export type Prefs = { mode: Mode; wpm: number; autoOpen: boolean; introSeen: boolean }
export const DEFAULT_PREFS: Prefs = { mode: 'ear', wpm: 15, autoOpen: true, introSeen: false }
export const MIN_WPM = 5
export const MAX_WPM = 30
export const NOTICE_LAYOUT = 'Switch the keyboard layout to EN'
export const NOTICE_NO_SOUND = 'Sound unavailable — silent mode'
const MAX_CODE_LENGTH = 6

export type ClaudeStatus = 'busy' | 'done' | 'waiting' | 'unknown'

export type Feedback =
  | { kind: 'correct' }
  | { kind: 'wrong'; expected: string; answered: string }
  | { kind: 'hinted'; correct: boolean }
  | null

export type TrainerState = {
  screen: 'intro' | 'card' | 'exercise'
  /** The character being introduced on a card. */
  card: string | null
  /** The character of the current exercise; `null` before the first one. */
  target: string | null
  /** The code typed so far in silent mode. */
  typed: string
  hintOpen: boolean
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

export type Ctx = { prefs: Prefs; progress: Progress; today: string; random: () => number }
export type Step = { state: TrainerState; prefs: Prefs; progress: Progress; effects: Effect[]; handled: boolean }

export function initialState(prefs: Prefs, progress: Progress): TrainerState {
  const needsCard = prefs.introSeen && progress.introduced < progress.unlocked
  return {
    screen: !prefs.introSeen ? 'intro' : needsCard ? 'card' : 'exercise',
    card: needsCard ? KOCH_ORDER.charAt(progress.introduced) : null,
    target: null,
    typed: '',
    hintOpen: false,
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

const canPlay = (s: TrainerState, prefs: Prefs) => prefs.mode === 'ear' && s.soundAvailable

export function pressKey(s: TrainerState, input: { key: string }, ctx: Ctx): Step {
  const key = input.key
  switch (key) {
    case 'escape':
      return step(s, ctx, [], false)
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
    case ';':
      return step({ ...s, hintOpen: !s.hintOpen, notice: null }, ctx)
    case 'space':
    case ' ':
      return replay(s, ctx)
  }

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
    if (ctx.prefs.mode === 'silent' && s.typed !== '') return answer(s, ctx, s.typed === codeOf(s.target), s.typed)
    return step(s, ctx)
  }
  if (s.target === null || s.awaitingNext) return step(s, ctx)

  if (ctx.prefs.mode === 'silent') {
    if (key === 'backspace') return step({ ...s, typed: s.typed.slice(0, -1) }, ctx)
    const mapped = normalizeKey(key)
    if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
    if (mapped.kind === 'char' && (mapped.char === '.' || mapped.char === '-') && s.typed.length < MAX_CODE_LENGTH) {
      return step({ ...s, typed: s.typed + mapped.char, notice: null }, ctx)
    }
    return step(s, ctx)
  }

  const mapped = normalizeKey(key)
  if (mapped.kind === 'unmappable') return step({ ...s, notice: NOTICE_LAYOUT }, ctx)
  if (mapped.kind !== 'char' || codeOf(mapped.char) === undefined) return step(s, ctx)
  return answer(s, ctx, mapped.char === s.target, mapped.char)
}

function answer(s: TrainerState, ctx: Ctx, correct: boolean, answered: string): Step {
  const target = s.target!
  const mode = ctx.prefs.mode
  const outcome: Outcome = s.hintOpen ? 'hinted' : correct ? 'correct' : 'wrong'
  const { progress } = recordAnswer(ctx.progress, target, mode, outcome, ctx.today)
  const feedback: Feedback = s.hintOpen
    ? { kind: 'hinted', correct }
    : correct ? { kind: 'correct' } : { kind: 'wrong', expected: target, answered }
  const effects: Effect[] = [{ type: 'saveAnswer', char: target, mode, outcome }]
  if (!correct && canPlay(s, ctx.prefs)) effects.push({ type: 'play', text: target })
  if (!s.pausedByClaude) effects.push({ type: 'scheduleNext', ms: outcome === 'wrong' ? 1500 : 400 })
  return {
    state: { ...s, feedback, awaitingNext: true, notice: null },
    prefs: ctx.prefs,
    progress,
    effects,
    handled: true,
  }
}

/** The next card if a character still needs its introduction, else the next exercise. */
export function advance(s: TrainerState, ctx: Ctx): Step {
  const cleared = { ...s, typed: '', feedback: null, awaitingNext: false, pausedByClaude: false, notice: null }
  const p = ctx.progress
  if (p.introduced < p.unlocked) {
    const card = KOCH_ORDER.charAt(p.introduced)
    const effects: Effect[] = canPlay(s, ctx.prefs) ? [{ type: 'play', text: `${card} ${card} ${card}` }] : []
    return step({ ...cleared, screen: 'card', card, target: null }, ctx, effects)
  }
  const target = nextChar(p, s.recent, ctx.random)
  const recent = [...s.recent, target].slice(-2)
  const effects: Effect[] = canPlay(s, ctx.prefs) ? [{ type: 'play', text: target }] : []
  return step({ ...cleared, screen: 'exercise', card: null, target, recent }, ctx, effects)
}

/** The timer's move to the next exercise; does nothing while paused for Claude. */
export function autoAdvance(s: TrainerState, ctx: Ctx): Step {
  return s.awaitingNext && !s.pausedByClaude ? advance(s, ctx) : step(s, ctx)
}

/** Claude's session status changed. */
export function claudeChanged(
  s: TrainerState, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean, ctx: Ctx,
): Step {
  const claude: ClaudeStatus = status === 'idle' ? 'done' : status
  if (claude === 'busy') return step({ ...s, claude, pausedByClaude: false }, ctx)
  if (s.claude !== 'busy') return step({ ...s, claude }, ctx)
  const effects: Effect[] = paneFocused && canPlay(s, ctx.prefs) ? [{ type: 'play', text: 'OK' }] : []
  return step({ ...s, claude, pausedByClaude: true }, ctx, effects)
}

function changeSpeed(s: TrainerState, ctx: Ctx, delta: number): Step {
  const wpm = Math.min(MAX_WPM, Math.max(MIN_WPM, ctx.prefs.wpm + delta))
  if (wpm === ctx.prefs.wpm) return step(s, ctx)
  return { ...step(s, { ...ctx, prefs: { ...ctx.prefs, wpm } }), effects: [{ type: 'savePrefs' }] }
}

function toggleMode(s: TrainerState, ctx: Ctx): Step {
  const mode: Mode = ctx.prefs.mode === 'ear' ? 'silent' : 'ear'
  if (mode === 'ear' && !s.soundAvailable) return step({ ...s, notice: NOTICE_NO_SOUND }, ctx)
  const next = { ...s, typed: '', notice: null }
  return { ...step(next, { ...ctx, prefs: { ...ctx.prefs, mode } }), effects: [{ type: 'savePrefs' }] }
}

function replay(s: TrainerState, ctx: Ctx): Step {
  if (!canPlay(s, ctx.prefs)) return step(s, ctx)
  if (s.screen === 'card' && s.card) return step(s, ctx, [{ type: 'play', text: `${s.card} ${s.card} ${s.card}` }])
  if (s.screen === 'exercise' && s.target) return step(s, ctx, [{ type: 'play', text: s.target }])
  return step(s, ctx)
}
