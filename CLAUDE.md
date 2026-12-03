# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Claude Code mod (function-hooks plugin) that teaches Morse code in a pane next to the chat while Claude works.

## Conventions

- **All docs, instructions, code comments and commit messages are in English.**
- The repository root is a plugin marketplace (`.claude-plugin/marketplace.json`); the plugin is in `plugins/morse-trainer/`.
- Pure logic (code table, timing, WAV rendering, course) stays free of the Claude Code API so it can be tested on its own.
- Letters and digits only (36 characters), international codes; the Koch order is the usual one with punctuation removed.
- How progress works (Koch window, the by-ear ladder, two windows) is described in `README.md` under "How you progress"; keep it in step with `src/course.ts`.
- `README.md` "Privacy and what the plugin hooks" lists every hook and `$` call of `hooks/register.ts`; keep it in step with what `claude plugin validate` reports under `hooks:` and `calls:`.

## Build and test

```
claude plugin test plugins/morse-trainer       # all tests
claude plugin validate plugins/morse-trainer   # manifest, hooks scan, strict type check (noUncheckedIndexedAccess)
```

## Gotchas (mod API, Claude Code 2.1.333)

- The test kit's `$` only raises events; test hooks can't call `$`. Test `$`-level code through the plugin's own hooks (`command.run`, `session.state`, `ui.render`), answering `$` calls beneath with `on('<call>', () => ({ value }))` (`hooks/testkit.ts` has a memory store). `ui.key` and `ui.close` can't be raised in tests.
- The hooks scan must see every `$` call and state read: `read`/`update` only on an atom declared in the same file (`hooks/register.ts`), matcher values as string literals.
- The plugin directory reads `$` only as a plain `$.noun.method(...)` call, in `read`/`update`, or passed whole to a function declared at the top level of the file that declares the hooks. So every function that takes `$` stays in `hooks/register.ts`; `src/` and `hooks/pane.tsx` never see `$`. In that file no local variable or parameter may share a name with such a function or with `read`, `update`, `atom` or `on`, and `claude-code` is imported only by name (`import { … }`, `import type { … }`).
- The `$.state` contract (`types/index.d.ts`) must not import anything; it mirrors the `src/` types.
- An unanswered `$` call rejects in tests; a test hook that throws is only "skipped".
