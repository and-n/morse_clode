// Carries the trainer's steps out through the engine: session state, the store, sound and timers.
// Every function takes the engine interface `$`, so tests call them directly.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import { localDate, newProgress } from '../src/course'
import {
  loadPrefs, loadProgress, PREFS_KEY, PROGRESS_KEY, savePrefsValue, saveProgressValue,
} from '../src/prefs'
import {
  autoAdvance, claudeChanged, DEFAULT_PREFS, initialState, MAX_WPM, MIN_WPM, pressKey,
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
export const sessionAtom = atom({ plugin: 'morse', key: 'session' } as const, emptySession(), { shape: 'session-1' })

/** Reads prefs and progress from the store and starts the trainer. */
export async function loadSession($: Engine): Promise<void> {
  const prefs = loadPrefs(await $.store.get(PREFS_KEY))
  const progress = loadProgress(await $.store.get(PROGRESS_KEY))
  await update($, sessionAtom, s => ({ ...s, prefs, progress, trainer: initialState(prefs, progress) }))
}

async function context($: Engine, session: Session, freshProgress = false): Promise<Ctx> {
  const progress = freshProgress ? loadProgress(await $.store.get(PROGRESS_KEY)) : session.progress
  return { prefs: session.prefs, progress, today: localDate(new Date(await $.clock.now())), random: Math.random }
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
  await applyStep($, claudeChanged(session.trainer, status, paneFocused, await context($, session)))
}

/** The timer after an answer: the next exercise, unless paused for Claude. */
async function onTimer($: Engine): Promise<void> {
  const session = await read($, sessionAtom)
  if (!session.trainer.awaitingNext) return
  await applyStep($, autoAdvance(session.trainer, await context($, session)))
}

/** Writes the step into the session and carries out its effects. */
export async function applyStep($: Engine, step: Step): Promise<void> {
  await update($, sessionAtom, s => ({ ...s, trainer: step.state, prefs: step.prefs, progress: step.progress }))
  let progressSaved = false
  for (const effect of step.effects) {
    switch (effect.type) {
      case 'play':
        play($, effect.text, step.prefs.wpm)
        break
      case 'savePrefs':
        await $.store.set(PREFS_KEY, savePrefsValue(step.prefs))
        break
      case 'saveAnswer':
      case 'saveProgress':
        // The answer is already in step.progress; write it once.
        if (!progressSaved) await $.store.set(PROGRESS_KEY, saveProgressValue(step.progress))
        progressSaved = true
        break
      case 'scheduleNext':
        $.clock.after(effect.ms, () => void onTimer($))
        break
    }
  }
}

function play($: Engine, text: string, wpm: number): void {
  $.audio.play({ base64: wavBase64(text, wpm), mime: 'audio/wav' }).catch(() => {})
}

async function setPrefs($: Engine, change: (p: Session['prefs']) => Session['prefs']): Promise<Session> {
  const next = await update($, sessionAtom, s => ({ ...s, prefs: change(s.prefs) }))
  await $.store.set(PREFS_KEY, savePrefsValue(next.prefs))
  return next
}

const USAGE = 'Usage: /morse [mode ear|silent] [speed 5–30] [auto on|off] [reset]'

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
  if (verb === 'mode' && (value === 'ear' || value === 'silent') && words.length === 2) {
    const session = await read($, sessionAtom)
    if (value === 'ear' && !session.trainer.soundAvailable) return 'Sound is unavailable here; staying in silent mode.'
    await setPrefs($, p => ({ ...p, mode: value }))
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
