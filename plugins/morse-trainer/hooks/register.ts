// The plugin's hooks, and the trainer's steps carried out through the engine: session state, the
// store, sound and timers. Every function that takes the engine interface `$` lives in this file,
// beside the hooks: the plugin directory accepts `$` passed only to a function of the same file.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
import { localDate, newProgress } from '../src/course'
import {
  isNewerVersion, loadPrefs, loadProgress, prefsToStore, PREFS_KEY, PROGRESS_KEY, savePrefsValue, saveProgressValue,
} from '../src/prefs'
import {
  autoAdvance, claudeChanged, DEFAULT_PREFS, initialState, MAX_WPM, MIN_WPM, passesThrough, pressKey, setMode,
  soundLost, type Ctx, type Step,
} from '../src/trainer'
import { wavBase64 } from '../src/wav'
import { drawPane } from './pane'
import type { MorseSession as Session } from '../types'

type Engine = EngineInterface

const PANE_ID = 'morse'
const PANE_TITLE = 'Morse'

function emptySession(): Session {
  const progress = newProgress()
  return {
    trainer: initialState(DEFAULT_PREFS, progress),
    prefs: { ...DEFAULT_PREFS },
    progress,
    autoOpenThisSession: true,
    paneOpen: false,
    pending: { prefs: null, progress: null },
  }
}

// Change the shape tag whenever `Session` changes: a value an older version stored is then
// read as the initial value instead of being misread.
const sessionAtom = atom({ plugin: 'morse-trainer', key: 'session' } as const, emptySession(), { shape: 'session-8' })

/** The session as the pane draws it. */
function readSession($: Engine): Promise<Session> {
  return read($, sessionAtom)
}

type StoreKey = typeof PREFS_KEY | typeof PROGRESS_KEY
type Stored = Session['prefs'] | Session['progress']

// The store, which sessions share. Per key, in this copy of the code (a hot reload starts afresh):
// - `latest`: the latest value this session staged and has not stored yet. While there is one,
//   the session's own value is the one to use. One writer per key (`flush`) stores the latest such
//   value, so writes never land out of order; after a failure it tries again at the next read or
//   change, in the background. The session atom keeps a copy (`pending`) for a hot reload.
// - Nothing is written unless the session's value was taken from the store here (`synced`: so a
//   session that started on defaults never writes them over the person's), nor over a value a
//   newer plugin version wrote (`newer`). `known`: a read of the key succeeded here.
// - `writes` counts the writes started, so a value read before one of them is not used after it
//   (`current`).
// Kept in module memory, not read back from the atom: one dispatch's reads of `$.state` all see
// the moment it started.
const known: Partial<Record<StoreKey, boolean>> = {}
const synced: Partial<Record<StoreKey, boolean>> = {}
const newer: Partial<Record<StoreKey, boolean>> = {}
const writes: Partial<Record<StoreKey, number>> = {}
const latest: Partial<Record<StoreKey, { value: Stored }>> = {}
const flushing: Partial<Record<StoreKey, Promise<void>>> = {}
/** The mode the store held when last read or written: kept by a pref change that cannot read it now. */
let storedMode: Session['prefs']['mode'] | undefined

const writable = (key: StoreKey) => synced[key] === true && newer[key] !== true
const pendingOf = (s: Session, key: StoreKey): Stored | null => (key === PREFS_KEY ? s.pending.prefs : s.pending.progress)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The session with `value` waiting to be stored at `key` (where this session may write it). */
function staged(s: Session, key: StoreKey, value: Stored | null): Session {
  if (value !== null && !writable(key)) return s
  const pending = key === PREFS_KEY
    ? { ...s.pending, prefs: value as Session['prefs'] | null }
    : { ...s.pending, progress: value as Session['progress'] | null }
  return { ...s, pending }
}

/** After an update staged `value` at `key`: stores it, in the background unless awaited. */
function store($: Engine, key: StoreKey, value: Stored): Promise<void> {
  if (!writable(key)) return Promise.resolve()
  latest[key] = { value }
  return flush($, key)
}

/** ' (not saved: why)' where a change to `key` stays in this session; '' where it is stored. */
function notSaved(key: StoreKey): string {
  if (newer[key]) return ' (not saved: the store belongs to a newer version of the plugin)'
  if (!synced[key]) return ' (not saved: the store could not be read)'
  if (latest[key]) return ' (not saved yet: the store was busy; it is tried again)'
  return ''
}

