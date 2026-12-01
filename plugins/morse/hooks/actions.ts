// Carries the trainer's steps out through the engine: session state, the store, sound and timers.
// Every function takes the engine interface `$`, so tests call them directly.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import { localDate, newProgress } from '../src/course'
import {
  isNewerVersion, loadPrefs, loadProgress, PREFS_KEY, PROGRESS_KEY, savePrefsValue, saveProgressValue,
} from '../src/prefs'
import {
  autoAdvance, claudeChanged, DEFAULT_PREFS, initialState, MAX_WPM, MIN_WPM, pressKey, setMode, soundLost,
  type Ctx, type Step,
} from '../src/trainer'
import { wavBase64 } from '../src/wav'
import type { MorseSession as Session } from '../types'

type Engine = EngineInterface

export const PANE_ID = 'morse'
export const PANE_TITLE = 'Morse'

function emptySession(): Session {
  const progress = newProgress()
  return {
    trainer: initialState(DEFAULT_PREFS, progress),
    prefs: { ...DEFAULT_PREFS },
    progress,
    autoOpenThisSession: true,
    paneOpen: false,
  }
}

// Change the shape tag whenever `Session` changes: a value an older version stored is then
// read as the initial value instead of being misread.
export const sessionAtom = atom({ plugin: 'morse', key: 'session' } as const, emptySession(), { shape: 'session-7' })

/** The session as the pane draws it. */
export function readSession($: Engine): Promise<Session> {
  return read($, sessionAtom)
}

// Per store key. The session's own value is the one to use while its write is on the way
// (`inFlight`) or after it failed (`failed`: retried at the next read). A value a newer plugin
// version stored is never written over (`newer`), nor one this session could not read (`unreadable`).
const inFlight: Record<string, number> = {}
const failed: Record<string, unknown> = {}
const newer: Record<string, boolean> = {}
const unreadable: Record<string, boolean> = {}

/**
 * The value stored at `key`, read with `load`, so a change another session saved is not written
 * over; `undefined` where the session's own value is to be used instead.
 */
async function fromStore<T>($: Engine, key: string, load: (raw: unknown) => T): Promise<T | undefined> {
  if (inFlight[key]) return undefined
  let raw: unknown
  try {
    raw = await $.store.get(key)
  } catch {
    unreadable[key] = true
    return undefined
  }
  unreadable[key] = false
  newer[key] = isNewerVersion(raw)
  if (newer[key]) return undefined
  if (key in failed) {
    await save($, key, failed[key])
    return undefined
  }
  return load(raw)
}

/** Writes `value` at `key`, unless a newer version owns it or it could not be read; a failed write is retried later. */
async function save($: Engine, key: string, value: unknown): Promise<void> {
  if (newer[key] || unreadable[key]) return
  inFlight[key] = (inFlight[key] ?? 0) + 1
  try {
    await $.store.set(key, value)
    delete failed[key]
  } catch {
    failed[key] = value
  } finally {
    inFlight[key] = (inFlight[key] ?? 1) - 1
  }
}

/** Reads prefs and progress from the store and starts the trainer. */
export async function loadSession($: Engine): Promise<void> {
  const prefs = await fromStore($, PREFS_KEY, loadPrefs)
  const progress = await fromStore($, PROGRESS_KEY, loadProgress)
  await update($, sessionAtom, s => {
    const p = prefs ?? s.prefs, q = progress ?? s.progress
    return { ...s, prefs: p, progress: q, trainer: initialState(p, q) }
  })
  // `$.audio.play` plays only on macOS; elsewhere it resolves silently, so say so up front.
  let platform: string | undefined
  try {
    platform = (await $.session.info()).platform
  } catch {
    platform = undefined
  }
  if (platform !== undefined && platform !== 'macos' && platform !== 'unknown') await soundUnavailable($)
}

/** What a step needs from outside the session: the clock, and — when read — the stored prefs and progress. */
type Moment = { prefs?: Session['prefs']; progress?: Session['progress']; today: string; now: number }

/**
 * The clock now; with `stored`, also prefs and progress as the store holds them, so a change in
 * one session never writes over what another session saved.
 */
async function moment($: Engine, stored = false): Promise<Moment> {
  const [prefs, progress, now] = await Promise.all([
    stored ? fromStore($, PREFS_KEY, loadPrefs) : undefined,
    stored ? fromStore($, PROGRESS_KEY, loadProgress) : undefined,
    $.clock.now(),
  ])
  return { prefs, progress, today: localDate(new Date(now)), now }
}

/**
 * Prefs as stored, but with this session's own mode: a mode arriving from another session would
 * skip `setMode`'s switch (an exercise built for the other mode, lost sound), so it waits for the
 * next start.
 */
const withOwnMode = (stored: Session['prefs'] | undefined, own: Session['prefs']) =>
  stored === undefined ? own : { ...stored, mode: own.mode }

