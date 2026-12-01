// Test helpers. Not imported by register.tsx.

import type { On } from 'claude-code'

/** Answers `$.store` from memory beneath the plugin and returns that memory to inspect. */
export function memoryStore(on: On, initial: Record<string, unknown> = {}): Record<string, unknown> {
  const memory: Record<string, unknown> = { ...initial }
  on('store.get', (_, e) => ({ value: memory[e.key] }))
  on('store.set', (_, e) => {
    memory[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  return memory
}