/**
 * The value stored at `key`, read with `load`, so a change another session saved is not written
 * over; `undefined` where the session's own value is to be used instead.
 */
async function fromStore<T>($: Engine, key: StoreKey, load: (raw: unknown) => T): Promise<T | undefined> {
  const at = writes[key] ?? 0
  const busy = latest[key] !== undefined
  let raw: unknown
  try {
    raw = await $.store.get(key)
  } catch {
    if (latest[key]) void flush($, key)
    return undefined
  }
  known[key] = true
  newer[key] = isNewerVersion(raw)
  if (newer[key]) return undefined
  // A read that overlapped a write of this session may hold what that write replaced.
  if (busy || latest[key] || (writes[key] ?? 0) !== at) {
    if (latest[key]) void flush($, key)
    return undefined
  }
  if (key === PREFS_KEY) storedMode = loadPrefs(raw).mode
  return load(raw)
}

/** One writer per key: waits for the one at work, then stores whatever is still to be stored. */
async function flush($: Engine, key: StoreKey): Promise<void> {
  while (flushing[key]) await flushing[key]
  if (!latest[key]) return
  const run = writeLatest($, key).catch(() => undefined)
  flushing[key] = run
  try {
    await run
  } finally {
    if (flushing[key] === run) flushing[key] = undefined
  }
}

async function writeLatest($: Engine, key: StoreKey): Promise<void> {
  for (;;) {
    const entry = latest[key]
    if (entry === undefined || !writable(key)) return
    writes[key] = (writes[key] ?? 0) + 1
    try {
      await $.store.set(key, key === PREFS_KEY ? savePrefsValue(entry.value as Session['prefs']) : saveProgressValue(entry.value as Session['progress']))
    } catch {
      return // still to be stored: tried again at the next read or change
    }
    if (key === PREFS_KEY) storedMode = (entry.value as Session['prefs']).mode
    if (latest[key] !== entry) continue // a newer value came meanwhile: store that one too
    latest[key] = undefined
    await update($, sessionAtom, s => (same(pendingOf(s, key), entry.value) ? staged(s, key, null) : s))
    return
  }
}

