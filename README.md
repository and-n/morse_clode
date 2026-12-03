<img src="plugins/morse-trainer/.claude-plugin/icon.png" alt="" width="96">

# Morse for Claude Code

**Your agent is busy. Make your waiting time useful: learn Morse code.** This Claude Code plugin opens a small trainer pane beside the chat while Claude works on your task. It pauses when Claude is done. You learn by ear or silently, with the Koch method, right in the terminal.

```
┌ Morse ─────────────────────────────────────────────────────────┐
│ ♪ Group of 2 — type what you hear: K _                         │
│ Lesson 3: K M U R · 15 WPM · by ear · step 2/5: pairs · 88 % · │
│ 3 to the next step · 4-day streak                              │
│ space replay · tab hints · ↑↓ speed · ←→ mode · esc chat       │
└────────────────────────────────────────────────────────────────┘
```

## Why learn Morse while you wait?

- **You already have the time.** Each task you give Claude leaves you a few minutes of waiting. Most of us spend them scrolling a feed. Spend them learning a skill instead: a minute here and two minutes there soon add up to the whole alphabet.
- **Short sessions suit Morse.** Morse is a rhythm, not a table you memorize. A rhythm sticks with short, frequent practice, and the gaps between your prompts are just that.
- **It stops when Claude does.** It never pulls you into a rabbit hole. The pane pauses the moment Claude finishes or needs you, so you return to the chat without losing your place.
- **A trick your friends will remember.**
  - Tap a secret message on the table.
  - Blink one with a flashlight.
  - Hear the hidden message in a film's soundtrack.
  - Read the beeps everyone else just hears.

  `··· ─── ···` is only the start.
- **A way into radio.** Morse is still on the air on the amateur radio bands. The Koch method used here is a common way radio amateurs learn it.

Ready to start? Install it with `/plugin install morse-trainer --marketplace and-n/morse_clode`, give Claude a task, and meet K and M.

## What you get

- **By ear or silent.** By ear, a character plays and you press its key. Silent, a character is shown and you type its code with `.` and `-`.
- **Koch method.** You start with K and M at full speed. A new character joins once you know the ones you have.
- **Step by step.** By ear, each lesson climbs from single characters to pairs, threes, fours and fives before the next character comes.
- **Made for beginners.** There is a short introduction and a card for every new character with its code and sound. The codes are one key away.
- **Stays out of your way.** It never takes the keyboard by itself, and it remembers your progress across sessions.
- **Range.** Letters A–Z and digits 0–9, at 5–30 WPM. A Russian keyboard layout works too, because keys are read by position.

## Requirements

- Claude Code **2.1.333 or later**, which runs plugins with function hooks.
- **macOS for sound**, played with `afplay`. On Linux and Windows the trainer runs silent.
- To open by itself, the pane needs Claude Code's **fullscreen layout** and a terminal at least **144 columns** wide. Fullscreen is the default, but not under tmux or with `CLAUDE_CODE_NO_FLICKER=0`. Anywhere else, open the pane with `/morse`.

## Install

In Claude Code:

```
/plugin install morse-trainer --marketplace and-n/morse_clode
```

Or from your shell, then start a new session:

```sh
claude plugin marketplace add and-n/morse_clode
claude plugin install morse-trainer@morse-clode
```

`claude plugin list` then shows `morse-trainer@morse-clode`, and `/morse` opens the pane.

**Update:**

```sh
claude plugin marketplace update morse-clode
claude plugin update morse-trainer@morse-clode
```

Then run `/reload-plugins` in any session that is already open.

**Uninstall:**

```sh
claude plugin uninstall morse-trainer@morse-clode
claude plugin marketplace remove morse-clode
```

## How to practise

You answer **in the Morse pane, not in the chat prompt**. The pane takes your keys only while it has the focus. Until then, its first line says *Keys go to the chat — Ctrl+X Tab or click here to practise*.

1. **Give Claude a task.** While Claude works, the pane appears beside the chat. If the pane can't open by itself, the status line shows `Morse: /morse`; run `/morse`.
2. **Focus the pane** with `Ctrl+X Tab` (press `Ctrl+X`, release, then `Tab`) or with a click. The first time, read the introduction and press `Enter`.
3. **Meet the character.** Each new character starts with a card that shows its code and plays it. Press that character to go on.
4. **Answer.**
   - *By ear* (the default): a character plays. Press its key, e.g. `K`. `Space` plays it again.
   - *A group* (by ear, from step 2): two to five characters play as one stream. Type them all, e.g. `KM`.
     - The last character you type checks the group; `Enter` checks it early.
     - A dropped or extra character costs only that one.
     - A wrong group plays again and shows the codes of the characters you missed.
   - *Silent* (switch with `←` / `→`): a character is shown. Type its code, e.g. `-.-` for K, then press `Enter`.
5. **Stuck?** `Tab` shows the codes of the lesson's characters, and `Tab` again hides them. Answers given while the codes are shown don't count.
6. **Go back to the chat** with `Esc` at any time. When Claude is done or waiting for you, the pane says so and stops giving exercises. Press `Enter` in the pane to keep practising.

`/morse help` prints these steps in the chat.

### Keys

These keys work while the pane has the focus.

