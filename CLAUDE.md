# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Claude Code mod (function-hooks plugin) that teaches Morse code in a pane next to the chat while Claude works. Design: `docs/superpowers/specs/2026-12-01-console-morse-plugin-design.md`.

## Conventions

- **All docs, instructions, code comments and commit messages are in English.**
- The repository root is a plugin marketplace (`.claude-plugin/marketplace.json`); the plugin is in `plugins/morse/`.
- Pure logic (code table, timing, WAV rendering, course) stays free of the Claude Code API so it can be tested on its own.
- Letters and digits only (36 characters). Their codes mirror the sibling Tapper app (`~/code/Macos/tapper`, `Packages/MorseCore`); the Koch order is Tapper's with punctuation removed. Keep them in step.
