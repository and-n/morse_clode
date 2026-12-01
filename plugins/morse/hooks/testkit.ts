// Test helpers. Not imported by register.tsx.

import type { On } from 'claude-code'

/**
 * Answers `$.store` from memory beneath the plugin and returns that memory to inspect. While
 * `control.failWrites` is set, `$.store.set` rejects (left unanswered), as on a lock timeout.
 */
export function memoryStore(
  on: On, initial: Record<string, unknown> = {}, control: { failWrites: boolean } = { failWrites: false },
): Record<string, unknown> {
  const memory: Record<string, unknown> = { ...initial }
  on('store.get', (_, e) => ({ value: memory[e.key] }))
  on('store.set', (_, e) => {
    if (control.failWrites) throw new Error('lock timeout')
    memory[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  return memory
}
