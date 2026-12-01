// The Koch course: which characters are unlocked, per-character tallies, and practice days.

import { KOCH_ORDER } from './morse'

export type Mode = 'ear' | 'silent'
export type Outcome = 'correct' | 'wrong' | 'hinted'
export type Tally = { correct: number; wrong: number; hinted: number }

export type Progress = {
  /** How many characters of `KOCH_ORDER` are unlocked. */
  unlocked: number
  /** How many unlocked characters have had their introduction card. */
  introduced: number
  /**
   * The last unhinted answers on the ladder track (by ear, with sound, groups on), oldest first, at
   * most `WINDOW`. Each track has its own window, so switching modes neither skips steps nor costs answers.
   */
  window: ('correct' | 'wrong')[]
  /** The same for the plain track: silent mode, or groups off. */
  plainWindow: ('correct' | 'wrong')[]
  stats: Record<string, { ear: Tally; silent: Tally }>
  /** Local dates (`YYYY-MM-DD`) with at least one answer, sorted. */
  practiceDays: string[]
  /** The lesson's step on the group ladder: how many characters an exercise by ear plays (1–5). */
  groupLength: number
}

export const WINDOW = 20
export const PASS_CORRECT = 18
export const START_UNLOCKED = 2
/** The top of the group ladder: groups of five, as in the classic Koch drill. */
export const MAX_GROUP = 5

/** A step of the ladder by name: singles, pairs, groups of 3… */
export const stepName = (length: number) => (length === 1 ? 'singles' : length === 2 ? 'pairs' : `groups of ${length}`)
const MAX_DAYS = 400

export function newProgress(): Progress {
  return { unlocked: START_UNLOCKED, introduced: 0, window: [], plainWindow: [], stats: {}, practiceDays: [], groupLength: 1 }
}

export function lessonChars(p: Progress): string[] {
  return [...KOCH_ORDER.slice(0, p.unlocked)]
}

export function newestChar(p: Progress): string {
  return KOCH_ORDER.charAt(p.unlocked - 1)
}

const emptyTally = (): Tally => ({ correct: 0, wrong: 0, hinted: 0 })

/**
 * Records one answer. Hinted answers only count in the tallies; others enter their track's window
 * (`ladder`: by ear, groups on; otherwise the plain track). A full window with at least 18 correct
 * starts afresh and, on the ladder, raises the group length until fives; otherwise, or after
 * fives, it unlocks the next character, clears both windows, and the ladder starts again from
 * single characters.
 */
export function recordAnswer(
  p: Progress, char: string, mode: Mode, outcome: Outcome, today: string, ladder = false,
): { progress: Progress; unlocked?: string } {
  const entry = p.stats[char] ?? { ear: emptyTally(), silent: emptyTally() }
  const tally = { ...entry[mode], [outcome]: entry[mode][outcome] + 1 }
  const stats = { ...p.stats, [char]: { ...entry, [mode]: tally } }
  const practiceDays = [...new Set([...p.practiceDays, today])].sort().slice(-MAX_DAYS)
  let next: Progress = { ...p, stats, practiceDays }
  if (outcome === 'hinted') return { progress: next }

  const window = [...trackWindow(p, ladder), outcome].slice(-WINDOW)
  next = ladder ? { ...next, window } : { ...next, plainWindow: window }
  if (!qualifies(window)) return { progress: next }
  if (ladder && p.groupLength < MAX_GROUP) return { progress: { ...next, groupLength: p.groupLength + 1, window: [] } }
  if (p.unlocked < KOCH_ORDER.length) {
    next = { ...next, unlocked: p.unlocked + 1, window: [], plainWindow: [], groupLength: 1 }
    return { progress: next, unlocked: KOCH_ORDER.charAt(p.unlocked) }
  }
  return { progress: next }
}

function qualifies(window: ('correct' | 'wrong')[]): boolean {
  return window.length >= WINDOW && window.filter(o => o === 'correct').length >= PASS_CORRECT
}

const trackWindow = (p: Progress, ladder: boolean) => (ladder ? p.window : p.plainWindow)

/** Share of correct answers in the track's window, or `null` while it is empty. */
export function windowAccuracy(p: Progress, ladder = false): number | null {
  const window = trackWindow(p, ladder)
  if (window.length === 0) return null
  return window.filter(o => o === 'correct').length / window.length
}

/**
 * The fewest further correct answers to the next step of the ladder, or to the next character
 * (0 once nothing is left: every character unlocked, and on the `ladder` at fives).
 */
export function answersToUnlock(p: Progress, ladder = false): number {
  const climbing = ladder && p.groupLength < MAX_GROUP
  if (!climbing && p.unlocked >= KOCH_ORDER.length) return 0
  for (let k = 0; k <= WINDOW; k++) {
    const window = [...trackWindow(p, ladder), ...Array<'correct'>(k).fill('correct')].slice(-WINDOW)
    if (qualifies(window)) return k
  }
  return WINDOW
}

/**
 * What the next goal is and how far: `N to the next step` on the ladder below fives, `N to the next
 * character`, or `all characters unlocked`. At least 1: a window already full enough moves on with
 * the next answer.
 */
export function nextGoal(p: Progress, ladder: boolean): string {
  const left = Math.max(1, answersToUnlock(p, ladder))
  if (ladder && p.groupLength < MAX_GROUP) return `${left} to the next step`
  return p.unlocked >= KOCH_ORDER.length ? 'all characters unlocked' : `${left} to the next character`
}

/** Consecutive practice days ending today, or yesterday when today has none yet. */
export function streakDays(p: Progress, today: string): number {
  const days = new Set(p.practiceDays)
  let day = days.has(today) ? today : previousDay(today)
  let count = 0
  while (days.has(day)) {
    count++
    day = previousDay(day)
  }
  return count
}

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/** The local calendar date as `YYYY-MM-DD`. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
