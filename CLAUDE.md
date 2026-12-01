# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Claude Code mod (function-hooks plugin) that teaches Morse code in a pane next to the chat while Claude works. Design: `docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md`.

## Conventions

- **All docs, instructions, code comments and commit messages are in English.**
- The repository root is a plugin marketplace (`.claude-plugin/marketplace.json`); the plugin is in `plugins/morse/`.
- Pure logic (code table, timing, WAV rendering, course) stays free of the Claude Code API so it can be tested on its own.
- Letters and digits only (36 characters). Their codes mirror the sibling Tapper app (`~/code/Macos/tapper`, `Packages/MorseCore`); the Koch order is Tapper's with punctuation removed. Keep them in step.

## Build and test

```
claude plugin test plugins/morse       # all tests
claude plugin validate plugins/morse   # manifest, hooks scan, strict type check (noUncheckedIndexedAccess)
```

## Gotchas (mod API, Claude Code 2.1.333)

- The test kit's `$` only raises events; test hooks can't call `$`. Test `$`-level code through the plugin's own hooks (`command.run`, `session.state`, `ui.render`), answering `$` calls beneath with `on('<call>', () => ({ value }))` (`hooks/testkit.ts` has a memory store). `ui.key` and `ui.close` can't be raised in tests.
- The hooks scan must see every `$` call and state read: `read`/`update` only on an atom declared in the same file (`hooks/actions.ts`), matcher values as string literals.
- The `$.state` contract (`types/index.d.ts`) must not import anything; it mirrors the `src/` types.
- An unanswered `$` call rejects in tests; a test hook that throws is only "skipped".
