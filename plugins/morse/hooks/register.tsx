import type { Register } from 'claude-code'
import { loadSession, runCommand } from './actions'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'morse', description: 'Learn Morse code in a pane beside the chat' })
    await loadSession($)
    return next(e)
  })

  on('command.run', { command: 'morse' }, async ($, e) => {
    return { text: await runCommand($, e.args ?? '', e.presentation?.isFullscreen ?? false) }
  })
}
