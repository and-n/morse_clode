import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, UiPane } from 'claude-code'
import { newProgress } from '../src/course'
import { loadPrefs, savePrefsValue, saveProgressValue } from '../src/prefs'
import { DEFAULT_PREFS } from '../src/trainer'
import { memoryStore, type StoreControl } from './testkit'

const PANE = {
  plugin: 'morse-trainer',
  component: 'Pane',
  requestId: 'morse',
  props: {
    title: 'Morse',
    isFocused: true,
    bodyColumns: 70,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

type Options = {
  fullscreen?: boolean; placed?: boolean; audio?: 'ok' | 'reject' | 'hang'
  platform?: 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'; stored?: Record<string, unknown>; control?: StoreControl
}

/** Starts a session with the store, panes, status and audio answered by the test. */
async function start($: Engine, on: On, options: Options = {}) {
  const { fullscreen = true, placed = true, audio = 'ok', platform = 'macos', stored = {}, control = {} } = options
  const memory = memoryStore(on, stored, control)
  mock.clock(on)
  const opens: unknown[] = []
  const statuses: (string | undefined)[] = []
  const world = { panes: [] as UiPane[] }
  on('command.register', () => ({ value: { command: 'morse' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.info', () => ({ value: { transcriptPath: '', platform } }))
  on('ui.open', (_, e) => {
    opens.push(e)
    return { value: placed ? { isPlaced: true } : { isPlaced: false, reason: 'narrow' } }
  })
  on('ui.panes', () => ({ value: world.panes }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  // Left unanswered, `$.audio.play` rejects, as it does where there is no player; 'hang' keeps every clip playing.
  const plays = { count: 0 }
  if (audio === 'ok') on('audio.play', () => { plays.count++; return { value: undefined } })
  if (audio === 'hang') on('audio.play', () => { plays.count++; return new Promise<never>(() => {}) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const status = await $.ui.mount({
    plugin: 'morse-trainer', surface: 'terminal', component: 'StatusLine',
    props: { text: null, isManaged: false, isWorking: false, maxRows: 1, columns: 160 },
    viewport: { columns: 160, rows: 40, isFullscreen: fullscreen },
  })
  await status.unmount()
  const pane = (over: Partial<UiPane> = {}): UiPane =>
    ({ id: 'morse', title: 'Morse', isShown: true, isFocused: false, isPlaced: true, ...over })
  const text = async (surface: 'terminal' | 'desktop' = 'terminal') => {
    const ui = await $.ui.mount({ ...PANE, surface })
    const all = (await ui.findAll({ type: 'Text' })).map(t => t.text).join('\n')
    await ui.unmount()
    return all
  }
  return { memory, opens, statuses, world, pane, text, plays }
}


test('first run shows the introduction, on every surface', async ($, on) => {
  const { text } = await start($, on)
  for (const surface of ['terminal', 'desktop'] as const) {
    expect(await text(surface)).toMatch(/two characters first/)
  }
})

test('busy in fullscreen auto-opens without focus; closed by hand, it stays closed', async ($, on) => {
  const { opens, world, pane } = await start($, on)
  await $.session.state({ status: 'busy' })
  expect(opens).toEqual([{ id: 'morse', title: 'Morse' }])
  world.panes = [pane()]
  await $.session.state({ status: 'idle' })
  world.panes = []                                          // the person closed it
  await $.session.state({ status: 'busy' })
  expect(opens.length).toBe(1)
  await $.command.run({
    command: 'morse', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 },
  })
  expect(opens.length).toBe(2)
  expect(opens[1]).toEqual({ id: 'morse', title: 'Morse', focus: true })
})

test('the main screen never auto-opens; it sets the status hint', async ($, on) => {
  const { opens, statuses } = await start($, on, { fullscreen: false })
  await $.session.state({ status: 'busy' })
  expect(opens).toEqual([])
  expect(statuses.at(-1)).toBe('Morse: /morse')
  await $.session.state({ status: 'idle' })
  expect(statuses.at(-1)).toBe(undefined)
})

test('an unplaced auto-open sets the status hint', async ($, on) => {
  const { opens, statuses } = await start($, on, { placed: false })
  await $.session.state({ status: 'busy' })
  expect(opens.length).toBe(1)
  expect(statuses.at(-1)).toBe('Morse: /morse')
})

test('waiting shows the waiting banner', async ($, on) => {
  const { text } = await start($, on)
  await $.session.state({ status: 'busy' })
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await text()).toMatch(/Claude is waiting for you/)
})

test('rejected audio switches to silent with a notice', async ($, on) => {
  const { memory, world, pane, text } = await start($, on, { audio: 'reject' })
  await $.session.state({ status: 'busy' })
  world.panes = [pane({ isFocused: true })]
  await $.session.state({ status: 'idle' })                 // done while focused, by ear → "OK" → rejected
  // The rejection lands after the hook returned: wait for it through a few drawing round trips.
  let drawn = ''
  for (let i = 0; i < 50 && !/Sound unavailable/.test(drawn); i++) drawn = await text()
  expect(drawn).toMatch(/Sound unavailable/)
  expect(drawn).toMatch(/· silent ·/)
  expect(loadPrefs(memory.prefs).mode).toBe('ear')             // lost sound is not a choice: later sessions try sound again
})

test('Linux and Windows run in silent mode with a notice', async ($, on) => {
  const { memory, text } = await start($, on, { platform: 'linux' })
  expect(await text()).toMatch(/· silent ·/)
  expect(memory.prefs).toBe(undefined)                           // nothing chosen, nothing stored
  expect(await text()).toMatch(/Sound unavailable/)
})

test('the pane shows how to focus it only while it lacks the focus', async ($, on) => {
  await start($, on)
  const draw = async (isFocused: boolean) => {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, isFocused } })
    const all = (await ui.findAll({ type: 'Text' })).map(t => t.text).join('\n')
    await ui.unmount()
    return all
  }
  expect(await draw(false)).toMatch(/Ctrl\+X Tab or click here/)
  expect(await draw(true)).not.toMatch(/Ctrl\+X Tab/)
})

test('no "OK" while a clip is still playing', async ($, on) => {
  const { world, pane, plays } = await start($, on, { audio: 'hang' })
  await $.session.state({ status: 'busy' })
  world.panes = [pane({ isFocused: true })]
  await $.session.state({ status: 'idle' })                 // "OK" starts, and keeps playing
  expect(plays.count).toBe(1)
  await $.session.state({ status: 'busy' })
  await $.session.state({ status: 'idle' })                 // done again while the first clip plays
  expect(plays.count).toBe(1)
})

test('"OK" again once the clip before it has ended', async ($, on) => {
  const { world, pane, plays } = await start($, on)
  await $.session.state({ status: 'busy' })
  world.panes = [pane({ isFocused: true })]
  await $.session.state({ status: 'idle' })
  await $.session.state({ status: 'busy' })
  await $.session.state({ status: 'idle' })
  expect(plays.count).toBe(2)
})

const morse = ($: Engine, args: string) => $.command.run({
  command: 'morse', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 },
})

test('/morse auto off: Claude getting busy opens nothing and shows no hint', async ($, on) => {
  const { opens, statuses } = await start($, on)
  await morse($, 'auto off')
  await $.session.state({ status: 'busy' })
  expect(opens).toEqual([]); expect(statuses).toEqual([])
})

test('auto-open follows the stored pref, even one another session set', async ($, on) => {
  const { memory, opens } = await start($, on)
  memory.prefs = savePrefsValue({ ...DEFAULT_PREFS, autoOpen: false })
  await $.session.state({ status: 'busy' })
  expect(opens).toEqual([])
})

test('progress is read again when the session starts over (a reload)', async ($, on) => {
  const progress = (unlocked: number) => saveProgressValue({ ...newProgress(), unlocked, introduced: unlocked })
  const { memory, text } = await start($, on, {
    stored: { prefs: savePrefsValue({ ...DEFAULT_PREFS, introSeen: true }), progress: progress(5) },
  })
  expect(await text()).toMatch(/Lesson 4: K M U R E /)
  memory.progress = progress(6)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await text()).toMatch(/Lesson 5: K M U R E S /)
})

test('a store written by a newer version is left alone; the session still works', async ($, on) => {
  const { memory, text } = await start($, on, { stored: { prefs: { v: 2, future: true }, progress: { v: 2, future: true } } })
  expect((await morse($, 'speed 18')).text).toBe('Speed: 18 WPM (not saved: the store belongs to a newer version of the plugin).')
  await morse($, 'mode silent')
  await morse($, 'reset confirm')
  expect(memory.prefs).toEqual({ v: 2, future: true }); expect(memory.progress).toEqual({ v: 2, future: true })
  expect(await text()).toMatch(/18 WPM · silent/)
  expect((await morse($, 'reset confirm')).text).toMatch(/this session only/)
})

test('a status change and a command at the same moment both land', async ($, on) => {
  const { world, pane, text } = await start($, on)
  world.panes = [pane({ isFocused: true })]
  await Promise.all([$.session.state({ status: 'busy' }), morse($, 'mode silent')])
  await $.session.state({ status: 'idle' })
  const drawn = await text()
  expect(drawn).toMatch(/Claude is done/)                   // the status was not written over by the command
  expect(drawn).toMatch(/· silent ·/)                       // nor the mode by the status
})

test('the mode stays this session\'s own: another session\'s choice does not bypass the switch', async ($, on) => {
  const { memory, text } = await start($, on, { platform: 'linux' })     // sound lost here: silent, with a notice
  memory.prefs = savePrefsValue({ ...loadPrefs(memory.prefs), mode: 'ear' })   // another session chose by ear
  await morse($, 'speed 18')
  let drawn = await text()
  expect(drawn).toMatch(/18 WPM · silent/); expect(drawn).toMatch(/Sound unavailable/)
  await morse($, 'mode silent')                                       // already silent here: nothing to switch
  drawn = await text()
  expect(drawn).toMatch(/Sound unavailable/)
})

test('a store that cannot be read is not written over, not even once it can', async ($, on) => {
  const stored = {
    prefs: savePrefsValue({ ...DEFAULT_PREFS, wpm: 22, introSeen: true }),
    progress: saveProgressValue({ ...newProgress(), unlocked: 7, introduced: 7 }),
  }
  const control: StoreControl = { failReads: true }
  const { memory } = await start($, on, { platform: 'linux', stored, control })
  expect((await morse($, 'speed 18')).text).toMatch(/not saved/)
  expect((await morse($, 'reset confirm')).text).toMatch(/this session only/)
  expect(memory).toEqual(stored)
  control.failReads = false
  await $.session.state({ status: 'busy' })
  await morse($, 'help')
  expect(memory).toEqual(stored)
})

test('a failed write is retried at the next read, unless a newer version took the store meanwhile', async ($, on) => {
  const control: StoreControl = {}
  const { memory } = await start($, on, { control })
  control.failWrites = true
  await morse($, 'speed 18')
  control.failWrites = false
  await $.session.state({ status: 'busy' })                  // reads the prefs for auto-open: the retry starts
  for (let i = 0; i < 50 && loadPrefs(memory.prefs).wpm !== 18; i++) await morse($, 'help')
  expect(loadPrefs(memory.prefs).wpm).toBe(18)
  control.failWrites = true
  await morse($, 'speed 20')
  control.failWrites = false
  memory.prefs = { v: 2, future: true }
  await $.session.state({ status: 'idle' })
  await $.session.state({ status: 'busy' })
  expect(memory.prefs).toEqual({ v: 2, future: true })
})

test('a change here keeps the mode another session switched to last; a switch here stores its own', async ($, on) => {
  const { memory } = await start($, on)
  memory.prefs = savePrefsValue({ ...loadPrefs(memory.prefs), mode: 'silent' })   // another session: silent
  await morse($, 'speed 18')
  expect(loadPrefs(memory.prefs).mode).toBe('silent'); expect(loadPrefs(memory.prefs).wpm).toBe(18)
  await morse($, 'mode silent')
  await morse($, 'mode ear')
  expect(loadPrefs(memory.prefs).mode).toBe('ear')
})

test('a failed read keeps the stored mode: this session\'s own is stored only by a switch here', async ($, on) => {
  const control: StoreControl = {}
  const { memory } = await start($, on, { control })
  memory.prefs = savePrefsValue({ ...loadPrefs(memory.prefs), mode: 'silent' })   // another session: silent
  await morse($, 'speed 17')
  control.failReads = true
  await morse($, 'speed 18')
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).mode).toBe('silent')
})

test('a failed write is retried even while reads fail', async ($, on) => {
  const control: StoreControl = {}
  const { memory } = await start($, on, { control })
  control.failWrites = true
  await morse($, 'speed 18')
  control.failWrites = false
  control.failReads = true
  await $.session.state({ status: 'busy' })
  for (let i = 0; i < 50 && loadPrefs(memory.prefs).wpm !== 18; i++) await morse($, 'help')
  expect(loadPrefs(memory.prefs).wpm).toBe(18)
})

test('changes made while the store could never be read say they are not saved', async ($, on) => {
  const { } = await start($, on, { control: { failReads: true } })
  for (const args of ['speed 18', 'reset confirm', 'groups off', 'auto off', 'mode silent']) {
    expect((await morse($, args)).text).toMatch(/not saved/)
  }
})

test('a step reads stored prefs, but not ones this session has written since', async ($, on) => {
  const control: StoreControl = {}
  const { memory } = await start($, on, { control })
  control.holdNextRead = 'progress'                       // the step's progress read waits; its prefs read is done
  const step = morse($, 'mode silent')
  for (let i = 0; i < 100 && !control.releaseRead; i++) await morse($, 'help')
  await morse($, 'speed 18')                               // lands meanwhile
  control.releaseRead?.()
  await step
  expect(loadPrefs(memory.prefs).wpm).toBe(18); expect(loadPrefs(memory.prefs).mode).toBe('silent')
})

test('a read that started before this session switched mode does not undo the switch', async ($, on) => {
  const control: StoreControl = {}
  const { memory } = await start($, on, { control })
  await morse($, 'speed 16')                                   // the store holds prefs, by ear
  control.holdNextRead = 'prefs'
  const late = morse($, 'auto off')                            // its read takes "by ear", then waits
  for (let i = 0; i < 100 && !control.releaseRead; i++) await morse($, 'help')
  await morse($, 'mode silent')                                // stored meanwhile
  control.releaseRead?.()
  await late
  expect(loadPrefs(memory.prefs).mode).toBe('silent'); expect(loadPrefs(memory.prefs).autoOpen).toBe(false)
})

test('asking for the mode this session already has stores it as the choice', async ($, on) => {
  const { memory } = await start($, on)
  memory.prefs = savePrefsValue({ ...DEFAULT_PREFS, mode: 'silent' })   // another session chose silent
  expect((await morse($, 'mode ear')).text).toBe('Mode: by ear.')        // by ear here already
  expect(loadPrefs(memory.prefs).mode).toBe('ear')
})

test('a read the session never took in does not let its defaults be stored', async ($, on) => {
  const stored = { prefs: savePrefsValue({ ...DEFAULT_PREFS, wpm: 22, introSeen: true, ladder: false }) }
  const control: StoreControl = { failReads: true }
  const { memory } = await start($, on, { stored, control })              // the session starts on defaults
  control.failReads = false
  await $.session.state({ status: 'busy' })                              // reads the prefs for auto-open only
  control.failReads = true
  expect((await morse($, 'auto off')).text).toMatch(/not saved/)
  expect(memory.prefs).toEqual(stored.prefs)
})

test('a write that failed says it is not saved yet', async ($, on) => {
  const { } = await start($, on, { control: { failWrites: true } })
  expect((await morse($, 'speed 18')).text).toMatch(/not saved yet/)
})
