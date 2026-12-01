// Draws the Morse pane from the session state. Display only: no `$` calls here.

import type { Elements, RenderSurface } from 'claude-code'
import { answersToUnlock, lessonChars, localDate, MAX_GROUP, streakDays, windowAccuracy } from '../src/course'
import { codeOf } from '../src/morse'
import { isGroup, matchedPositions } from '../src/trainer'
import type { MorseSession } from '../types'

export type PaneElements = Elements[RenderSurface]

/** A code drawn with the dot and dash glyphs the course uses: `-.-` → `─·─`. */
export const drawCode = (code: string) => code.replaceAll('.', '·').replaceAll('-', '─')

export const INTRO = [
  'Every character is a mix of short (·) and long (─) signals.',
  'A dash is three dots long: K = ─·─, M = ──.',
  'You learn by the Koch method: two characters first, then one at a time.',
  'By ear: a character plays — press its key. Then pairs, threes… up to five: type them all.',
  'Silent: a character is shown — type its code with . and -, then Enter.',
  'Hints any time: Tab.   Press Enter to start.',
]

/** Shown first while the pane lacks the focus: until then every key goes to the chat. */
export const FOCUS_HINT = 'Keys go to the chat — Ctrl+X Tab or click here to practise'

export const KEYS = 'space replay · tab hints · ↑↓ speed · ←→ mode · esc chat'

type Line = { text: string; color?: 'success' | 'error' | 'warning' | 'subtle'; bold?: boolean; dim?: boolean }

export function paneLines(session: MorseSession, today: string, isFocused: boolean): Line[] {
  const { trainer: t, prefs, progress } = session
  const lines: Line[] = []

  if (!isFocused) lines.push({ text: FOCUS_HINT, color: 'warning', bold: true })

  if (t.pausedByClaude) {
    lines.push({
      text: t.claude === 'waiting'
        ? 'Claude is waiting for you — answer in the chat'
        : 'Claude is done — Esc to return to the chat',
      color: 'warning',
      bold: true,
    })
  }
  if (t.notice) lines.push({ text: t.notice, color: 'warning' })

  if (t.screen === 'intro') {
    lines.push(...INTRO.map(text => ({ text })))
  } else if (t.screen === 'card' && t.card) {
    lines.push({ text: `New character: ${t.card}   ${drawCode(codeOf(t.card) ?? '')}`, bold: true })
    lines.push({ text: `Press ${t.card} to start${prefs.mode === 'ear' ? ' · space replays it' : ''}.`, dim: true })
  } else if (t.target === null) {
    lines.push({ text: 'Press Enter to start.' })
  } else {
    const slots = [...t.target].map((_, i) => t.typed.charAt(i) || '_').join(' ')
    lines.push(isGroup(t.target)
      ? { text: `♪ Group of ${t.target.length} — type what you hear: ${slots}` }
      : prefs.mode === 'ear'
        ? { text: '♪ Listen… then press the character.' }
        : { text: `Character ${t.target} — type its code (. dot, - dash, Enter)` })
    if (!isGroup(t.target) && prefs.mode === 'silent') {
      // The keys as typed, then the same code in the course's glyphs.
      const cursor = t.awaitingNext ? '' : '_'
      const glyphs = t.typed === '' ? '' : `   ${drawCode(t.typed)}`
      lines.push({ text: `Your code: ${t.typed}${cursor}${glyphs}`, bold: true })
    }
    const f = t.feedback
    if (f?.kind === 'correct') lines.push({ text: '✓', color: 'success', bold: true })
    if (f?.kind === 'wrong') {
      lines.push({
        text: `✗ That was ${f.expected}: ${drawCode(codeOf(f.expected) ?? '')}`,
        color: 'error',
        bold: true,
      })
    }
    if (f?.kind === 'hinted') lines.push({ text: `${f.correct ? '✓' : '✗'} hinted — doesn't count toward the next character`, color: 'subtle' })
    if (f?.kind === 'group') lines.push(...groupFeedback(f))
    if (t.awaitingNext) lines.push({ text: 'Enter — next', dim: true })
  }

  if (t.hintOpen && t.screen === 'exercise') {
    lines.push({ text: lessonChars(progress).map(c => `${c} ${drawCode(codeOf(c) ?? '')}`).join('   '), color: 'subtle' })
  }

  const accuracy = windowAccuracy(progress)
  const climbing = prefs.mode === 'ear' && prefs.ladder
  const step = progress.groupLength
  const toNext = answersToUnlock(progress, climbing)
  lines.push({
    text: [
      `Lesson ${progress.unlocked - 1}: ${lessonChars(progress).join(' ')}`,
      `${prefs.wpm} WPM`,
      prefs.mode === 'ear' ? 'by ear' : 'silent',
      ...(climbing ? [`step ${step}/${MAX_GROUP}: ${stepName(step)}`] : []),
      accuracy === null ? '—' : `${Math.round(accuracy * 100)} %`,
      toNext === 0 ? 'all characters unlocked' : `${toNext} to the next ${climbing && step < MAX_GROUP ? 'step' : 'character'}`,
      `${streakDays(progress, today)}-day streak`,
    ].join(' · '),
    dim: true,
  })
  lines.push({ text: KEYS, dim: true })
  return lines
}

const stepName = (length: number) => (length === 1 ? 'singles' : length === 2 ? 'pairs' : `groups of ${length}`)

/** A scored group: ✓, or ✗ with what was typed and the code of every character missed. */
function groupFeedback(f: { expected: string; typed: string; hinted: boolean }): Line[] {
  const matched = matchedPositions(f.expected, f.typed)
  const missed = [...f.expected].flatMap((c, i) => matched[i] ? [] : [`${i + 1} ${c} ${drawCode(codeOf(c) ?? '')}`])
  const mark = f.typed === f.expected ? '✓' : '✗'
  if (f.hinted) return [{ text: `${mark} ${f.expected} hinted — doesn't count toward the next character`, color: 'subtle' }]
  if (missed.length === 0) return [{ text: `${mark} ${f.expected}`, color: 'success', bold: true }]
  return [
    { text: `${mark} ${f.expected} — you typed ${f.typed.padEnd(f.expected.length, '_')}`, color: 'error', bold: true },
    { text: `Missed: ${missed.join('  ·  ')}`, color: 'error' },
  ]
}

export function drawPane(session: MorseSession, isFocused: boolean, elements: PaneElements) {
  const { Box, Text } = elements
  return (
    <Box flexDirection="column">
      {paneLines(session, localDate(new Date()), isFocused).map(line => (
        <Text color={line.color} bold={line.bold} dimColor={line.dim}>{line.text}</Text>
      ))}
    </Box>
  )
}
