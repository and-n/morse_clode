# Morse for Claude Code

**Learn Morse code while Claude works.** A Claude Code plugin that opens a small trainer pane next to the chat whenever Claude is busy with your task, and pauses when Claude is done. By ear or silently, with the Koch method, right in the terminal.

```
┌ Morse ───────────────────────────────────────────────────────────┐
│ ♪ Group of 2 — type what you hear: K _                           │
│ Lesson 3: K M U R · 15 WPM · by ear · step 2/5: pairs · 88 % ·   │
│ 3 to the next step · 4-day streak                                │
│ space replay · tab hints · ↑↓ speed · ←→ mode · esc chat         │
└──────────────────────────────────────────────────────────────────┘
```

- **Two modes** — *by ear*: a character plays, you press its key; *silent*: a character is shown, you type its code with `.` and `-`.
- **Koch method** — start with K and M at real speed; a new character joins once you know the ones you have.
- **Step by step, by ear** — each lesson climbs: single characters, then pairs, threes, fours and fives played as one stream (`KMMKM`). 18 of your last 20 characters right move you up a step; after fives comes a new character, and the climb starts again from singles. Silent mode has no steps: 18 of 20 open the next character. The ladder and the single-character practice (silent, or groups off) each keep their own count, so switching between them costs nothing. `/morse groups off` keeps by ear to single characters.
- **Made for beginners** — a short introduction, a card for every new character (its code and sound), and a cheat strip one key away. Answers given with the cheat strip open don't count toward your progress, so you can't pass on hints alone.
- **Stays out of your way** — never grabs the keyboard, pauses when Claude finishes or needs you, remembers your progress across sessions.
- Letters A–Z and digits 0–9. Speed 5–30 WPM. Works with a Russian keyboard layout too (keys are read by position).

## Requirements

- Claude Code **2.1.333 or later** (plugins with function hooks).
- **Sound plays on macOS** (through `afplay`). On Linux and Windows the trainer runs in silent mode.
- The pane opens by itself in Claude Code's **fullscreen layout** (the default; not under tmux or with `CLAUDE_CODE_NO_FLICKER=0`) when the terminal is at least **144 columns** wide. Elsewhere you open it with `/morse`.

## Install

Inside Claude Code, in one step:

```
/plugin install morse --marketplace and-n/morse_clode
```

or step by step:

```
/plugin marketplace add and-n/morse_clode
/plugin install morse@morse-clode
/reload-plugins
```

Or from your shell:

```sh
claude plugin marketplace add and-n/morse_clode
claude plugin install morse@morse-clode
```

and start a new Claude Code session.

Check that it's there: `claude plugin list` shows `morse@morse-clode`, and `/morse` opens the pane.

### Update

```sh
claude plugin marketplace update morse-clode
claude plugin update morse@morse-clode
```

then `/reload-plugins` in a running session.

### Uninstall

```sh
claude plugin uninstall morse@morse-clode
claude plugin marketplace remove morse-clode
```

## Use

You answer **in the Morse pane, not in the chat prompt**. The pane takes your keys only while it has the focus; until then it says *Keys go to the chat — Ctrl+X Tab or click here to practise*.

1. **Give Claude a task.** While it works, the Morse pane appears next to the chat (or the status line shows `Morse: /morse` — run `/morse` to open the pane with the focus).
2. **Switch to the pane** with `Ctrl+X Tab` (press `Ctrl+X`, release, then `Tab`) or a click. The first time, read the short introduction and press `Enter`.
3. **Meet K and M.** Each new character starts with a card that shows its code and plays it; press that character to begin.
4. **Answer.**
   - *By ear* (the default): a character plays — press its key, e.g. `K`. No `Enter` needed. `Space` plays it again.
   - *A group* (by ear, from step 2 of each lesson): two to five characters play as one stream — type them all, e.g. `KM`. The last character checks the group; `Enter` checks it early (characters not typed count as wrong). A dropped or extra character costs only that one. A wrong group plays again, with the codes of the characters you missed.
   - *Silent* (switch with `←` / `→`): a character is shown — type its code with `.` (dot) and `-` (dash), e.g. `-.-` for K, then press `Enter`.
5. **Stuck?** `Tab` shows the codes of the lesson's characters. Answers given with them open don't count toward your progress.
6. **Go back to the chat** with `Esc` whenever you like. When Claude is done or waiting for you, the pane says so and stops handing out exercises; press `Enter` in the pane to keep practising.

`/morse help` prints these steps in the chat.

### Keys (while the pane has the focus)

| Key | Action |
| --- | --- |
| a letter or digit | your answer (by ear); in a group, the next character |
| `.` `-` `Backspace` `Enter` | type and submit a code (silent) |
| `Backspace` `Enter` | erase a character / check a group early |
| `Space` | play the character again |
| `Tab` or `?` | show the codes of the lesson's characters |
| `↑` / `↓` | faster / slower |
| `←` / `→` | switch between by ear and silent |
| `Enter` | continue |
| `Esc` | back to the chat |

### Commands

| Command | What it does |
| --- | --- |
| `/morse` | open the pane (and let it open by itself again this session) |
| `/morse help` | how to practise, step by step |
| `/morse mode ear` · `/morse mode silent` | choose the mode |
| `/morse speed 18` | set the speed, 5–30 WPM (default 15) |
| `/morse groups off` · `/morse groups on` | by ear, keep to single characters · climb from singles to groups of five (the default) |
| `/morse auto off` · `/morse auto on` | stop or resume opening the pane while Claude works |
| `/morse reset` | start the course over (asks you to confirm with `/morse reset confirm`) |

## Troubleshooting

- **The pane doesn't appear by itself.** It only does in the fullscreen layout from 144 columns, and not after you closed it in this session. Run `/morse`; check `/morse auto on`.
- **No sound.** Sound needs macOS. If playback fails, the trainer switches to silent mode for that session and says so; the next session tries sound again.
- **Keys do nothing, or land in the chat prompt.** The pane takes keys only while it has the focus: `Ctrl+X Tab` or click it. A pane without the focus says so on its first line.
- **"Switch the keyboard layout to EN".** You typed a character that isn't on a QWERTY/ЙЦУКЕН key; switch the layout.

## Privacy

Everything stays on your machine. The plugin makes no network requests; your progress and settings live in the plugin's own store in your Claude Code configuration folder. It never reads your prompts or Claude's answers — it only listens for whether Claude is busy.

## Development

```sh
claude plugin test plugins/morse       # tests
claude plugin validate plugins/morse   # manifest, hooks scan, strict type check
claude plugin validate .               # the marketplace
```

Try a working copy in a session: `claude --plugin-dir plugins/morse`.

Design and plan: [`docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md`](docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md), [`docs/superpowers/plans/2026-12-01-console-morse-plugin.md`](docs/superpowers/plans/2026-12-01-console-morse-plugin.md).

## License

[MIT](LICENSE) © 2026 Andrei Tonevitskii
