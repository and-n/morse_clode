import type { Register } from 'claude-code'
import { passesThrough } from '../src/trainer'
import { closedByPerson, followClaude, handleKey, loadSession, PANE_ID, readSession, runCommand } from './actions'
import { drawPane } from './pane'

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
