# Koch Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every third by-ear exercise is a five-character Koch group whose characters count toward the next character.

**Architecture:** The pure trainer (`src/trainer.ts`) decides when a group comes and scores it; the generator draws its characters; the pane draws it. `actions.ts` needs no change: a group is just a longer `play` text and several `saveAnswer` effects.

**Tech Stack:** TypeScript Claude Code mod (2.1.333), `claude plugin test` / `claude plugin validate`.

**Spec:** `docs/superpowers/specs/2026-12-01-koch-groups-design.md`

## Global Constraints

- Group length 5; a group every third exercise (two singles, then a group); the exercise after a card is a single.
- Groups by ear only; a group already on screen is answered as a group whatever the mode.
- Each group position is one answer (`recordAnswer(progress, char, 'ear', outcome, today)`); cheat strip opened during the group → all five hinted.
- The stored progress format does not change; the session atom's shape tag becomes `session-2`.
- All texts in English.

## Review Focus

- Switching to silent while a group is unanswered → a fresh single exercise, never "type the code of KMMKM" (Task 1 test).
- Sound fails mid-group (mode forced to silent outside the trainer) → the group is still answered letter by letter; no tally under a five-letter key (Task 1 test).
- An unlock in the middle of a group → the remaining positions go to the fresh window; the card comes next (Task 1 test).
- Enter with nothing typed, Backspace on empty input → nothing recorded (Task 1 test).
- A hinted wrong answer replays the clip → the next exercise waits for the replay (Task 1 test; today it waits 400 ms and cuts the replay off).

---

### Task 1: Groups in the trainer

**Files:**
- Modify: `plugins/morse/src/generator.ts`, `plugins/morse/src/trainer.ts`, `plugins/morse/types/index.d.ts`, `plugins/morse/hooks/actions.ts` (shape tag only)
- Test: `plugins/morse/src/generator.test.ts`, `plugins/morse/src/trainer.test.ts`

**Interfaces:**
- Produces: `GROUP_LENGTH = 5`, `GROUP_EVERY = 3` (trainer.ts); `nextGroup(p, recent, random, length): string` (generator.ts); `isGroup(target: string | null): boolean`; `TrainerState.sinceGroup: number` (singles since the last group or card); `Feedback` gains `{ kind: 'group'; expected: string; typed: string; hinted: boolean }`; while a group is on screen `typed` holds the letters typed.

- [ ] **Step 1: Write the failing tests**
  - generator: `nextGroup` returns 5 lesson characters, never three alike in a row (seeded over 200 draws).
  - trainer: `two singles, then a group, played whole` — from an exercise with `sinceGroup: 2`, Enter after an answer gives a 5-character target and `play` of it; `sinceGroup` back to 0.
  - trainer: `the exercise after a card is a single` — card → press it → target length 1.
  - trainer: `a group: letters fill in, backspace erases, the fifth submits` — typed shows letters; after 5, `feedback.kind === 'group'`, five `saveAnswer` effects with per-position outcomes, window grows by 5.
  - trainer: `a wrong group replays and waits for the replay` — `play` of the group, `scheduleNext` ≥ clip + 500.
  - trainer: `Enter submits a group early; missing letters are wrong; empty Enter does nothing`.
  - trainer: `the cheat strip makes the whole group hinted` — window unchanged, five `hinted` tallies.
  - trainer: `switching to silent replaces an unanswered group with a single`.
  - trainer: `a group on screen in silent mode is still answered by letters` (mode forced to silent).
  - trainer: `an unlock mid-group: the rest goes to the fresh window, the card comes next`.
  - trainer: `a hinted wrong single that replays waits for the replay`.

- [ ] **Step 2: Run** `claude plugin test plugins/morse` — Expected: the new tests FAIL on their assertions.
- [ ] **Step 3: Implement** in the files above (shape tag `session-2`; mirror `sinceGroup` and the group feedback in `types/index.d.ts`).
- [ ] **Step 4: Run** `claude plugin test plugins/morse` and `claude plugin validate plugins/morse` — Expected: all pass, no TypeScript errors.
- [ ] **Step 5: Commit** `feat: Koch groups of five in the trainer`

### Task 2: Groups in the pane and the docs

**Files:**
- Modify: `plugins/morse/hooks/pane.tsx`, `plugins/morse/hooks/actions.ts` (HELP), `README.md`
- Test: `plugins/morse/hooks/pane.test.ts`, `plugins/morse/hooks/actions.test.ts`

**Interfaces:**
- Consumes: Task 1's `isGroup`, group `Feedback`, `typed`.

- [ ] **Step 1: Write the failing tests**
  - pane: a group exercise reads `♪ Group of 5 — type what you hear: K M _ _ _`.
  - pane: a wrong group reads `✗ KMMKM — you typed KMK__` and `Missed: 4 K ─·─  ·  5 M ──`; a right one `✓ KMMKM`; a hinted one `✓ KMMKM hinted — doesn't count toward the next character`.
  - pane: the introduction mentions the group of five; `/morse help` too.
- [ ] **Step 2: Run** `claude plugin test plugins/morse` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the drawing, the intro and help lines; README: features, Use step 4, keys.
- [ ] **Step 4: Run** test + validate — Expected: all pass, no TypeScript errors.
- [ ] **Step 5: Commit** `feat: draw Koch groups; docs`
