# Console Morse Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code mod, `morse`, that teaches Morse code (strict Koch, by ear or silently) in a pane beside the chat while Claude works.

**Architecture:** Pure TypeScript modules under `plugins/morse/src/` hold everything testable without Claude Code: the code table, WAV rendering, the course, the exercise generator, keyboard-layout mapping and the trainer state machine (`pressKey` → new state + effects). `plugins/morse/hooks/actions.ts` applies those steps through `$` (state atoms, `$.store`, `$.audio`, `$.clock`, `$.ui`) and is called directly by tests; `hooks/register.tsx` only wires engine events to it and draws the pane.

**Tech Stack:** TypeScript/TSX ES modules on the Claude Code 2.1.333 function-hooks API (`$.ui`, `$.state`, `$.store`, `$.audio`, `$.clock`, `$.command`), `claude-code/testing`.

**Spec:** `docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md`

## Global Constraints

- All docs, code comments and commit messages in English; UI text in English.
- The module runs with no Node and no DOM: no `require`, no `import()`, no `fs`, no `btoa`. Plugin files are `.ts`/`.tsx` ES modules imported with `import` declarations; types come from `import type … from 'claude-code'`.
- Names: plugin `morse`; pane id `morse`; command `/morse`; `$.state` plugin key `morse`; store keys `prefs`, `progress`.
- **Letters and digits only** (author's decision): 36 characters, codes identical to Tapper's `MorseCore`; Koch order = Tapper's with punctuation removed: `KMURESNAPTLWIJZFOYVG5Q92H38B47C1D60X`.
- PARIS: unit = 1.2 / WPM s. Speed 5–30 WPM, default 15, step 1.
- Course: start with 2 unlocked (K, M); window of the last 20 unhinted answers; unlock at ≥ 18 correct of 20 (90 %); hinted answers never enter the window.
- Sound: 16-bit PCM mono WAV, 22 050 Hz, 600 Hz sine, peak 16 000, 5 ms linear ramps, 50 ms tail; played only in response to the person's action in the pane, and "OK" only while the pane holds the keyboard.
- Keys: answers = Morse characters (by ear) or `.` `-` Backspace Enter (silent); controls = `space` replay, `tab`/`?`/`;` cheat strip, `up`/`]` faster, `down`/`[` slower, `left`/`right`/`\` switch mode, `return` continue. Escape is never taken (the engine returns focus).
- Auto-open only when the terminal is fullscreen (`viewport.isFullscreen === true`), auto-open is on, and the person hasn't closed the pane this session; never with focus.
- Gates every task: `claude plugin test plugins/morse` (all tests pass) and, from Task 6 on, `claude plugin validate plugins/morse` (no refusals).
- Ruling vs spec: the spec names `turn.start` / `turn.complete`; the plan follows Claude through `session.state` (`busy` / `waiting`+`waitingFor` / `idle`), the API's single event for exactly those three facts, which also covers subagents and is re-raised after a reload.

## Review Focus

- **Two Claude sessions open at once.** Session B loaded progress at its start; you unlock a letter in A, then practise in B — B must not write its stale progress over A's unlock. → every answer re-reads `progress` from `$.store` before applying it (Task 6 test `answer builds on the stored progress, not the session copy`).
- **Stored data that is corrupt or from another version** (WPM 999, `unlocked: 0`, a string where an object should be) — the pane must open with clamped values or defaults, never throw. → `loadPrefs` / `loadProgress` tests (Task 6).
- **No sound** (Linux/Windows terminal, `afplay` missing — `$.audio.play` rejects) — by-ear mode must fall back to silent with a notice instead of a dead exercise. → Task 7 test `rejected audio switches to silent with a notice`.
- **A hot reload or lost timer while an answer waits for its auto-advance** — the exercise must not get stuck. → Task 5 test `Enter always advances a finished exercise`.
- **Terminal narrower than 144 columns** — an unasked open waits undrawn; the person must still learn how to open the pane. → Task 7 test `an unplaced auto-open sets the status hint`.

---

## File structure

```
.claude-plugin/marketplace.json            # repo root is the marketplace (Task 1)
.gitignore                                 # (Task 1)
plugins/morse/.claude-plugin/plugin.json   # (Task 1)
plugins/morse/hooks/hooks.json             # { "modules": ["./register.tsx"] } (Task 1)
plugins/morse/hooks/register.tsx           # wiring + drawing (stub in Task 1, real in Task 7)
plugins/morse/hooks/pane.tsx               # drawPane (Task 7)
plugins/morse/hooks/actions.ts             # $-level actions, tested directly (Task 6)
plugins/morse/types/index.d.ts             # $.state contract (Task 6)
plugins/morse/src/morse.ts      + morse.test.ts       # Task 1
plugins/morse/src/wav.ts        + wav.test.ts         # Task 2
plugins/morse/src/course.ts     + course.test.ts      # Task 3
plugins/morse/src/generator.ts  + generator.test.ts   # Task 4
plugins/morse/src/layout.ts     + layout.test.ts      # Task 4
plugins/morse/src/trainer.ts    + trainer.test.ts     # Task 5
plugins/morse/src/prefs.ts      + prefs.test.ts       # Task 6
plugins/morse/hooks/actions.test.ts                   # Task 6
plugins/morse/hooks/register.test.tsx                 # Task 7
```

Commands (run from the repo root): `TEST` = `claude plugin test plugins/morse`; `VALIDATE` = `claude plugin validate plugins/morse`.
Tests import `test`, `expect`, `mock` from `claude-code/testing` (jest-style matchers; adapt names to the kit if they differ and note it in the ledger).

---

### Task 1: Scaffold and the Morse table

**Files:**
- Create: `.claude-plugin/marketplace.json`, `.gitignore`, `plugins/morse/.claude-plugin/plugin.json`, `plugins/morse/hooks/hooks.json`, `plugins/morse/hooks/register.tsx` (stub), `plugins/morse/src/morse.ts`
- Test: `plugins/morse/src/morse.test.ts`

**Interfaces:**
- Produces (`src/morse.ts`):
  - `type MorseElement = '.' | '-'`
  - `const LATIN: ReadonlyArray<readonly [string, string]>` — `[char, code]` in table order (A–Z, 1…9 0)
  - `const KOCH_ORDER: string` — `'KMURESNAPTLWIJZFOYVG5Q92H38B47C1D60X'`
  - `function codeOf(char: string): string | undefined` — case-insensitive; `undefined` unless `char` is one character that uppercases to one table character (`'ß'` → `undefined`)
  - `function charOf(code: string): string | undefined`
  - `function unitSeconds(wpm: number): number` — `1.2 / wpm`
  - `type Segment = { start: number; duration: number; element: MorseElement }`
  - `function segments(text: string, wpm: number): Segment[]` — dot 1u, dash 3u, gap inside a letter 1u, between letters 3u, any whitespace run between letters 7u; unknown characters skipped; leading/trailing whitespace ignored.

- [ ] **Step 1: Scaffold.** `marketplace.json`: `{ "name": "morse-clode", "owner": { "name": "and-n" }, "plugins": [{ "name": "morse", "source": "./plugins/morse", "description": "Learn Morse code in a pane beside the chat while Claude works." }] }`. `plugin.json`: `{ "name": "morse", "version": "0.1.0", "description": "Learn Morse code in a pane beside the chat while Claude works." }`. `hooks.json`: `{ "modules": ["./register.tsx"] }`. `register.tsx`: `export const register: Register = () => {}`. `.gitignore`: `.DS_Store`, `plugins/morse/.claude-plugin/types/`.

- [ ] **Step 2: Write the failing tests** (`src/morse.test.ts`)

```ts
import { expect, test } from 'claude-code/testing'
import { charOf, codeOf, KOCH_ORDER, LATIN, segments, unitSeconds } from './morse'

const TABLE = 'A.- B-... C-.-. D-.. E. F..-. G--. H.... I.. J.--- K-.- L.-.. M-- N-. O--- P.--. Q--.- R.-. ' +
  'S... T- U..- V...- W.-- X-..- Y-.-- Z--.. 1.---- 2..--- 3...-- 4....- 5..... 6-.... 7--... 8---.. 9----. ' +
  '0-----'

test('the table matches the Tapper app, character for character', () => {
  expect(LATIN.map(([c, code]) => c + code).join(' ')).toBe(TABLE)
})
test('lookups are case-insensitive and reject multi-letter uppercases', () => {
  expect(codeOf('k')).toBe('-.-'); expect(codeOf('7')).toBe('--...'); expect(codeOf('?')).toBe(undefined)
  expect(codeOf('ß')).toBe(undefined); expect(codeOf('Ж')).toBe(undefined); expect(codeOf('KM')).toBe(undefined)
  expect(charOf('.-.-')).toBe(undefined)
  for (const [c, code] of LATIN) expect(charOf(code)).toBe(c)
})
test('Koch order has 36 distinct table characters', () => {
  expect(LATIN.length).toBe(36); expect(KOCH_ORDER.length).toBe(36); expect(new Set(KOCH_ORDER).size).toBe(36)
  for (const c of KOCH_ORDER) expect(codeOf(c) !== undefined).toBe(true)
})
test('PARIS timing', () => {
  expect(Math.abs(unitSeconds(15) - 0.08) < 1e-12).toBe(true)
})
test('segments: K, letter and word gaps, unknowns skipped', () => {
  const starts = (t: string) => segments(t, 15).map(s => Math.round(s.start * 1000))
  expect(starts('K')).toEqual([0, 320, 480])
  expect(segments('K', 15).map(s => s.element).join('')).toBe('-.-')
  expect(starts('EE')).toEqual([0, 320])
  expect(starts(' E   E ')).toEqual([0, 640])
  expect(starts('e#e')).toEqual([0, 320])
  expect(segments('', 15)).toEqual([])
})
```

- [ ] **Step 3: Run — fails.** Run: `TEST`. Expected: the tests fail to load (`./morse` not found).
- [ ] **Step 4: Implement `src/morse.ts`.**
- [ ] **Step 5: Run — passes.** Run: `TEST`. Expected: 5 passed, 0 failed.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: plugin scaffold and Morse table"`

---

### Task 2: WAV rendering

**Files:** Create `plugins/morse/src/wav.ts`; Test `plugins/morse/src/wav.test.ts`

**Interfaces:**
- Consumes: `segments` (Task 1).
- Produces: `SAMPLE_RATE = 22050`; `PEAK = 16000`; `renderSamples(text: string, wpm: number, frequency = 600, sampleRate = SAMPLE_RATE): Int16Array`; `encodeWav(samples: Int16Array, sampleRate = SAMPLE_RATE): Uint8Array`; `base64(bytes: Uint8Array): string`; `wavBase64(text: string, wpm: number, frequency = 600): string`.
- Envelope (as Tapper's `ToneRenderer`): for each segment, samples `[round(start·sr), round(end·sr))`; ramp = `min(round(0.005·sr), floor(length/2))` samples; gain = `min(1, min(k, length−k) / ramp)`; sample = `round(PEAK · gain · sin(2π·f·index/sr))`; length = `ceil((lastEnd + 0.05)·sr)`; empty text → empty array.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, test } from 'claude-code/testing'
import { base64, encodeWav, PEAK, renderSamples, SAMPLE_RATE } from './wav'

test('base64 matches RFC 4648 vectors', () => {
  const enc = (s: string) => base64(new TextEncoder().encode(s))
  expect(enc('')).toBe(''); expect(enc('f')).toBe('Zg=='); expect(enc('fo')).toBe('Zm8=')
  expect(enc('foo')).toBe('Zm9v'); expect(enc('foobar')).toBe('Zm9vYmFy')
})
test('K at 15 WPM: length, silence in the gap, click-free', () => {
  const s = renderSamples('K', 15)
  expect(s.length).toBe(16979)
  expect(s[0]).toBe(0)
  expect(s.slice(5292, 7056).every(v => v === 0)).toBe(true)
  expect(Math.max(...Array.from(s, Math.abs)) <= PEAK).toBe(true)
  expect(Math.max(...Array.from(s.slice(220, 5070), Math.abs)) >= 15500).toBe(true)
  let step = 0
  for (let i = 1; i < s.length; i++) step = Math.max(step, Math.abs(s[i] - s[i - 1]))
  expect(step <= 3000).toBe(true)
})
test('WAV header is 16-bit PCM mono', () => {
  const bytes = encodeWav(new Int16Array([1, -1, 2]))
  const v = new DataView(bytes.buffer)
  const tag = (o: number) => String.fromCharCode(...bytes.slice(o, o + 4))
  expect(tag(0)).toBe('RIFF'); expect(tag(8)).toBe('WAVE'); expect(tag(12)).toBe('fmt '); expect(tag(36)).toBe('data')
  expect(v.getUint32(4, true)).toBe(36 + 6)
  expect(v.getUint16(20, true)).toBe(1); expect(v.getUint16(22, true)).toBe(1)
  expect(v.getUint32(24, true)).toBe(SAMPLE_RATE); expect(v.getUint32(28, true)).toBe(SAMPLE_RATE * 2)
  expect(v.getUint16(32, true)).toBe(2); expect(v.getUint16(34, true)).toBe(16)
  expect(v.getUint32(40, true)).toBe(6); expect(v.getInt16(46, true)).toBe(-1)
  expect(bytes.length).toBe(44 + 6)
})
```

- [ ] **Step 2: Run — fails.** `TEST` → `./wav` not found.
- [ ] **Step 3: Implement `src/wav.ts`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass.
- [ ] **Step 5: Commit** — `git commit -am "feat: WAV rendering and base64"` (add new files).

---

### Task 3: Course

**Files:** Create `plugins/morse/src/course.ts`; Test `plugins/morse/src/course.test.ts`

**Interfaces:**
- Consumes: `KOCH_ORDER`.
- Produces:
  - `type Mode = 'ear' | 'silent'`; `type Outcome = 'correct' | 'wrong' | 'hinted'`; `type Tally = { correct: number; wrong: number; hinted: number }`
  - `type Progress = { unlocked: number; introduced: number; window: ('correct' | 'wrong')[]; stats: Record<string, { ear: Tally; silent: Tally }>; practiceDays: string[] }`
  - `WINDOW = 20`, `PASS_CORRECT = 18`, `START_UNLOCKED = 2`
  - `newProgress(): Progress` — `{ unlocked: 2, introduced: 0, window: [], stats: {}, practiceDays: [] }`
  - `lessonChars(p): string[]` — `KOCH_ORDER.slice(0, unlocked)`; `newestChar(p): string`
  - `recordAnswer(p, char, mode, outcome, today: string): { progress: Progress; unlocked?: string }` — pure; adds `today` (`YYYY-MM-DD`) to `practiceDays` (sorted, unique, last 400); hinted answers only tally; otherwise push to `window` (keep last 20); when `window.length === 20`, ≥ 18 correct and `unlocked < 36`: `unlocked + 1`, clear `window`, return the new character.
  - `windowAccuracy(p): number | null`; `answersToUnlock(p): number` — fewest further correct answers that would unlock (0 … 20); `streakDays(p, today): number` — consecutive practice days ending today, or yesterday if today has none; `localDate(now: Date): string` — local `YYYY-MM-DD`.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, test } from 'claude-code/testing'
import { answersToUnlock, newProgress, recordAnswer, streakDays, type Outcome, type Progress } from './course'

const DAY = '2026-12-01'
const run = (p: Progress, outcomes: Outcome[]) => {
  let last: string | undefined
  for (const o of outcomes) { const r = recordAnswer(p, 'K', 'ear', o, DAY); p = r.progress; last = r.unlocked ?? last }
  return { p, last }
}
const n = (o: Outcome, k: number): Outcome[] => Array(k).fill(o)

test('19 correct do not unlock; the 20th unlocks U', () => {
  expect(run(newProgress(), n('correct', 19)).p.unlocked).toBe(2)
  const r = run(newProgress(), n('correct', 20))
  expect(r.p.unlocked).toBe(3); expect(r.last).toBe('U'); expect(r.p.window).toEqual([])
})
test('18 of 20 unlock, 17 of 20 do not', () => {
  expect(run(newProgress(), [...n('wrong', 2), ...n('correct', 18)]).p.unlocked).toBe(3)
  const p = run(newProgress(), [...n('wrong', 3), ...n('correct', 17)]).p
  expect(p.unlocked).toBe(2); expect(answersToUnlock(p)).toBe(1)
})
test('hinted answers tally but never count toward unlocking', () => {
  const p = run(newProgress(), [...n('hinted', 20), ...n('correct', 19)]).p
  expect(p.unlocked).toBe(2); expect(p.stats.K.ear.hinted).toBe(20); expect(p.stats.K.ear.correct).toBe(19)
})
test('nothing unlocks past the 36th character', () => {
  expect(run({ ...newProgress(), unlocked: 36 }, n('correct', 20)).p.unlocked).toBe(36)
})
test('answers to unlock and streaks', () => {
  expect(answersToUnlock(newProgress())).toBe(20)
  expect(answersToUnlock(run(newProgress(), n('correct', 18)).p)).toBe(2)
  const days = (d: string[]) => ({ ...newProgress(), practiceDays: d })
  expect(streakDays(days(['2026-11-29', '2026-11-30', '2026-12-01']), DAY)).toBe(3)
  expect(streakDays(days(['2026-11-29', '2026-11-30']), DAY)).toBe(2)
  expect(streakDays(days(['2026-11-28']), DAY)).toBe(0)
  expect(run(newProgress(), ['correct']).p.practiceDays).toEqual([DAY])
})
```

- [ ] **Step 2: Run — fails.** `TEST` → `./course` not found.
- [ ] **Step 3: Implement `src/course.ts`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass.
- [ ] **Step 5: Commit** — `git commit -m "feat: Koch course progress"` (add files).

---

### Task 4: Exercise generator and keyboard layout

**Files:** Create `plugins/morse/src/generator.ts`, `plugins/morse/src/layout.ts`; Tests `generator.test.ts`, `layout.test.ts`

**Interfaces:**
- Consumes: `Progress`, `lessonChars`, `newestChar` (Task 3); `codeOf` (Task 1).
- Produces:
  - `nextChar(p: Progress, recent: string[], random: () => number): string` — candidates = lesson characters, minus one that is both of the last two in `recent`; with `random() < 1/3` and the newest is a candidate → newest; else weighted pick, weight `1 + 3 · wrong/(correct + wrong)` from both modes' tallies (0 errors → 1).
  - `type LayoutKey = { kind: 'char'; char: string } | { kind: 'unmappable' } | { kind: 'none' }`
  - `normalizeKey(raw: string): LayoutKey` — one printable ASCII character → `char` (letters uppercased); one Cyrillic character mapped by key position (lowercase or uppercase): `йцукенгшщзхъ` → `QWERTYUIOP[]`, `фывапролджэ` → `ASDFGHJKL;'`, `ячсмитьбю` → `ZXCVBNM,.`; any other single non-ASCII character → `unmappable`; multi-character key names (`return`, `up`, …) → `none`.

- [ ] **Step 1: Write the failing tests**

```ts
// generator.test.ts
import { expect, test } from 'claude-code/testing'
import { newProgress } from './course'
import { nextChar } from './generator'

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

test('never the same character three times in a row', () => {
  const r = lcg(1), recent: string[] = []
  for (let i = 0; i < 3000; i++) {
    const c = nextChar(newProgress(), recent, r)
    expect(recent.length >= 2 && recent[0] === c && recent[1] === c).toBe(false)
    recent.push(c); if (recent.length > 2) recent.shift()
  }
})
test('the newest character comes up at least 30 % of the time', () => {
  const p = { ...newProgress(), unlocked: 4 }, r = lcg(2)
  let newest = 0
  for (let i = 0; i < 3000; i++) if (nextChar(p, [], r) === 'R') newest++
  expect(newest / 3000 >= 0.3).toBe(true)
})
test('weak characters come up more often than strong ones', () => {
  const t = (c: number, w: number) => ({ ear: { correct: c, wrong: w, hinted: 0 }, silent: { correct: 0, wrong: 0, hinted: 0 } })
  const p = { ...newProgress(), unlocked: 3, stats: { K: t(0, 10), M: t(10, 0) } }, r = lcg(3)
  let k = 0, m = 0
  for (let i = 0; i < 3000; i++) { const c = nextChar(p, [], r); if (c === 'K') k++; if (c === 'M') m++ }
  expect(k > 2 * m).toBe(true)
})

// layout.test.ts
import { expect, test } from 'claude-code/testing'
import { normalizeKey } from './layout'

test('Latin and Russian layouts map to the same key', () => {
  for (const [raw, char] of [['k', 'K'], ['л', 'K'], ['Л', 'K'], ['ь', 'M'], ['ю', '.'], ['б', ','], ['ж', ';'], ['х', '['], ['?', '?'], ['-', '-']])
    expect(normalizeKey(raw)).toEqual({ kind: 'char', char })
})
test('unmappable characters and key names', () => {
  expect(normalizeKey('ё')).toEqual({ kind: 'unmappable' }); expect(normalizeKey('ß')).toEqual({ kind: 'unmappable' })
  expect(normalizeKey('return')).toEqual({ kind: 'none' }); expect(normalizeKey('up')).toEqual({ kind: 'none' })
})
```

- [ ] **Step 2: Run — fails.** `TEST` → modules not found.
- [ ] **Step 3: Implement `src/generator.ts` and `src/layout.ts`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass.
- [ ] **Step 5: Commit** — `git commit -m "feat: exercise generator and keyboard-layout mapping"` (add files).

---

### Task 5: Trainer state machine

**Files:** Create `plugins/morse/src/trainer.ts`; Test `plugins/morse/src/trainer.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 3, 4.
- Produces:
  - `type Prefs = { mode: Mode; wpm: number; autoOpen: boolean; introSeen: boolean }`; `DEFAULT_PREFS = { mode: 'ear', wpm: 15, autoOpen: true, introSeen: false }`
  - `type ClaudeStatus = 'busy' | 'done' | 'waiting' | 'unknown'`
  - `type Feedback = { kind: 'correct' } | { kind: 'wrong'; expected: string; answered: string } | { kind: 'hinted'; correct: boolean } | null`
  - `type TrainerState = { screen: 'intro' | 'card' | 'exercise'; card: string | null; target: string | null; typed: string; hintOpen: boolean; feedback: Feedback; awaitingNext: boolean; pausedByClaude: boolean; recent: string[]; claude: ClaudeStatus; notice: string | null; soundAvailable: boolean }`
  - `type Effect = { type: 'play'; text: string } | { type: 'savePrefs' } | { type: 'saveAnswer'; char: string; mode: Mode; outcome: Outcome } | { type: 'saveProgress' } | { type: 'scheduleNext'; ms: number }`
  - `type Ctx = { prefs: Prefs; progress: Progress; today: string; random: () => number }`
  - `type Step = { state: TrainerState; prefs: Prefs; progress: Progress; effects: Effect[]; handled: boolean }`
  - `initialState(prefs, progress): TrainerState` — `intro` until `introSeen`; then a card while `introduced < unlocked`; else no exercise yet (`screen: 'exercise'`, `target: null` — the first `advance` picks one).
  - `pressKey(s, key: { key: string }, ctx): Step` — keys per Global Constraints. Answers: by ear, any `char` with a Morse code; silent, `.` / `-` append (max 6), `backspace` removes, `return` submits a non-empty code. Outcome = `hinted` while `hintOpen`, else `correct` / `wrong`; emits `saveAnswer`, sets `feedback`, `awaitingNext`; a wrong by-ear answer plays the target again; `scheduleNext` 400 ms after correct/hinted, 1500 ms after wrong — unless `pausedByClaude`. Card: the card's own character (mapped) introduces it (`introduced + 1`, `saveProgress`) and advances; `space` replays. Intro: `return` sets `introSeen` (`savePrefs`) and advances. `unmappable` → `notice = 'Switch the keyboard layout to EN'`. `return` on an exercise screen with `target === null` (pane just opened) → `advance`. Speed ±1 within 5–30 (`savePrefs`); mode switch to `ear` while `!soundAvailable` → stays silent, `notice = 'Sound unavailable — silent mode'`. `return` while `awaitingNext` → `advance`. Unused keys (escape included) → `handled: false`.
  - `advance(s, ctx): Step` — clears feedback/typed/`pausedByClaude`; next card if `introduced < unlocked` (by ear: `play` the card character three times as text `'K K K'`), else `target = nextChar(...)`, by ear `play` it.
  - `autoAdvance(s, ctx): Step` — `advance` only if `awaitingNext && !pausedByClaude`, else unchanged.
  - `claudeChanged(s, status: 'busy' | 'waiting' | 'idle', paneFocused: boolean, ctx): Step` — `idle` → `done`; to `done`/`waiting` from `busy`: `pausedByClaude = true`, and `play 'OK'` if `paneFocused && mode === 'ear' && soundAvailable`; `busy` clears `pausedByClaude`.
  - Answers are applied to `progress` inside the step (via `recordAnswer`), so an unlock queues its card for the next `advance`.

- [ ] **Step 1: Write the failing tests** (helper: `ctx(overrides)` with `DEFAULT_PREFS`, `newProgress()`, `today '2026-12-01'`, seeded `random`; `press(step, ...keys)` chains `pressKey` threading state/prefs/progress)

```ts
test('first run: intro → card K (played three times) → card M → exercise', () => {
  let s = press(start(), 'return')
  expect(s.prefs.introSeen).toBe(true); expect(s.state.card).toBe('K')
  expect(s.effects).toContainEqual({ type: 'play', text: 'K K K' })
  s = press(s, 'л')                       // Russian layout, K position
  expect(s.state.card).toBe('M')
  s = press(s, 'm')
  expect(s.state.screen).toBe('exercise'); expect(s.state.target !== null).toBe(true)
  expect(s.progress.introduced).toBe(2)
})
test('by ear: correct answer → ✓, saved, auto-advance in 400 ms', () => {
  const s = press(exerciseOn('K'), 'k')
  expect(s.state.feedback).toEqual({ kind: 'correct' })
  expect(s.effects).toContainEqual({ type: 'saveAnswer', char: 'K', mode: 'ear', outcome: 'correct' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 400 })
})
test('by ear: wrong answer shows the right code and replays it', () => {
  const s = press(exerciseOn('K'), 'm')
  expect(s.state.feedback).toEqual({ kind: 'wrong', expected: 'K', answered: 'M' })
  expect(s.effects).toContainEqual({ type: 'play', text: 'K' })
  expect(s.effects).toContainEqual({ type: 'scheduleNext', ms: 1500 })
})
test('the cheat strip makes an answer hinted', () => {
  const s = press(exerciseOn('K'), 'tab', 'k')
  expect(s.state.feedback).toEqual({ kind: 'hinted', correct: true })
  expect(s.progress.window).toEqual([])
})
test('silent: type the code, backspace, Enter; ю is a dot', () => {
  const s = press(exerciseOn('R', 'silent'), '.', '-', '-', 'backspace', 'ю', 'return')
  expect(s.state.feedback).toEqual({ kind: 'correct' })
  expect(press(exerciseOn('R', 'silent'), 'return').effects).toEqual([])   // empty code is not an answer
})
test('speed and mode keys, clamped', () => {
  expect(press(exerciseOn('K'), 'up').prefs.wpm).toBe(16)
  expect(press(exerciseOn('K', 'ear', { wpm: 30 }), 'up').prefs.wpm).toBe(30)
  expect(press(exerciseOn('K', 'ear', { wpm: 5 }), '[').prefs.wpm).toBe(5)
  expect(press(exerciseOn('K'), 'right').prefs.mode).toBe('silent')
  const mute = press({ ...exerciseOn('K', 'silent'), state: { ...exerciseOn('K', 'silent').state, soundAvailable: false } }, 'left')
  expect(mute.prefs.mode).toBe('silent'); expect(mute.state.notice).toBe('Sound unavailable — silent mode')
})
test('unmappable key → layout notice, nothing recorded; escape is not taken', () => {
  const s = press(exerciseOn('K'), 'ё')
  expect(s.state.notice).toBe('Switch the keyboard layout to EN'); expect(s.effects).toEqual([])
  expect(press(exerciseOn('K'), 'escape').handled).toBe(false)
})
test('Claude done: pause, OK only when focused, no auto-advance until Enter', () => {
  const answered = press(exerciseOn('K', 'ear', {}, 'busy'), 'k')
  const done = claudeChanged(answered.state, 'idle', true, ctxOf(answered))
  expect(done.state.claude).toBe('done'); expect(done.state.pausedByClaude).toBe(true)
  expect(done.effects).toContainEqual({ type: 'play', text: 'OK' })
  expect(claudeChanged(answered.state, 'idle', false, ctxOf(answered)).effects).toEqual([])
  expect(autoAdvance(done.state, ctxOf(done)).state.awaitingNext).toBe(true)
  expect(press(done, 'return').state.awaitingNext).toBe(false)
})
test('Enter starts the first exercise when the pane opens on an empty screen', () => {
  const s = press(exerciseOn(null), 'return')
  expect(s.state.target !== null).toBe(true)
})
test('Enter always advances a finished exercise (lost timer after a reload)', () => {
  const s = press(exerciseOn('K'), 'k', 'return')
  expect(s.state.awaitingNext).toBe(false); expect(s.state.feedback).toBe(null)
})
test('an unlock shows the new character card next', () => {
  const nearly = withProgress(exerciseOn('K'), { window: Array(19).fill('correct') })
  const s = press(nearly, 'k', 'return')
  expect(s.progress.unlocked).toBe(3); expect(s.state.card).toBe('U')
})
```

(`start()`, `exerciseOn(target, mode?, prefs?, claude?)`, `withProgress`, `ctxOf`, `press` are test helpers in the file: they build a `Step` with `introSeen: true`, `introduced: unlocked`, `screen: 'exercise'`, the given `target`, `soundAvailable: true`.)

- [ ] **Step 2: Run — fails.** `TEST` → `./trainer` not found.
- [ ] **Step 3: Implement `src/trainer.ts`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass.
- [ ] **Step 5: Commit** — `git commit -m "feat: trainer state machine"` (add files).

---

### Task 6: Persistence and actions

**Files:** Create `plugins/morse/src/prefs.ts`, `plugins/morse/hooks/actions.ts`, `plugins/morse/types/index.d.ts`; Modify `plugins/morse/.claude-plugin/plugin.json` (`"types": "./types/index.d.ts"`); Tests `src/prefs.test.ts`, `hooks/actions.test.ts`

**Interfaces:**
- Produces:
  - `prefs.ts`: `loadPrefs(raw: unknown): Prefs` and `loadProgress(raw: unknown): Progress` — accept only `{ v: 1, … }`; anything else → defaults; clamp `wpm` to 5–30 (non-finite → 15), `unlocked` to 2–36, `introduced` to 0–`unlocked`, drop non-`correct`/`wrong` window entries and keep the last 20, drop non-`YYYY-MM-DD` days; `savePrefsValue(p)`, `saveProgressValue(p)` add `v: 1`.
  - `types/index.d.ts`: `interface PluginState { morse: { session: Shaped<Session> } }` with `type Session = { trainer: TrainerState; prefs: Prefs; progress: Progress; autoOpenThisSession: boolean; paneOpen: boolean }`.
  - `actions.ts` (all take the engine `$`):
    - `sessionAtom` — `atom({ plugin: 'morse', key: 'session' }, …, { shape: 'session-1' })`
    - `loadSession($): Promise<void>` — reads `prefs`/`progress` from `$.store`, writes the atom (`initialState`).
    - `handleKey($, key: { key: string }): Promise<boolean>` — re-reads `progress` from `$.store` first (Review Focus: two sessions), runs `pressKey`, applies the step, returns `handled`.
    - `handleClaude($, status, paneFocused: boolean): Promise<void>` — `claudeChanged` + apply.
    - `runCommand($, args: string, isFullscreen: boolean): Promise<string>` — `''` → open the pane with focus, `autoOpenThisSession = true`; `mode ear|silent`; `speed N` (5–30, else an error text); `auto on|off`; `reset` → text asking for `/morse reset confirm`; `reset confirm` → `newProgress()`; unknown → usage text. Returns the text shown in the transcript.
    - `applyStep($, step)` — writes the atom; runs effects: `play` → `$.audio.play({ base64: wavBase64(text, prefs.wpm), mime: 'audio/wav' })`, not awaited, on rejection apply `soundUnavailable` (Task 7); `savePrefs`/`saveProgress`/`saveAnswer` → `$.store.set` of the step's prefs/progress (the answer is already in `step.progress`, built on the progress `handleKey` re-read — never apply it twice); `scheduleNext` → `$.clock.after(ms, () => autoAdvance…)`.

- [ ] **Step 1: Write the failing tests**

```ts
// prefs.test.ts
test('corrupt or foreign stored values fall back or clamp', () => {
  expect(loadPrefs(undefined)).toEqual(DEFAULT_PREFS)
  expect(loadPrefs('nonsense')).toEqual(DEFAULT_PREFS)
  expect(loadPrefs({ v: 2, wpm: 20 })).toEqual(DEFAULT_PREFS)
  expect(loadPrefs({ v: 1, mode: 'silent', wpm: 999, autoOpen: false, introSeen: true }).wpm).toBe(30)
  expect(loadPrefs({ v: 1, wpm: Number.NaN }).wpm).toBe(15)
  const p = loadProgress({ v: 1, unlocked: 0, introduced: 9, window: ['correct', 'maybe'], stats: {}, practiceDays: ['x', '2026-12-01'] })
  expect(p.unlocked).toBe(2); expect(p.introduced).toBe(2); expect(p.window).toEqual(['correct']); expect(p.practiceDays).toEqual(['2026-12-01'])
})

// actions.test.ts — uses the test `$` (store, state and clock answered by the kit; audio.play hooked)
test('answer builds on the stored progress, not the session copy', async ($, on) => {
  on('audio.play', () => ({ value: undefined }))
  await loadSession($)                                   // session copy: unlocked 2
  await $.store.set('progress', saveProgressValue({ ...newProgress(), unlocked: 5, introduced: 5 }))  // another session moved on
  await setTarget($, 'K')                                // test helper: put the trainer on an exercise for K
  await handleKey($, { key: 'k' })
  expect(loadProgress(await $.store.get('progress')).unlocked).toBe(5)
})
test('/morse speed and mode persist; bad values are refused', async ($) => {
  await loadSession($)
  expect(await runCommand($, 'speed 18', true)).toContain('18 WPM')
  expect(loadPrefs(await $.store.get('prefs')).wpm).toBe(18)
  expect(await runCommand($, 'speed 99', true)).toContain('5–30')
  await runCommand($, 'mode silent', true)
  expect(loadPrefs(await $.store.get('prefs')).mode).toBe('silent')
})
test('/morse auto off persists and stops auto-open; on brings it back', async ($) => {
  await loadSession($)
  await runCommand($, 'auto off', true)
  expect(loadPrefs(await $.store.get('prefs')).autoOpen).toBe(false)
  await runCommand($, 'auto on', true)
  expect(loadPrefs(await $.store.get('prefs')).autoOpen).toBe(true)
})
test('/morse reset needs confirmation', async ($) => {
  await $.store.set('progress', saveProgressValue({ ...newProgress(), unlocked: 7 }))
  await loadSession($)
  expect(await runCommand($, 'reset', true)).toContain('/morse reset confirm')
  expect(loadProgress(await $.store.get('progress')).unlocked).toBe(7)
  await runCommand($, 'reset confirm', true)
  expect(loadProgress(await $.store.get('progress')).unlocked).toBe(2)
})
test('a correct answer schedules the next exercise on the clock', async ($, on) => {
  on('audio.play', () => ({ value: undefined }))
  await loadSession($); await setTarget($, 'K'); await handleKey($, { key: 'k' })
  await mock.clock.advance(400)                         // the kit's mocked clock
  expect((await read($, sessionAtom)).trainer.awaitingNext).toBe(false)
})
```

- [ ] **Step 2: Run — fails.** `TEST` → modules not found.
- [ ] **Step 3: Implement `src/prefs.ts`, `types/index.d.ts`, `hooks/actions.ts`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass; `VALIDATE` → no refusals.
- [ ] **Step 5: Commit** — `git commit -m "feat: persistence and actions"` (add files).

---

### Task 7: Pane, command, and following Claude

**Files:** Create `plugins/morse/hooks/pane.tsx`; Modify `plugins/morse/hooks/register.tsx`, `plugins/morse/hooks/actions.ts`; Test `plugins/morse/hooks/register.test.tsx`

**Interfaces:**
- Consumes: `actions.ts` (Task 6), `trainer.ts` (Task 5), `course.ts` helpers for the footer.
- Produces:
  - `drawPane(session: Session, el: Elements, columns: number)` (`pane.tsx`) — screens as in the spec: intro (the four lines below), card (character, `codeOf` drawn with `·` and `─`, "Press K to start"), exercise (by ear: "♪ listen… press the character"; silent: "Character R — type its code: ·─_"), last feedback ("✓" / "✗ that was R: ·─·" / "hinted"), cheat strip when `hintOpen` (`K ─·─   M ──   …` for the lesson's characters), banner when `pausedByClaude` ("Claude is done — Esc to return to the chat" / "Claude is waiting for you — answer in the chat"), notice line, footer `Lesson N: K M U R · 15 WPM · by ear · 88 % · 12 to the next character · 4-day streak`, key line `space replay · tab hints · ↑↓ speed · ←→ mode · esc chat`.
  - Intro copy (exact): `Every character is a mix of short (·) and long (─) signals.` / `A dash is three dots long: K = ─·─, M = ──.` / `You learn by the Koch method: two characters first, then one at a time.` / `Hints any time: Tab.   Press Enter to start.`
  - `register.tsx` hooks: `session.start` → `$.command.register({ name: 'morse', description: 'Learn Morse code in a pane beside the chat' })`, `loadSession`; `command.run` `{ command: 'morse' }` → `runCommand($, e.args ?? '', e.presentation.isFullscreen)`; `ui.render` `{ component: 'Pane', requestId: 'morse' }` → `drawPane`; `ui.render` `{ component: 'StatusLine' }` → record `e.viewport?.isFullscreen` in a module variable, return `next(e)`; `ui.key` `{ component: 'Pane', requestId: 'morse' }` → `handleKey`, `{}` if handled else `next(e)`; `ui.close` `{ id: 'morse' }` with `e.origin === 'person'` → `autoOpenThisSession = false`, `paneOpen = false`; `session.state` → `handleClaude` and, on `busy`, auto-open (fullscreen, `prefs.autoOpen`, `autoOpenThisSession`, pane not open) with `$.ui.open({ id: 'morse', title: 'Morse' })` (no focus); `isPlaced: false` or not fullscreen → `$.ui.status('Morse: /morse')`; placed or `idle` → `$.ui.status(undefined)`.
  - `actions.ts`: `soundUnavailable($)` — sets `soundAvailable: false`, `mode: 'silent'`, notice `Sound unavailable — silent mode`, `savePrefs`.

- [ ] **Step 1: Write the failing tests** (mount the Pane on `terminal` and `desktop`; `PANE` props as in the kit's `examples/pane.test.tsx`)

```tsx
test('first run shows the introduction', async ($, on) => {
  on('command.register', () => ({ value: { command: 'morse' } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /two characters first/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})
test('busy in fullscreen auto-opens without focus; closed by hand, it stays closed', async ($, on) => {
  const opens: unknown[] = []
  on('ui.open', (_, e) => (opens.push(e), { value: { isPlaced: true } }))
  await startSession($, on)                                   // helper: session.start + StatusLine mount with viewport.isFullscreen true
  await $.session.state({ status: 'busy' })
  expect(opens).toEqual([{ id: 'morse', title: 'Morse' }])
  await closeByPerson($)                                      // helper: raise ui.close { id: 'morse', origin: 'person' }
  await $.session.state({ status: 'idle' }); await $.session.state({ status: 'busy' })
  expect(opens.length).toBe(1)
  await $.command.run({ command: 'morse', args: '' })         // /morse turns auto-open back on and opens with focus
  await $.session.state({ status: 'idle' }); await $.session.state({ status: 'busy' })
  expect(opens.length >= 2).toBe(true)
})
test('the main screen never auto-opens; it sets the status hint', async ($, on) => { /* viewport.isFullscreen false → no ui.open, status 'Morse: /morse' */ })
test('an unplaced auto-open sets the status hint', async ($, on) => { /* ui.open answers { isPlaced: false } → status 'Morse: /morse' */ })
test('waiting shows the waiting banner', async ($, on) => { /* session.state { status: 'waiting', waitingFor: 'permission prompt' } after an answer → Pane text /Claude is waiting for you/ */ })
test('rejected audio switches to silent with a notice', async ($, on) => { /* on('audio.play', () => { throw new Error('no player') }); answer by ear → Pane text /Sound unavailable/, prefs.mode 'silent' */ })
```

(Write the four bodies outlined in comments with the same helpers; record `$.ui.status` calls with `on('ui.status', …)`.)

- [ ] **Step 2: Run — fails.** `TEST` → the Pane draws nothing / hooks missing.
- [ ] **Step 3: Implement `pane.tsx`, the hooks in `register.tsx`, `soundUnavailable`.**
- [ ] **Step 4: Run — passes.** `TEST` → all pass; `VALIDATE` → no refusals.
- [ ] **Step 5: Commit** — `git commit -m "feat: pane, /morse command, and following Claude"` (add files).

---

### Task 8: Install docs, live check, push

**Files:** Modify `README.md`, `CLAUDE.md`; Create `plugins/morse/tsconfig.json` (`{ "extends": "./.claude-plugin/types/tsconfig.json" }`)

- [ ] **Step 1: README** — what it is, a short "How it works" (pane beside the chat in fullscreen, `/morse` otherwise, the keys), install: `/plugin install morse --marketplace and-n/morse_clode` (public repository) and the local form `claude plugin marketplace add ~/code/morse` + `/plugin install morse@morse-clode`; requirements (Claude Code with mods, 2.1.333+; sound on macOS only); development commands (`TEST`, `VALIDATE`, type check).
- [ ] **Step 2: Validate the marketplace.** Run: `claude plugin validate .` Expected: no refusals.
- [ ] **Step 3: Live load in the working session.** Link the plugin into the session's mods folder (`ln -s ~/code/morse/plugins/morse <dev-mods folder>/morse`); the engine asks the person to turn mods on. After it loads (types are laid into `.claude-plugin/types/`), type-check: `npx --yes -p typescript@5 tsc -p plugins/morse --noEmit` → no errors.
- [ ] **Step 4: The author tries it** — send Claude a task: the pane appears (fullscreen) or the status hint shows; introduction → K and M cards → by-ear and silent exercises; Tab, arrows; Esc back to the chat; "Claude is done" banner. Fix what they report through the same test-first loop.
- [ ] **Step 5: Commit and push** — `git add -A && git commit -m "docs: install and development instructions" && git push`.