| Key | Action |
| --- | --- |
| a letter or digit | answer by ear; in a group, the next character |
| `.` `-` | type a code (silent) |
| `Backspace` | erase the last dot, dash or character |
| `Enter` | check your answer, or go on to the next exercise |
| `Space` | play it again |
| `Tab` or `?` | show or hide the codes of the lesson's characters |
| `↑` / `↓` | faster / slower |
| `←` / `→` | switch between by ear and silent |
| `Esc` | back to the chat |

### Commands

| Command | What it does |
| --- | --- |
| `/morse` | open the pane, and let it open by itself again this session |
| `/morse help` | how to practise, step by step |
| `/morse mode ear` · `/morse mode silent` | choose the mode |
| `/morse speed 18` | set the speed, 5–30 WPM (default 15) |
| `/morse groups off` · `/morse groups on` | by ear: stay on single characters · climb to groups of five (the default) |
| `/morse auto off` · `/morse auto on` | stop or resume opening the pane while Claude works |
| `/morse reset` | start the course over (confirm with `/morse reset confirm`) |

## How you progress

The trainer looks at your **last 20 answers**, and **18 right** moves you on.
- Each character of a group counts as one answer.
- Answers given while the codes are shown (`Tab`) don't count.

**By ear,** each lesson is a ladder of five steps: singles → pairs → threes → fours → fives.
- 18 of 20 moves you up a step, and the count starts over.
- 18 of 20 on fives opens the next character. The ladder then starts again from singles.

**Silent, or by ear with `/morse groups off`,** there are no steps: 18 of 20 opens the next character.

The ladder and single-character practice keep separate counts. Switching between them costs you nothing.

The bottom line of the pane shows where you are:

```
Lesson 3: K M U R · 15 WPM · by ear · step 2/5: pairs · 88 % · 3 to the next step · 4-day streak
```

In this example:
- **88 %** is how many of your last 20 answers were right.
- **3 to the next step** is the fewest right answers that get you there. Each mistake adds more.

## Troubleshooting

- **The pane doesn't appear by itself.**
  - It opens by itself only in the fullscreen layout from 144 columns.
  - It doesn't reopen in a session where you closed it.
  - Run `/morse`, and check that `/morse auto on` is set.
- **There is no sound.** Sound needs macOS. If playback fails, the trainer switches to silent mode for that session and says so. The next session tries sound again.
- **Keys do nothing, or land in the chat prompt.** Focus the pane with `Ctrl+X Tab` or a click. Until it has the focus, its first line says so.
- **Progress doesn't move.**
  - Check that the codes strip is hidden. Answers given while it is shown don't count; press `Tab` to hide it.
  - Check that the pane has the focus.
- **The pane says "Switch the keyboard layout to EN".** You typed a character that isn't on a QWERTY or ЙЦУКЕН key. Switch the layout.

## Privacy and what the plugin hooks

Everything stays on your machine. The plugin is a Claude Code mod: one hooks module, `plugins/morse-trainer/hooks/register.ts`, that Claude Code runs inside itself. Here is all of what it hooks and what it calls.

### Hooks

| Event | What the plugin does there |
| --- | --- |
| `session.start` | Registers `/morse`. Loads your settings and progress. Checks the platform, to know whether sound can play. |
| `command.run` for `/morse` | Answers `/morse` and its subcommands. No other command is touched. |
| `session.state` | Learns whether Claude is busy, waiting for you or done. It opens the pane while Claude works, and pauses the trainer when Claude finishes or needs you. |
| `ui.render` for the status line | Reads only whether the layout is fullscreen, then draws the status line as before. |
| `ui.render` for its own pane | Draws the Morse pane. |
| `ui.key` for its own pane | Gets keys only while its pane has the focus. Keys with `Ctrl` or `Cmd`, and keys the trainer doesn't use (such as `Esc`), go on to Claude Code unchanged. |
| `ui.close` | When you close the Morse pane, it remembers not to reopen it in this session. Closing any other pane is passed on untouched. |

### Calls

- **`$.ui`**
  - `open`, `panes` and `resolve`: open, find and draw its own pane.
  - `status`: shows `Morse: /morse` in the status line when the pane can't open by itself.
- **`$.audio.play`**: plays the Morse clips. They are WAV sound rendered by the plugin itself. Claude Code plays them on macOS only.
- **`$.store`**: keeps your settings and progress between sessions, in the plugin's own store in your Claude Code configuration folder.
  - Settings: mode, speed, auto-open, groups, and whether you've seen the introduction.
  - Progress: open characters, the current step, your last answers, per-character tallies and practice days.
- **`$.state`**: keeps the trainer's state for this session.
- **`$.clock`**: times the pause before the next exercise, and dates your practice days for the streak.
- **`$.command.register`**: adds `/morse`.
- **`$.session.info`**: reads the platform.

### What it never does

- Reads your prompts, Claude's answers, tool calls or your files.
- Makes network requests.
- Starts processes of its own.
- Calls a model.
- Changes Claude Code's settings or permissions.

## Development

```sh
claude plugin test plugins/morse-trainer       # tests
claude plugin validate plugins/morse-trainer   # manifest, hooks scan, strict type check
claude plugin validate .                       # the marketplace
claude --plugin-dir plugins/morse-trainer      # a session with your working copy
```

- **`plugins/morse-trainer/src/`** is pure logic: the codes, timing, WAV rendering, the course and the trainer. It has no Claude Code API, so it can be tested on its own.
- **`plugins/morse-trainer/hooks/`** is the Claude Code side: the pane, keys, commands and the store shared between sessions.

## License

[MIT](LICENSE) © 2026 Andrei Tonevitskii
