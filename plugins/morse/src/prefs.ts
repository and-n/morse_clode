// Reading and writing the store, tolerant of corrupt or foreign values.

import { MAX_GROUP, newProgress, WINDOW, type Mode, type Progress, type Tally } from './course'
import { KOCH_ORDER } from './morse'
import { DEFAULT_PREFS, MAX_WPM, MIN_WPM, type Prefs } from './trainer'

export const PREFS_KEY = 'prefs'
export const PROGRESS_KEY = 'progress'
const VERSION = 1
const MAX_DAYS = 400

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const clampInt = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback

/**
 * The prefs to store after a change from `before` to `after`: the stored mode (the one last
 * switched to, in any session) stays unless this change is a switch of mode.
 */
export function prefsToStore(before: Prefs, after: Prefs, storedMode: Mode | undefined): Prefs {
  return after.mode !== before.mode ? after : { ...after, mode: storedMode ?? after.mode }
}

/** A value a newer version of the plugin stored: read as defaults, and never written over. */
export const isNewerVersion = (raw: unknown) => isObject(raw) && typeof raw.v === 'number' && raw.v > VERSION

/** Stored prefs of this version, clamped; anything else → defaults. */
export function loadPrefs(raw: unknown): Prefs {
  if (!isObject(raw) || raw.v !== VERSION) return { ...DEFAULT_PREFS }
  return {
    mode: raw.mode === 'silent' ? 'silent' : 'ear',
    wpm: clampInt(raw.wpm, MIN_WPM, MAX_WPM, DEFAULT_PREFS.wpm),
    autoOpen: typeof raw.autoOpen === 'boolean' ? raw.autoOpen : DEFAULT_PREFS.autoOpen,
    introSeen: typeof raw.introSeen === 'boolean' ? raw.introSeen : DEFAULT_PREFS.introSeen,
    // `ladder`, not the earlier opt-in `groups`, which stays ignored.
    ladder: typeof raw.ladder === 'boolean' ? raw.ladder : DEFAULT_PREFS.ladder,
  }
}

/** Stored progress of this version, clamped and cleaned; anything else → a new course. */
export function loadProgress(raw: unknown): Progress {
  if (!isObject(raw) || raw.v !== VERSION) return newProgress()
  const fresh = newProgress()
  const unlocked = clampInt(raw.unlocked, fresh.unlocked, KOCH_ORDER.length, fresh.unlocked)
  const readWindow = (value: unknown) => (Array.isArray(value) ? value : [])
    .filter((o): o is 'correct' | 'wrong' => o === 'correct' || o === 'wrong')
    .slice(-WINDOW)
  const practiceDays = [...new Set(
    (Array.isArray(raw.practiceDays) ? raw.practiceDays : [])
      .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)),
  )].sort().slice(-MAX_DAYS)
  return {
    unlocked,
    introduced: clampInt(raw.introduced, 0, unlocked, 0),
    window: readWindow(raw.window),
    // Stored before the two windows: both tracks go on from the one window there was.
    plainWindow: readWindow('plainWindow' in raw ? raw.plainWindow : raw.window),
    stats: loadStats(raw.stats),
    practiceDays,
    groupLength: clampInt(raw.groupLength, 1, MAX_GROUP, 1),
  }
}

function loadStats(raw: unknown): Progress['stats'] {
  if (!isObject(raw)) return {}
  const tally = (value: unknown): Tally => {
    const t = isObject(value) ? value : {}
    const count = (n: unknown) => clampInt(n, 0, Number.MAX_SAFE_INTEGER, 0)
    return { correct: count(t.correct), wrong: count(t.wrong), hinted: count(t.hinted) }
  }
  const stats: Progress['stats'] = {}
  for (const [char, entry] of Object.entries(raw)) {
    if (!KOCH_ORDER.includes(char) || char.length !== 1) continue
    const e = isObject(entry) ? entry : {}
    stats[char] = { ear: tally(e.ear), silent: tally(e.silent) }
  }
  return stats
}

export const savePrefsValue = (p: Prefs) => ({ v: VERSION, ...p })
export const saveProgressValue = (p: Progress) => ({ v: VERSION, ...p })
