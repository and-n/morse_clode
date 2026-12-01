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
  /** The lesson's last unhinted answers, oldest first, at most `WINDOW`. */
  window: ('correct' | 'wrong')[]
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
  return { unlocked: START_UNLOCKED, introduced: 0, window: [], stats: {}, practiceDays: [], groupLength: 1 }
}

export function lessonChars(p: Progress): string[] {
  return [...KOCH_ORDER.slice(0, p.unlocked)]
}

export function newestChar(p: Progress): string {
  return KOCH_ORDER.charAt(p.unlocked - 1)
}

const emptyTally = (): Tally => ({ correct: 0, wrong: 0, hinted: 0 })

/**
 * Records one answer. Hinted answers only count in the tallies; others enter the window. A full
 * window with at least 18 correct starts a fresh window and, on the `ladder` (by ear, groups on),
 * raises the group length until fives; otherwise, or after fives, it unlocks the next character
 * and the ladder starts again from single characters.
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

  const window = [...p.window, outcome].slice(-WINDOW)
  next = { ...next, window }
  if (!qualifies(window)) return { progress: next }
  if (ladder && p.groupLength < MAX_GROUP) return { progress: { ...next, groupLength: p.groupLength + 1, window: [] } }
  if (p.unlocked < KOCH_ORDER.length) {
    next = { ...next, unlocked: p.unlocked + 1, window: [], groupLength: 1 }
    return { progress: next, unlocked: KOCH_ORDER.charAt(p.unlocked) }
  }
  return { progress: next }
}

function qualifies(window: ('correct' | 'wrong')[]): boolean {
  return window.length >= WINDOW && window.filter(o => o === 'correct').length >= PASS_CORRECT
}

/** Share of correct answers in the window, or `null` while it is empty. */
export function windowAccuracy(p: Progress): number | null {
  if (p.window.length === 0) return null
  return p.window.filter(o => o === 'correct').length / p.window.length
}

/**
 * The fewest further correct answers to the next step of the ladder, or to the next character
 * (0 once nothing is left: every character unlocked, and on the `ladder` at fives).
 */
export function answersToUnlock(p: Progress, ladder = false): number {
  const climbing = ladder && p.groupLength < MAX_GROUP
  if (!climbing && p.unlocked >= KOCH_ORDER.length) return 0
  for (let k = 0; k <= WINDOW; k++) {
    const window = [...p.window, ...Array<'correct'>(k).fill('correct')].slice(-WINDOW)
    if (qualifies(window)) return k
  }
  return WINDOW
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
