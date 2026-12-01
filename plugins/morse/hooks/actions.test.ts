import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { newProgress } from '../src/course'
import { loadPrefs, loadProgress, saveProgressValue } from '../src/prefs'
import { memoryStore } from './testkit'

async function startSession($: Engine, on: On, stored: Record<string, unknown> = {}) {
  const memory = memoryStore(on, stored)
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
  expect(help).toMatch(/group of five/)
  expect(help).toMatch(/all five characters/)
  expect(help).toMatch(/\/morse groups on/)       // digits join the groups from lesson 21
  expect(help).not.toMatch(/letters/)
  expect(await morse('dance')).toContain('/morse help')
})
test('/morse groups on and off persist; anything else shows the usage', async ($, on) => {
  const { memory, morse } = await startSession($, on)
  expect(await morse('groups on')).toMatch(/group of five/)
  expect(loadPrefs(memory.prefs).groups).toBe(true)
  await morse('groups off')
  expect(loadPrefs(memory.prefs).groups).toBe(false)
  expect(await morse('groups maybe')).toContain('Usage: /morse')
})
