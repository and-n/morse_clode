import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { newProgress } from '../src/course'
import { loadPrefs, loadProgress, savePrefsValue, saveProgressValue } from '../src/prefs'
import { memoryStore, type StoreControl } from './testkit'

async function startSession($: Engine, on: On, stored: Record<string, unknown> = {}, control: StoreControl = {}) {
  const memory = memoryStore(on, stored, control)
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'morse' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'macos' } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const morse = async (args: string) => (await $.command.run({
    command: 'morse', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 },
  })).text ?? ''
  return { memory, morse }
}

test('/morse speed and mode persist; bad values are refused', async ($, on) => {
  const { memory, morse } = await startSession($, on)
  expect(await morse('speed 18')).toContain('18 WPM')
  expect(loadPrefs(memory.prefs).wpm).toBe(18)
  expect(await morse('speed 99')).toContain('5–30')
  expect(loadPrefs(memory.prefs).wpm).toBe(18)
  await morse('mode silent')
  expect(loadPrefs(memory.prefs).mode).toBe('silent')
})
test('/morse auto off persists; on brings it back', async ($, on) => {
  const { memory, morse } = await startSession($, on)
  await morse('auto off')
  expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
  await morse('auto on')
  expect(loadPrefs(memory.prefs).autoOpen).toBe(true)
})
test('/morse reset needs confirmation', async ($, on) => {
  const { memory, morse } = await startSession($, on, { progress: saveProgressValue({ ...newProgress(), unlocked: 7 }) })
  expect(await morse('reset')).toContain('/morse reset confirm')
  expect(loadProgress(memory.progress).unlocked).toBe(7)
  await morse('reset confirm')
  expect(loadProgress(memory.progress).unlocked).toBe(2)
})
test('unknown arguments show the usage', async ($, on) => {
  const { morse } = await startSession($, on)
  expect(await morse('dance')).toContain('Usage: /morse')
})
test('/morse help explains how to practise; the usage points to it', async ($, on) => {
  const { morse } = await startSession($, on)
  const help = await morse('help')
  expect(help).toMatch(/Ctrl\+X Tab/)
  expect(help).toMatch(/By ear: .*press its key/)
  expect(help).toMatch(/Silent: .*type its code/)
  expect(help).toMatch(/pairs, threes/)
  expect(help).toMatch(/right\s+move you up a step/)
  expect(help).toMatch(/\/morse groups off/)
  expect(help).not.toMatch(/letters/)
  expect(await morse('dance')).toContain('/morse help')
})
test('/morse groups on and off persist; anything else shows the usage', async ($, on) => {
  const { memory, morse } = await startSession($, on)
  expect(await morse('groups off')).toMatch(/single characters/)
  expect(loadPrefs(memory.prefs).ladder).toBe(false)
  expect(await morse('groups on')).toMatch(/pairs/)
  expect(loadPrefs(memory.prefs).ladder).toBe(true)
  expect(await morse('groups maybe')).toContain('Usage: /morse')
})
test('a pref change keeps what another session saved meanwhile', async ($, on) => {
  const { memory, morse } = await startSession($, on)
  await morse('speed 18')
  memory.prefs = savePrefsValue({ ...loadPrefs(memory.prefs), autoOpen: false })   // another session: /morse auto off
  await morse('groups off')                                                         // a pref command
  expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
  memory.prefs = savePrefsValue({ ...loadPrefs(memory.prefs), wpm: 22 })            // another session: faster
  await morse('mode silent')                                                        // a trainer step
  const prefs = loadPrefs(memory.prefs)
  expect(prefs.wpm).toBe(22); expect(prefs.autoOpen).toBe(false); expect(prefs.mode).toBe('silent'); expect(prefs.ladder).toBe(false)
})
test('a change kept only in the session after a failed write survives the next one', async ($, on) => {
  const control: StoreControl = {}
  const { memory, morse } = await startSession($, on, {}, control)
  control.failWrites = true
  expect(await morse('speed 18')).toContain('18 WPM')          // the write fails; the session keeps 18
  control.failWrites = false
  await morse('auto off')
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})
test('a write still on its way is not undone by the next change', async ($, on) => {
  let release = () => {}
  const control: StoreControl = { gate: new Promise<void>(resolve => { release = resolve }) }
  const { memory, morse } = await startSession($, on, {}, control)
  const first = morse('speed 18')                               // its write waits behind the lock
  for (let i = 0; i < 100 && !control.writes; i++) await morse('help')
  expect(control.writes).toBe(1)
  const second = morse('auto off')
  for (let i = 0; i < 100 && control.writes === 1; i++) await morse('help')
  release()
  await first; await second
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})
test('writes land in order: the latest change is the one stored', async ($, on) => {
  const control: StoreControl = { holdWrites: true, held: [] }
  const { memory, morse } = await startSession($, on, {}, control)
  const first = morse('speed 18')
  for (let i = 0; i < 100 && (control.held ?? []).length === 0; i++) await morse('help')
  const second = morse('speed 20')
  for (let i = 0; i < 20; i++) await morse('help')               // room for a second write to start
  for (let i = 0; i < 100; i++) {                                  // release the newest first
    control.held?.pop()?.()
    await morse('help')
  }
  await first; await second
  expect(loadPrefs(memory.prefs).wpm).toBe(20)
})
test('a change made while the store cannot be read is stored, and kept once it can', async ($, on) => {
  const control: StoreControl = {}
  const { memory, morse } = await startSession($, on, {}, control)
  control.failReads = true
  await morse('speed 18')
  control.failReads = false
  await morse('auto off')
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})
test('a read that overlaps a write of this session defers to the session', async ($, on) => {
  const control: StoreControl = {}
  const { memory, morse } = await startSession($, on, {}, control)
  control.holdNextRead = true
  const late = morse('auto off')                              // its read takes 15 WPM, then waits
  for (let i = 0; i < 100 && !control.releaseRead; i++) await morse('help')
  await morse('speed 18')                                     // lands meanwhile
  control.releaseRead?.()
  await late
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})
test('a read that started while this session\'s write was on its way does not undo it', async ($, on) => {
  const control: StoreControl = { holdWrites: true, held: [] }
  const { memory, morse } = await startSession($, on, {}, control)
  const first = morse('speed 18')                                         // its write waits
  for (let i = 0; i < 100 && (control.held ?? []).length === 0; i++) await morse('help')
  control.holdNextRead = 'prefs'
  const second = morse('auto off')                                        // its read takes 15 WPM, then waits
  for (let i = 0; i < 100 && !control.releaseRead; i++) await morse('help')
  control.held?.shift()?.()                                               // the first write lands
  await first
  control.releaseRead?.()
  for (let i = 0; i < 100; i++) {
    control.held?.shift()?.()
    await morse('help')
  }
  await second
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})
