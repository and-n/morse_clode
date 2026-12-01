// International Morse code for letters and digits, and PARIS timing.
// Codes mirror the Tapper app's MorseCore; the Koch order is Tapper's without punctuation.

export type MorseElement = '.' | '-'

/** `[character, code]` in table order: A–Z, then 1…9, 0. */
export const LATIN: ReadonlyArray<readonly [string, string]> = [
  ['A', '.-'], ['B', '-...'], ['C', '-.-.'], ['D', '-..'], ['E', '.'], ['F', '..-.'],
  ['G', '--.'], ['H', '....'], ['I', '..'], ['J', '.---'], ['K', '-.-'], ['L', '.-..'],
  ['M', '--'], ['N', '-.'], ['O', '---'], ['P', '.--.'], ['Q', '--.-'], ['R', '.-.'],
  ['S', '...'], ['T', '-'], ['U', '..-'], ['V', '...-'], ['W', '.--'], ['X', '-..-'],
  ['Y', '-.--'], ['Z', '--..'],
  ['1', '.----'], ['2', '..---'], ['3', '...--'], ['4', '....-'], ['5', '.....'],
  ['6', '-....'], ['7', '--...'], ['8', '---..'], ['9', '----.'], ['0', '-----'],
]

/** The order in which the Koch method introduces characters. */
export const KOCH_ORDER = 'KMURESNAPTLWIJZFOYVG5Q92H38B47C1D60X'

const codeByChar = new Map(LATIN)
const charByCode = new Map(LATIN.map(([char, code]) => [code, char] as const))

/** The code for one character, ignoring case; `undefined` for anything else. */
export function codeOf(char: string): string | undefined {
  if ([...char].length !== 1) return undefined
  const upper = char.toUpperCase()
  if ([...upper].length !== 1) return undefined // e.g. "ß" uppercases to "SS"
  return codeByChar.get(upper)
}

/** The character a code spells, if any. */
export function charOf(code: string): string | undefined {
  return charByCode.get(code)
}

/** PARIS timing: one unit in seconds. */
export function unitSeconds(wpm: number): number {
  return 1.2 / wpm
}

export type Segment = { start: number; duration: number; element: MorseElement }

/**
 * Places text on a timeline: dot 1 unit, dash 3, gap inside a letter 1, between letters 3,
 * any whitespace run between letters 7. Unknown characters are skipped; leading and
 * trailing whitespace is ignored.
 */
export function segments(text: string, wpm: number): Segment[] {
  const unit = unitSeconds(wpm)
  const result: Segment[] = []
  let time = 0
  let hasLetter = false
  let wordGapPending = false

  for (const char of text) {
    if (/\s/.test(char)) {
      if (hasLetter) wordGapPending = true
      continue
    }
    const code = codeOf(char)
    if (code === undefined) continue
    if (hasLetter) time += (wordGapPending ? 7 : 3) * unit
    wordGapPending = false
    let first = true
    for (const symbol of code) {
      if (!first) time += unit
      first = false
      const element = symbol as MorseElement
      const duration = element === '.' ? unit : 3 * unit
      result.push({ start: time, duration, element })
      time += duration
    }
    hasLetter = true
  }
  return result
}
