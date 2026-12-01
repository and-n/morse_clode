import { expect, test } from 'claude-code/testing'
import { charOf, codeOf, KOCH_ORDER, LATIN, segments, unitSeconds } from './morse'

const TABLE = 'A.- B-... C-.-. D-.. E. F..-. G--. H.... I.. J.--- K-.- L.-.. M-- N-. O--- P.--. Q--.- R.-. ' +
  'S... T- U..- V...- W.-- X-..- Y-.-- Z--.. 1.---- 2..--- 3...-- 4....- 5..... 6-.... 7--... 8---.. 9----. ' +
  '0-----'

test('the table matches the Tapper app, character for character', () => {
  expect(LATIN.map(([c, code]) => c + code).join(' ')).toBe(TABLE)
})
test('lookups are case-insensitive and reject multi-letter uppercases', () => {
  expect(codeOf('k')).toBe('-.-'); expect(codeOf('7')).toBe('--...'); expect(codeOf('?')).toBe(undefined)
  expect(codeOf('ß')).toBe(undefined); expect(codeOf('Ж')).toBe(undefined); expect(codeOf('KM')).toBe(undefined)
  expect(charOf('.-.-')).toBe(undefined)
  for (const [c, code] of LATIN) expect(charOf(code)).toBe(c)
})
test('Koch order has 36 distinct table characters', () => {
  expect(LATIN.length).toBe(36); expect(KOCH_ORDER.length).toBe(36); expect(new Set(KOCH_ORDER).size).toBe(36)
  for (const c of KOCH_ORDER) expect(codeOf(c) !== undefined).toBe(true)
})
test('PARIS timing', () => {
  expect(Math.abs(unitSeconds(15) - 0.08) < 1e-12).toBe(true)
})
test('segments: K, letter and word gaps, unknowns skipped', () => {
  const starts = (t: string) => segments(t, 15).map(s => Math.round(s.start * 1000))
  expect(starts('K')).toEqual([0, 320, 480])
  expect(segments('K', 15).map(s => s.element).join('')).toBe('-.-')
  expect(starts('EE')).toEqual([0, 320])
  expect(starts(' E   E ')).toEqual([0, 640])
  expect(starts('e#e')).toEqual([0, 320])
  expect(segments('', 15)).toEqual([])
})
