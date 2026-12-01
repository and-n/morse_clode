// Test helpers. Not imported by register.tsx.

import type { On } from 'claude-code'

export type StoreControl = {
  /** `$.store.set` rejects (left unanswered), as on a lock timeout. */
  failWrites?: boolean
  /** `$.store.get` rejects. */
  failReads?: boolean
  /** Writes wait for this before they land, as behind another session's lock. */
  gate?: Promise<void>
  /** Writes that have arrived, landed or not. */
  writes?: number
  /** Each write waits until its release is called; the releases wait in `held`, oldest first. */
  holdWrites?: boolean
  held?: (() => void)[]
  /** The next read (of this key, when a key is named) takes the value stored now, then waits until `releaseRead` is called. */
  holdNextRead?: boolean | string
  releaseRead?: () => void
}

/** Answers `$.store` from memory beneath the plugin and returns that memory to inspect. */
export function memoryStore(on: On, initial: Record<string, unknown> = {}, control: StoreControl = {}): Record<string, unknown> {
  const memory: Record<string, unknown> = { ...initial }
  on('store.get', async (_, e) => {
    if (control.failReads) throw new Error('unreadable')
    const value = memory[e.key]
    if (control.holdNextRead === true || control.holdNextRead === e.key) {
      control.holdNextRead = false
      await new Promise<void>(release => { control.releaseRead = release })
    }
    return { value }
  })
  on('store.set', async (_, e) => {
    control.writes = (control.writes ?? 0) + 1
    if (control.failWrites) throw new Error('lock timeout')
    if (control.gate) await control.gate
    if (control.holdWrites) await new Promise<void>(release => (control.held ??= []).push(release))
    memory[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  return memory
}