/** Reads prefs and progress from the store and starts the trainer. */
async function loadSession($: Engine): Promise<void> {
  // A value an earlier copy of this code left unstored (a hot reload keeps the session) still wins;
  // it is stored once a read of the store succeeds here.
  const before = await read($, sessionAtom)
  for (const key of [PREFS_KEY, PROGRESS_KEY] as const) {
    const value = pendingOf(before, key)
    if (value !== null) latest[key] = { value }
  }
  const [prefs, progress] = await Promise.all([fromStore($, PREFS_KEY, loadPrefs), fromStore($, PROGRESS_KEY, loadProgress)])
  // Taken from the store, or ahead of it with a restored value to store.
  if (prefs !== undefined || (latest.prefs && known.prefs)) synced.prefs = true
  if (progress !== undefined || (latest.progress && known.progress)) synced.progress = true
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

/**
 * What a step needs from outside the session: the clock and — when read — the stored prefs and
 * progress, with the count of this session's writes when the reads began.
 */
type Moment = {
  prefs?: Session['prefs']; progress?: Session['progress']; today: string; now: number
  writesAt: Record<StoreKey, number>
}

/**
 * The clock now; with `stored`, also prefs and progress as the store holds them, so a change in
 * one session never writes over what another session saved.
 */
async function moment($: Engine, stored = false): Promise<Moment> {
  const writesAt = { prefs: writes.prefs ?? 0, progress: writes.progress ?? 0 }
  const [prefs, progress, now] = await Promise.all([
    stored ? fromStore($, PREFS_KEY, loadPrefs) : undefined,
    stored ? fromStore($, PROGRESS_KEY, loadProgress) : undefined,
    $.clock.now(),
  ])
  return { prefs, progress, today: localDate(new Date(now)), now, writesAt }
}

/** A stored value read at `at` that is still the one to use: no write of this session started since, and none waits. */
const current = <T>(value: T | undefined, key: StoreKey, at: number): T | undefined =>
  latest[key] === undefined && (writes[key] ?? 0) === at ? value : undefined

/** The stored mode to keep on a pref change: as read, as about to be stored, or as last seen. */
const keptMode = (readPrefs: Session['prefs'] | undefined) =>
  (readPrefs ?? (latest.prefs?.value as Session['prefs'] | undefined))?.mode ?? storedMode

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
async function apply(
  $: Engine, m: Moment, compute: (trainer: Session['trainer'], ctx: Ctx) => Step,
): Promise<{ step: Step; stored: Promise<void> } | undefined> {
  const out: { step?: Step; prefs?: Session['prefs']; progress?: Session['progress'] } = {}
  await update($, sessionAtom, s => {
    const storedPrefs = current(m.prefs, PREFS_KEY, m.writesAt.prefs)
    const storedProgress = current(m.progress, PROGRESS_KEY, m.writesAt.progress)
    if (storedPrefs !== undefined) synced.prefs = true
    if (storedProgress !== undefined) synced.progress = true
    const prefs = withOwnMode(storedPrefs, s.prefs)
    const progress = storedProgress ?? s.progress
    const step = compute(s.trainer, { prefs, progress, today: m.today, now: m.now, random: Math.random })
    out.step = step
    out.prefs = out.progress = undefined
    if (!step.handled) return s
    let next: Session = { ...s, trainer: step.state, prefs: step.prefs, progress: step.progress }
    if (step.effects.some(e => e.type === 'savePrefs') && writable(PREFS_KEY)) {
      out.prefs = prefsToStore(s.prefs, step.prefs, keptMode(storedPrefs))
      next = staged(next, PREFS_KEY, out.prefs)
    }
    // The answer is already in step.progress; store it once.
    if (step.effects.some(e => e.type === 'saveAnswer' || e.type === 'saveProgress') && writable(PROGRESS_KEY)) {
      out.progress = step.progress
      next = staged(next, PROGRESS_KEY, out.progress)
    }
    return next
  })
  const step = out.step
  if (step === undefined) return undefined
  if (!step.handled) return { step, stored: Promise.resolve() }
  // Sound and timers first: a store write that fails (lock timeout) must not leave the exercise
  // without its next step.
  for (const effect of step.effects) {
    if (effect.type === 'play') play($, effect.text, step.prefs.wpm)
    if (effect.type === 'scheduleNext') {
      const exercise = step.state.exercise
      $.clock.after(effect.ms, () => void onTimer($, exercise))
    }
  }
  const stored = Promise.all([
    out.prefs && store($, PREFS_KEY, out.prefs),
    out.progress && store($, PROGRESS_KEY, out.progress),
  ]).then(() => undefined)
  return { step, stored }
}

/** A key pressed in the pane; returns whether the key was used. Its store write goes on in the background. */
async function handleKey($: Engine, key: { key: string }): Promise<boolean> {
  const applied = await apply($, await moment($, true), (trainer, ctx) => pressKey(trainer, key, ctx))
  return applied?.step.handled ?? false
}

/** Claude's session status changed. */
async function handleClaude($: Engine, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean): Promise<void> {
  await apply($, await moment($), (trainer, ctx) => claudeChanged(trainer, status, paneFocused, ctx, currentClip !== undefined))
}

/** The timer after an answer to `exercise`: the next exercise, unless paused for Claude or already moved on. */
async function onTimer($: Engine, exercise: number): Promise<void> {
  // No precheck on a read of the session: `autoAdvance` decides on the state as it is written.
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
async function soundUnavailable($: Engine): Promise<void> {
  await (await apply($, await moment($, true), (trainer, ctx) => soundLost(trainer, ctx)))?.stored
}

const STATUS_HINT = 'Morse: /morse'

/**
 * Claude's session status changed: update the trainer, and while Claude is busy either open the
 * pane (fullscreen only, never with focus, unless the person closed it this session or turned
 * auto-open off) or show how to open it in the status line.
 */
async function followClaude(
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
  const prefs = (await fromStore($, PREFS_KEY, loadPrefs)) ?? (latest.prefs?.value as Session['prefs'] | undefined) ?? session.prefs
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
async function closedByPerson($: Engine): Promise<void> {
  await update($, sessionAtom, s => ({ ...s, paneOpen: false, autoOpenThisSession: false }))
}

/**
 * Changes prefs as the store holds them (another session's changes stay), in the session and the
 * store; the stored mode stays the one last switched to.
 */
async function setPrefs(
  $: Engine, change: (p: Session['prefs']) => Session['prefs'], chosenMode?: Session['prefs']['mode'],
): Promise<Session> {
  const at = writes.prefs ?? 0
  const stored = await fromStore($, PREFS_KEY, loadPrefs)
  const out: { value?: Session['prefs'] } = {}
  const next = await update($, sessionAtom, s => {
    const fresh = current(stored, PREFS_KEY, at)
    if (fresh !== undefined) synced.prefs = true
    const prefs = change(withOwnMode(fresh, s.prefs))
    out.value = undefined
    if (!writable(PREFS_KEY)) return { ...s, prefs }
    out.value = chosenMode === undefined ? prefsToStore(s.prefs, prefs, keptMode(fresh)) : { ...prefs, mode: chosenMode }
    return staged({ ...s, prefs }, PREFS_KEY, out.value)
  })
  if (out.value) await store($, PREFS_KEY, out.value)
  return next
}

const USAGE = 'Usage: /morse [help] [mode ear|silent] [speed 5–30] [groups on|off] [auto on|off] [reset]. How to practise: /morse help'

const HELP = [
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
async function runCommand($: Engine, args: string, isFullscreen: boolean): Promise<string> {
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
    const applied = await apply($, await moment($, true), (trainer, ctx) => setMode(trainer, ctx, value))
    await applied?.stored
    // Asked for the mode this session already has: still the person's choice, so it is stored.
    if (applied && !applied.step.effects.some(e => e.type === 'savePrefs')) await setPrefs($, p => p, value)
    return `Mode: ${value === 'ear' ? 'by ear' : 'silent'}${notSaved(PREFS_KEY)}.`
  }
  if (verb === 'speed' && words.length === 2) {
    const wpm = Number(value)
    if (!Number.isInteger(wpm) || wpm < MIN_WPM || wpm > MAX_WPM) {
      return `Speed must be a whole number from ${MIN_WPM}–${MAX_WPM} WPM.`
    }
    await setPrefs($, p => ({ ...p, wpm }))
    return `Speed: ${wpm} WPM${notSaved(PREFS_KEY)}.`
  }
  if (verb === 'groups' && (value === 'on' || value === 'off') && words.length === 2) {
    await setPrefs($, p => ({ ...p, ladder: value === 'on' }))
    return (value === 'on'
      ? 'Groups on: by ear, each lesson climbs from single characters to pairs, threes… up to five'
      : 'Groups off: by ear stays on single characters; 18 of your last 20 right open the next character') + `${notSaved(PREFS_KEY)}.`
  }
  if (verb === 'auto' && (value === 'on' || value === 'off') && words.length === 2) {
    await setPrefs($, p => ({ ...p, autoOpen: value === 'on' }))
    return (value === 'on' ? 'The pane opens by itself while Claude works' : 'The pane no longer opens by itself') + `${notSaved(PREFS_KEY)}.`
  }
  if (verb === 'reset' && words.length === 1) {
    return 'This erases your Morse progress. Run /morse reset confirm to proceed.'
  }
  if (verb === 'reset' && value === 'confirm' && words.length === 2) {
    await fromStore($, PROGRESS_KEY, loadProgress) // notices a store that is unreadable or a newer version's
    if (known.progress) synced.progress = true    // a reset needs nothing from the store but that it can be read
    const progress = newProgress()
    const staging = writable(PROGRESS_KEY)
    await update($, sessionAtom, s => {
      const next = { ...s, progress, trainer: initialState(s.prefs, progress) }
      return staging ? staged(next, PROGRESS_KEY, progress) : next
    })
    if (staging) await store($, PROGRESS_KEY, progress)
    const note = notSaved(PROGRESS_KEY)
    return note === '' ? 'Morse progress reset.' : `Morse progress reset in this session only${note}.`
  }
  return USAGE
}

// Whether the terminal docks panes beside the chat, as the last drawing reported it. A module
// variable is enough: a reload loses it until the next status-line drawing reports it again.
let isFullscreen: boolean | undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'morse', description: 'Learn Morse code in a pane beside the chat' })
    await loadSession($)
    return next(e)
  })

  on('command.run', { command: 'morse' }, async ($, e) => {
    return { text: await runCommand($, e.args ?? '', e.presentation?.isFullscreen ?? false) }
  })

  on('session.state', async ($, e, next) => {
    await followClaude($, e.status, isFullscreen)
    return next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    if (e.viewport?.isFullscreen !== undefined) isFullscreen = e.viewport.isFullscreen
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: 'morse' }, async ($, e) => {
    return drawPane(await readSession($), e.props.isFocused, $.ui.resolve(e))
  })

  on('ui.key', { component: 'Pane', requestId: 'morse' }, async ($, e, next) => {
    if (e.ctrl || e.meta || passesThrough(e.key)) return next(e)
    return (await handleKey($, { key: e.key })) ? {} : next(e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE_ID && e.origin.kind === 'person') await closedByPerson($)
    return next(e)
  })
}
