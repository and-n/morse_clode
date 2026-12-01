import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, UiPane } from 'claude-code'
import { loadPrefs } from '../src/prefs'
import { memoryStore } from './testkit'

const PANE = {
  plugin: 'morse',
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

type Options = { fullscreen?: boolean; placed?: boolean; audio?: 'ok' | 'reject' | 'hang'; platform?: 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown' }

/** Starts a session with the store, panes, status and audio answered by the test. */
async function start($: Engine, on: On, options: Options = {}) {
  const { fullscreen = true, placed = true, audio = 'ok', platform = 'macos' } = options
  const memory = memoryStore(on)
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
    plugin: 'morse', surface: 'terminal', component: 'StatusLine',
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
  expect(loadPrefs(memory.prefs).mode).toBe('silent')
})

test('Linux and Windows run in silent mode with a notice', async ($, on) => {
  const { memory, text } = await start($, on, { platform: 'linux' })
  expect(loadPrefs(memory.prefs).mode).toBe('silent')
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