/**
 * Runs a trainer step on the session as it stands when it is written, so an event that lands in
 * the meantime is not written over, then carries out the step's effects. A step that leaves a key
 * unhandled changes nothing.
 */
async function apply($: Engine, m: Moment, compute: (trainer: Session['trainer'], ctx: Ctx) => Step): Promise<Step | undefined> {
  const out: { step?: Step } = {}
  await update($, sessionAtom, s => {
    const prefs = withOwnMode(m.prefs, s.prefs)
    const ctx: Ctx = { prefs, progress: m.progress ?? s.progress, today: m.today, now: m.now, random: Math.random }
    const step = compute(s.trainer, ctx)
    out.step = step
    return step.handled ? { ...s, trainer: step.state, prefs: step.prefs, progress: step.progress } : s
  })
  const step = out.step
  if (step === undefined || !step.handled) return step
  // Sound and timers first: a store write that fails (lock timeout) must not leave the exercise
  // without its next step.
  for (const effect of step.effects) {
    if (effect.type === 'play') play($, effect.text, step.prefs.wpm)
    if (effect.type === 'scheduleNext') {
      const exercise = step.state.exercise
      $.clock.after(effect.ms, () => void onTimer($, exercise))
    }
  }
  if (step.effects.some(e => e.type === 'savePrefs')) await save($, PREFS_KEY, savePrefsValue(step.prefs))
  // The answer is already in step.progress; write it once.
  if (step.effects.some(e => e.type === 'saveAnswer' || e.type === 'saveProgress')) {
    await save($, PROGRESS_KEY, saveProgressValue(step.progress))
  }
  return step
}

/** A key pressed in the pane; returns whether the key was used. */
export async function handleKey($: Engine, key: { key: string }): Promise<boolean> {
  const step = await apply($, await moment($, true), (trainer, ctx) => pressKey(trainer, key, ctx))
  return step?.handled ?? false
}

/** Claude's session status changed. */
export async function handleClaude($: Engine, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean): Promise<void> {
  await apply($, await moment($), (trainer, ctx) => claudeChanged(trainer, status, paneFocused, ctx, currentClip !== undefined))
}

/** The timer after an answer to `exercise`: the next exercise, unless paused for Claude or already moved on. */
async function onTimer($: Engine, exercise: number): Promise<void> {
  const session = await read($, sessionAtom)
  if (!session.trainer.awaitingNext || session.trainer.exercise !== exercise) return
  const focused = (await $.ui.panes()).find(p => p.id === PANE_ID)?.isFocused ?? false
  await apply($, await moment($), (trainer, ctx) => autoAdvance(trainer, ctx, focused, exercise))
}

// The clip playing now, until it ends; a new clip stops it, since `$.audio.play` plays clips on
// top of each other.
let currentClip: AbortController | undefined

function play($: Engine, text: string, wpm: number): void {
  currentClip?.abort()
  const clip = new AbortController()
  currentClip = clip
  const ended = () => {
    if (currentClip === clip) currentClip = undefined
  }
  $.audio.play({ base64: wavBase64(text, wpm), mime: 'audio/wav' }, { signal: clip.signal })
    .then(ended, error => {
      ended()
      if (!clip.signal.aborted) throw error
    })
    .catch(() => soundUnavailable($))
    .catch(() => {}) // the session may be gone by the time a clip fails
}

/** No player (not macOS, or `afplay` failed): fall back to silent mode and say so. */
export async function soundUnavailable($: Engine): Promise<void> {
  await apply($, await moment($, true), (trainer, ctx) => soundLost(trainer, ctx))
}

export const STATUS_HINT = 'Morse: /morse'

/**
 * Claude's session status changed: update the trainer, and while Claude is busy either open the
 * pane (fullscreen only, never with focus, unless the person closed it this session or turned
 * auto-open off) or show how to open it in the status line.
 */
export async function followClaude(
  $: Engine, status: 'busy' | 'waiting' | 'idle', isFullscreen: boolean | undefined,
): Promise<void> {
  const mine = (await $.ui.panes()).find(p => p.id === PANE_ID)
  let session = await read($, sessionAtom)
  if (session.paneOpen && !mine) {
    // We never close the pane ourselves, so it was closed by the person.
    session = await update($, sessionAtom, s => ({ ...s, paneOpen: false, autoOpenThisSession: false }))
  }
  await handleClaude($, status, mine?.isFocused ?? false)

  if (status !== 'busy' || mine?.isPlaced) {
    $.ui.status(undefined)
    return
  }
  // As stored: `/morse auto off` in another session counts here too.
  const prefs = (await fromStore($, PREFS_KEY, loadPrefs)) ?? session.prefs
  if (!prefs.autoOpen) return
  if (!mine && isFullscreen === true && session.autoOpenThisSession) {
    const opened = await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
    await update($, sessionAtom, s => ({ ...s, paneOpen: true }))
    if (opened.isPlaced) {
      $.ui.status(undefined)
      return
    }
  }
  $.ui.status(STATUS_HINT)
}

