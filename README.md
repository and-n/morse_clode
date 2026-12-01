# morse_clode

A Morse code trainer that lives in the Claude Code console. While Claude works on your task, a pane next to the chat teaches you Morse — by ear or silently — with the Koch method, and pauses when Claude is done.

Letters A–Z and digits 0–9.

## Install

```
/plugin install morse --marketplace and-n/morse_clode
```

From a local clone instead:

```
claude plugin marketplace add ~/code/morse
/plugin install morse@morse-clode
```

Requires a Claude Code build with mods (function hooks), 2.1.333 or later. Sound plays on macOS only; elsewhere the trainer runs in silent mode.

## How it works

- **When Claude starts working**, the pane opens beside the chat by itself — in Claude Code's fullscreen layout, from 144 columns. On the main screen (or a narrower terminal) the status line shows `Morse: /morse` instead. The pane never takes the keyboard by itself: switch to it with `Ctrl+X Tab` or a click, and back to the chat with `Esc`.
- **When Claude is done or needs you**, the exercise pauses and the pane says so.
- **First run:** a short introduction. Every new character starts with a card: the character, its code, and (by ear) the sound three times.
- **By ear:** a character plays; press its key. **Silent:** a character is shown; type its code with `.` and `-`, then `Enter`.
- **Koch method:** you start with K and M; the next character unlocks once 18 of your last 20 answers are correct. Answers given with the hints open don't count.
- A Russian keyboard layout works too: keys are read by position.

| Key | Action |
| --- | --- |
| `Space` | play again |
| `Tab` or `?` | show the codes of the lesson's characters |
| `↑` / `↓` | faster / slower (5–30 WPM) |
| `←` / `→` | switch between by ear and silent |
| `Enter` | continue |
| `Esc` | back to the chat |

### Commands

- `/morse` — open the pane (also turns auto-open back on for this session)
- `/morse mode ear|silent`
- `/morse speed <5–30>`
- `/morse auto on|off` — open by itself while Claude works
- `/morse reset` — start the course over (asks for `/morse reset confirm`)

## Development

```
claude plugin test plugins/morse       # tests
claude plugin validate plugins/morse   # manifest, hooks scan, strict type check
claude plugin validate .               # the marketplace
```

Design: `docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md`. Plan: `docs/superpowers/plans/2026-12-01-console-morse-plugin.md`.
