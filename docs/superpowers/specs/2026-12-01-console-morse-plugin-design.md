# Morse trainer for the Claude Code console — design

## Context and why

The author wants to learn Morse code during the pauses while Claude Code works on a task, **without leaving
the console**. The sibling project Tapper (a native macOS app keyed on the trackpad, `~/code/Macos/tapper`)
needs a switch to a separate window for that. This project is a Claude Code mod: a trainer pane next to the
chat in the terminal that shows up when Claude starts working and pauses when Claude is done.

Similar "while Claude works" plugins exist (while-you-wait, agent-waiting-room, claude-waitroom and others),
but they are games only (2048, minesweeper, snake); none of them teaches anything. That is the difference.

## Goals

- A trainer pane in the Claude Code terminal, next to the chat.
- **Two modes with a switch** (author's decision):
  - **By ear** — a character plays at the set speed; the answer is pressing its key.
  - **Silent** — a character is shown; the answer is typing its code with `.` and `-`, then Enter.
- A **strict Koch** course: start with K and M, add the next character at ≥ 90 % accuracy; one course shared by both modes.
- **Hints for complete beginners** (author's decision):
  1. first run — a short explanation (dots and dashes, a dash is three dots long, the Koch method, where the hint is);
  2. every new character — an introduction card: the character large, its code drawn as `·` and `─`, played three times in by-ear mode; continue by pressing that character;
  3. a cheat strip with the lesson's characters on a key; an answer given while it is open counts as "hinted": not a mistake, but it does not count toward unlocking the next character. By ear, the strip never names the character that just played.
- Speed: 5–30 WPM, default 15, step 1; changed by keys and by command.
- Progress and settings persist across sessions.
- Installed with one `/plugin install` from this repository.

## Non-goals (v1)

- Keying by rhythm in the console — impossible (see constraints); it stays in the Tapper app.
- Sharing progress with the Tapper app.
- Cyrillic (later, as in the app).
- An arcade mode in the console.
- Sound on Linux/Windows (the mod works there in silent mode only).
- Targeted support for the desktop app and IDEs (tests also run on `desktop`, but the target is the terminal).

## Anti-goals

- The pane takes focus by itself or gets in the way of typing a prompt.
- Progress is lost on pause, mod reload or a new session.
- Sound plays while the person is not in the pane.
- The course can be passed on hints alone.
- An answer can't be given because its key is taken by a control (key conflict).

## Constraints (from the mod API of this Claude Code build, 2.1.333)

- The terminal has no trackpad, and keys arrive as presses only (`ui.key`, no release), so key rhythm can't be measured.
- Keys reach the mod only while its pane has the focus: `Ctrl+X Tab`, a click, or `open({ focus })`; Esc returns the focus to the prompt (engine behaviour).
- A pane opened unasked (`$.ui.open` from a hook) is placed only from 144 terminal columns (110 if the person has opened it before); narrower, it waits. Opened by a command, it is placed at any width.
- `viewport.isFullscreen` says whether a pane docks beside the chat: the terminal's fullscreen layout docks it; the main screen opens it inline above the prompt.
- Sound: `$.audio.play({ base64, mime: 'audio/wav' })`, played by `afplay` on macOS; clips are not queued (two calls play together); a Linux or Windows terminal plays nothing.
- The module has no Node and no DOM: the WAV and its base64 are built in plain TypeScript.
- `$.store` is the mod's own JSON file, shared by sessions, at most 4 MiB.
- `session.state` reports when Claude waits for the person (`waitingFor`: permission prompt, input needed, dialog open, …).
- Requires a Claude Code build with mods (function hooks).

## Approaches considered

1. **A mod written entirely in TypeScript — CHOSEN by the author.** Pane, keys, sound and storage all come from the mod API; no binaries. Cost: the code table, the Koch order and tone generation duplicate the Tapper app's Swift core (about 150 lines; the table is a fixed international standard).
2. Mod UI plus a Swift helper built on Tapper's `MorseCore` — rejected: a binary inside a plugin (signing, architectures, Gatekeeper quarantine) and inter-process messaging cost far more than they save.
3. A separate program in a neighbouring terminal tab plus hooks — rejected: not "in the Claude console", tab switching, separate install.

## Decided with the author

- A plugin in the Claude Code console; both modes with a switch; the three kinds of hints above; approach 1.
- Course, modes and speed as in the pane sketches the author approved.
- Its own repository: `~/code/morse`, `https://github.com/and-n/morse_clode`. All docs and instructions in English.

## Design (my calls — the author may change them)

**Layout.** The repository root is a plugin marketplace: `.claude-plugin/marketplace.json`. The plugin lives in `plugins/morse/`:
`.claude-plugin/plugin.json` (`name: "morse"`), `hooks/hooks.json` → `./register.tsx`, `hooks/register.tsx` (hooks and drawing),
pure logic in separate `.ts` files beside it (table, course, sound), `types/index.d.ts` (the `$.state` contract), tests `*.test.ts(x)`.

**Install.** Once pushed: `/plugin install morse --marketplace and-n/morse_clode` (anyone can install it only if the repository is public). Before that, from the local folder: `claude plugin marketplace add ~/code/morse`, then `/plugin install` from that marketplace. During development the plugin is loaded into the working session with hot reload.

**Pure core (TypeScript, no Claude Code API):**
- Latin: 41 characters with international codes (the same table as Tapper's `MorseAlphabet.swift`); Koch order `KMURESNAPTLWI.JZ=FOY,VG5/Q92H38B?47C1D60X`.
- PARIS timing: one unit = 1.2 / WPM seconds.
- `renderWav(text, wpm, frequency)` → 16-bit PCM WAV, mono, 22 050 Hz, a 600 Hz sine, 5 ms ramps, no clicks; a base64 encoder.
- Course: `unlocked` (starts at 2 → K, M); per character, counters per mode (correct / wrong / hinted); a window of the lesson's last 20 answers; the next character unlocks when the window holds ≥ 20 unhinted answers and ≥ 90 % of them are correct; the window is cleared after an unlock.
- Generator: a character from the unlocked set; the newest one in about a third of the exercises, the rest weighted toward weak characters; one character at most twice in a row.

**Pane states (terminal):**
1. Introduction (first run, a flag in the store) → Enter.
2. New-character card (K and M at the start, then each unlocked one) → press that character.
3. Exercise:
   - **by ear:** the character plays; the answer is its key (letters, digits, `. , ? / =` once unlocked); correct → "✓", next after ~0.4 s; wrong → "✗ that was R: ·─·", the character plays again, then the next one; no timeout while waiting;
   - **silent:** the character is shown; type `.`/`-`, Backspace, Enter; wrong → the correct code is shown.
4. "Claude is done" pause (see below) — an answer is still accepted; the next exercise comes on Enter.

A footer line: lesson, speed, mode, window accuracy, "N to the next character", day streak; a key line.

**Keys (only while the pane has the focus):**
- answers — the lesson's characters (by ear) or `.` `-` Backspace Enter (silent);
- `Space` — replay; `Tab` — cheat strip; `↑`/`↓` — faster/slower; `←`/`→` — switch mode; `Enter` — continue.
- Controls live on keys outside the answer set: `?` and `-` are answers in the course (`?` unlocks at lesson 33; `-` is a dash in silent mode). If the engine doesn't hand Tab or the arrows to the mod, the fallbacks are `;` (cheat strip), `[` `]` (speed), `\` (mode) — check while building.

**Keyboard layout.** The terminal sends characters, not keys: in a Russian layout K arrives as "л" and the period as "ю". While the course is Latin, the mod maps Cyrillic back by key position (ЙЦУКЕН → QWERTY: "ф"→A … "я"→Z, "ю"→`.`, "б"→`,`), so answers work without switching the layout. A character that can't be mapped shows the hint "switch the keyboard layout to EN". When a Cyrillic course arrives, the mapping is off for it.

**The `/morse` command:** no arguments — open the pane (placed at any width) with the focus, and turn auto-open back on for this session; `/morse mode ear|silent`; `/morse speed <5–30>`; `/morse auto on|off` — auto-open while Claude works (persisted); `/morse reset` — start the course over (with confirmation).

**Following Claude's work:**
- `turn.start` of the main agent (not subagents) → "busy"; if the pane isn't open, auto-open is on and the layout is fullscreen (`viewport.isFullscreen`: the pane docks beside the chat) — open it **without focus** (placed from 144 columns). Otherwise only a status-line hint "Morse: /morse". On the main screen the pane never opens by itself: there it would push the prompt down on every turn. *(the author was asked; no answer yet, so this is the default I proposed)*
- The person closed the pane by hand → auto-open is off for the rest of the session; `/morse` turns it back on.
- `turn.complete` of the main agent → "done": the current exercise is kept, no new one is handed out automatically; a banner "Claude is done — Esc to return to the chat". If the pane has the focus and the mode is by ear, a short "OK" in Morse.
- Claude waits for the person mid-turn (`session.state` with `waitingFor`: permission, question, dialog) → as "done", but the banner says "Claude is waiting for you — answer in the chat" and no new exercise is handed out. Risk: a permission dialog takes the keyboard, so a digit or Enter pressed as an answer would go to it — the banner and the "OK" signal warn about that.
- Sound plays only in response to the person's action in the pane ("OK" only while the pane has the focus).

**Storage:** `$.store` — `progress` (course and statistics, with a shape version tag) and `prefs` (mode, WPM, auto-open, `introSeen`); written after every answer. Transient drawing state — `$.state` atoms.

**No sound available** (not macOS, no `afplay`, `$.audio.play` rejected the clip) → by-ear mode shows "sound unavailable — silent mode" and switches.

**UI language: English** (the repository is English-first; the approved sketches were in Russian — a Russian UI can come as a localization later).

## Left to the builder

Pane layout and colours, generator weights, message wording, pauses between exercises, the store's shape-version format, which fallback keys are really needed.

## Verification

- `claude plugin validate plugins/morse`, `tsc -p plugins/morse`, `claude plugin test plugins/morse`.
- Core tests: codes of all 41 characters against the Swift table; WAV header and length ("K" at 15 WPM = 0.72 s + tail), first samples zero, no jumps; base64 on known vectors; course unlocking (19 correct → no, 20 correct → yes; 18 of 20 → yes; 17 of 20 → no; hinted answers don't count); the generator never gives three in a row.
- Layout tests: "л" → K, "ь" → M, "ю" → `.` in silent mode; an unmappable character → the EN hint.
- Pane tests (terminal and desktop): introduction on first run; a pane closed by hand does not reopen on `turn.start`, `/morse` brings auto-open back; `waitingFor` → the "Claude is waiting for you" banner; new-character card; answer by key → "✓"/"✗"; the cheat strip marks an answer as hinted; ←/→ switches mode; ↑/↓ changes WPM within 5–30; `turn.start` opens the pane without focus in fullscreen only; `turn.complete` shows "Claude is done" and hands out no new exercise; progress is read back from the store after a reload.
- Live in a session: send a task — the pane appears (fullscreen); go through the introduction and a lesson; switch modes; check that no sound plays outside the pane.