/** The person closed the pane: no more auto-open in this session. */
export async function closedByPerson($: Engine): Promise<void> {
  await update($, sessionAtom, s => ({ ...s, paneOpen: false, autoOpenThisSession: false }))
}

/** Changes prefs as the store holds them (another session's changes stay), in the session and the store. */
async function setPrefs($: Engine, change: (p: Session['prefs']) => Session['prefs']): Promise<Session> {
  const stored = await fromStore($, PREFS_KEY, loadPrefs)
  const next = await update($, sessionAtom, s => ({ ...s, prefs: change(withOwnMode(stored, s.prefs)) }))
  await save($, PREFS_KEY, savePrefsValue(next.prefs))
  return next
}

const USAGE = 'Usage: /morse [help] [mode ear|silent] [speed 5–30] [groups on|off] [auto on|off] [reset]. How to practise: /morse help'

export const HELP = [
  'How to practise Morse code:',
  '1. Focus the Morse pane: Ctrl+X Tab, or click it. Until then your keys go to the chat. (/morse opens it.)',
  '2. Press Enter. Each new character starts with a card: listen, then press that character.',
  '3. By ear: a character plays — press its key. Space plays it again.',
  '   By ear, each lesson climbs: single characters, then pairs, threes, fours and fives. 18 of your last 20 right',
  '   move you up a step; after fives comes a new character. Type all the characters you heard; the last one',
  '   checks them, Enter checks early. /morse groups off keeps to single characters.',
  '   Silent: a character is shown — type its code with . (dot) and - (dash), then Enter. Backspace erases.',
  '4. Tab shows the codes of the lesson\'s characters; answers given with it open don\'t count.',
  '5. ↑ ↓ change the speed, ← → switch between by ear and silent, Esc goes back to the chat.',
  'Silent (or with groups off), a new character unlocks once 18 of your last 20 answers are right.',
].join('\n')

/** `/morse` and its subcommands; returns the text shown in the transcript. */
export async function runCommand($: Engine, args: string, isFullscreen: boolean): Promise<string> {
  const words = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const [verb, value] = words

  if (verb === undefined) {
    await update($, sessionAtom, s => ({ ...s, autoOpenThisSession: true }))
    const opened = await $.ui.open({ id: PANE_ID, title: PANE_TITLE, focus: true })
    await update($, sessionAtom, s => ({ ...s, paneOpen: opened.isPlaced }))
    return opened.isPlaced
      ? 'Morse pane opened. Esc returns to the chat.'
      : `Morse pane could not open${isFullscreen ? '' : ' here'}.`
  }
  if (verb === 'help' && words.length === 1) return HELP
  if (verb === 'mode' && (value === 'ear' || value === 'silent') && words.length === 2) {
    const session = await read($, sessionAtom)
    if (value === 'ear' && !session.trainer.soundAvailable) return 'Sound is unavailable here; staying in silent mode.'
    await apply($, await moment($, true), (trainer, ctx) => setMode(trainer, ctx, value))
    return value === 'ear' ? 'Mode: by ear.' : 'Mode: silent.'
  }
  if (verb === 'speed' && words.length === 2) {
    const wpm = Number(value)
    if (!Number.isInteger(wpm) || wpm < MIN_WPM || wpm > MAX_WPM) {
      return `Speed must be a whole number from ${MIN_WPM}–${MAX_WPM} WPM.`
    }
    await setPrefs($, p => ({ ...p, wpm }))
    return `Speed: ${wpm} WPM.`
  }
  if (verb === 'groups' && (value === 'on' || value === 'off') && words.length === 2) {
    await setPrefs($, p => ({ ...p, ladder: value === 'on' }))
    return value === 'on'
      ? 'Groups on: by ear, each lesson climbs from single characters to pairs, threes… up to five.'
      : 'Groups off: by ear stays on single characters; 18 of your last 20 right open the next character.'
  }
  if (verb === 'auto' && (value === 'on' || value === 'off') && words.length === 2) {
    await setPrefs($, p => ({ ...p, autoOpen: value === 'on' }))
    return value === 'on' ? 'The pane opens by itself while Claude works.' : 'The pane no longer opens by itself.'
  }
  if (verb === 'reset' && words.length === 1) {
    return 'This erases your Morse progress. Run /morse reset confirm to proceed.'
  }
  if (verb === 'reset' && value === 'confirm' && words.length === 2) {
    await fromStore($, PROGRESS_KEY, loadProgress) // notices a store a newer version wrote: that one is left alone
    const progress = newProgress()
    await update($, sessionAtom, s => ({ ...s, progress, trainer: initialState(s.prefs, progress) }))
    await save($, PROGRESS_KEY, saveProgressValue(progress))
    return newer[PROGRESS_KEY]
      ? 'Morse progress reset in this session only: the stored progress belongs to a newer version of the plugin.'
      : 'Morse progress reset.'
  }
  return USAGE
}
