// Picks the next exercise character.

import { lessonChars, newestChar, type Progress } from './course'

/**
 * A character from the lesson: never the same one three times in a row; the newest one about a
 * third of the time; otherwise weighted toward characters with more wrong answers.
 */
export function nextChar(p: Progress, recent: string[], random: () => number): string {
  const lastTwo = recent.slice(-2)
  const blocked = lastTwo.length === 2 && lastTwo[0] === lastTwo[1] ? lastTwo[0] : undefined
  const candidates = lessonChars(p).filter(c => c !== blocked)
  const newest = newestChar(p)
  if (random() < 1 / 3 && candidates.includes(newest)) return newest

  const weights = candidates.map(c => {
    const s = p.stats[c]
    if (!s) return 1
    const correct = s.ear.correct + s.silent.correct
    const wrong = s.ear.wrong + s.silent.wrong
    const answered = correct + wrong
    return 1 + 3 * (answered === 0 ? 0 : wrong / answered)
  })
  let pick = random() * weights.reduce((a, b) => a + b, 0)
  for (const [i, candidate] of candidates.entries()) {
    pick -= weights[i] ?? 0
    if (pick < 0) return candidate
  }
  return candidates.at(-1) ?? newest
}

/** `length` characters drawn one by one with `nextChar`; the two characters before the group count too. */
export function nextGroup(p: Progress, recent: string[], random: () => number, length: number): string {
  const drawn = recent.slice(-2)
  for (let i = 0; i < length; i++) drawn.push(nextChar(p, drawn.slice(-2), random))
  return drawn.slice(-length).join('')
}
