// Carries the trainer's steps out through the engine: session state, the store, sound and timers.
// Every function takes the engine interface `$`, so tests call them directly.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import { localDate, newProgress } from '../src/course'
import {
  loadPrefs, loadProgress, PREFS_KEY, PROGRESS_KEY, savePrefsValue, saveProgressValue,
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
export const sessionAtom = atom({ plugin: 'morse', key: 'session' } as const, emptySession(), { shape: 'session-6' })

/** The session as the pane draws it. */
export function readSession($: Engine): Promise<Session> {
  return read($, sessionAtom)
}

/** Reads prefs and progress from the store and starts the trainer. */
export async function loadSession($: Engine): Promise<void> {
  const prefs = loadPrefs(await $.store.get(PREFS_KEY))
  const progress = loadProgress(await $.store.get(PROGRESS_KEY))
  await update($, sessionAtom, s => ({ ...s, prefs, progress, trainer: initialState(prefs, progress) }))
  // `$.audio.play` plays only on macOS; elsewhere it resolves silently, so say so up front.
  let platform: string | undefined
  try {
    platform = (await $.session.info()).platform
  } catch {
    platform = undefined
  }
  if (platform !== undefined && platform !== 'macos' && platform !== 'unknown') await soundUnavailable($)
}

async function context($: Engine, session: Session, freshProgress = false): Promise<Ctx> {
  const progress = freshProgress ? loadProgress(await $.store.get(PROGRESS_KEY)) : session.progress
  const now = await $.clock.now()
  return { prefs: session.prefs, progress, today: localDate(new Date(now)), now, random: Math.random }
}

/**
 * A key pressed in the pane. Progress is re-read from the store first, so practising in one
 * session never writes over what another session already saved. Returns whether the key was used.
 */
export async function handleKey($: Engine, key: { key: string }): Promise<boolean> {
  const session = await read($, sessionAtom)
  const step = pressKey(session.trainer, key, await context($, session, true))
  if (!step.handled) return false
  await applyStep($, step)
  return true
}

/** Claude's session status changed. */
export async function handleClaude($: Engine, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean): Promise<void> {
  const session = await read($, sessionAtom)
  await applyStep($, claudeChanged(session.trainer, status, paneFocused, await context($, session), currentClip !== undefined))
}

/** The timer after an answer to `exercise`: the next exercise, unless paused for Claude or already moved on. */
async function onTimer($: Engine, exercise: number): Promise<void> {
  const session = await read($, sessionAtom)
  if (!session.trainer.awaitingNext || session.trainer.exercise !== exercise) return
  const focused = (await $.ui.panes()).find(p => p.id === PANE_ID)?.isFocused ?? false
  await applyStep($, autoAdvance(session.trainer, await context($, session), focused, exercise))
}

/** Writes the step into the session and carries out its effects. */
export async function applyStep($: Engine, step: Step): Promise<void> {
  await update($, sessionAtom, s => ({ ...s, trainer: step.state, prefs: step.prefs, progress: step.progress }))
  // Sound and timers first: a store write that fails (lock timeout) must not leave the exercise
  // without its next step.
  for (const effect of step.effects) {
    if (effect.type === 'play') play($, effect.text, step.prefs.wpm)
    if (effect.type === 'scheduleNext') {
      const exercise = step.state.exercise
      $.clock.after(effect.ms, () => void onTimer($, exercise))
    }
  }
  const savePrefs = step.effects.some(e => e.type === 'savePrefs')
  // The answer is already in step.progress; write it once.
  const saveProgress = step.effects.some(e => e.type === 'saveAnswer' || e.type === 'saveProgress')
  try {
    if (savePrefs) await $.store.set(PREFS_KEY, savePrefsValue(step.prefs))
    if (saveProgress) await $.store.set(PROGRESS_KEY, saveProgressValue(step.progress))
  } catch {
    // Kept in the session; the next successful write stores it.
  }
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
  const session = await read($, sessionAtom)
  await applyStep($, soundLost(session.trainer, await context($, session)))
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
  if (!session.prefs.autoOpen) return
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

async function setPrefs($: Engine, change: (p: Session['prefs']) => Session['prefs']): Promise<Session> {
  const next = await update($, sessionAtom, s => ({ ...s, prefs: change(s.prefs) }))
  await $.store.set(PREFS_KEY, savePrefsValue(next.prefs))
  return next
}

const USAGE = 'Usage: /morse [help] [mode ear|silent] [speed 5–30] [groups on|off] [auto on|off] [reset]. How to practise: /morse help'

export const HELP = [
  'How to practise Morse code:',
  '1. Focus the Morse pane: Ctrl+X Tab, or click it. Until then your keys go to the chat. (/morse opens it.)',
  '2. Press Enter. Each new character starts with a card: listen, then press that character.',
  '3. By ear: a character plays — press its key. Space plays it again.',
  '   By ear, each lesson climbs: single characters, then pairs, threes, fours and fives. 18 of your last 20 right',
  '   moves you up a step; after fives comes a new character. Type all the characters you heard; the last one',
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
    await applyStep($, setMode(session.trainer, await context($, session), value))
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
    const progress = newProgress()
    await update($, sessionAtom, s => ({ ...s, progress, trainer: initialState(s.prefs, progress) }))
    await $.store.set(PROGRESS_KEY, saveProgressValue(progress))
    return 'Morse progress reset.'
  }
  return USAGE
}
