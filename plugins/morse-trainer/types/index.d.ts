// The $.state contract: what the pane draws from. Self-contained by rule (no imports); it mirrors
// the types in src/ (course.ts, trainer.ts), and TypeScript checks every write against it.

export type MorseMode = 'ear' | 'silent'
export type MorseTally = { correct: number; wrong: number; hinted: number }

export type MorseProgress = {
  unlocked: number
  introduced: number
  window: ('correct' | 'wrong')[]
  plainWindow: ('correct' | 'wrong')[]
  stats: Record<string, { ear: MorseTally; silent: MorseTally }>
  practiceDays: string[]
  groupLength: number
}

export type MorsePrefs = { mode: MorseMode; wpm: number; autoOpen: boolean; introSeen: boolean; ladder: boolean }

export type MorseTrainer = {
  screen: 'intro' | 'card' | 'exercise'
  card: string | null
  target: string | null
  typed: string
  exercise: number
  nextAt: number | null
  hintOpen: boolean
  hintUsed: boolean
  feedback:
    | { kind: 'correct' }
    | { kind: 'wrong'; expected: string; answered: string }
    | { kind: 'hinted'; correct: boolean }
    | { kind: 'group'; expected: string; typed: string; hinted: boolean }
    | null
  awaitingNext: boolean
  pausedByClaude: boolean
  recent: string[]
  claude: 'busy' | 'done' | 'waiting' | 'unknown'
  notice: string | null
  soundAvailable: boolean
}

/** The trainer, the person's prefs and progress, and per-session flags. */
export type MorseSession = {
  trainer: MorseTrainer
  prefs: MorsePrefs
  progress: MorseProgress
  /** Off once the person closed the pane by hand this session; `/morse` turns it back on. */
  autoOpenThisSession: boolean
  paneOpen: boolean
  /** Values to store that are not stored yet (the write is on its way, or failed and waits for a retry). */
  pending: { prefs: MorsePrefs | null; progress: MorseProgress | null }
}

declare module 'claude-code' {
  interface PluginState {
    'morse-trainer': { session: Shaped<MorseSession> }
  }
}
