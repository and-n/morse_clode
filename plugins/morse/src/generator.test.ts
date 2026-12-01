import { expect, test } from 'claude-code/testing'
import { newProgress } from './course'
import { nextChar, nextGroup } from './generator'

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

test('never the same character three times in a row', () => {
  const r = lcg(1), recent: string[] = []
  for (let i = 0; i < 3000; i++) {
    const c = nextChar(newProgress(), recent, r)
    expect(recent.length >= 2 && recent[0] === c && recent[1] === c).toBe(false)
    recent.push(c); if (recent.length > 2) recent.shift()
  }
})
test('the newest character comes up at least 30 % of the time', () => {
  const p = { ...newProgress(), unlocked: 4 }, r = lcg(2)
  let newest = 0
  for (let i = 0; i < 3000; i++) if (nextChar(p, [], r) === 'R') newest++
  expect(newest / 3000 >= 0.3).toBe(true)
})
test('weak characters come up more often than strong ones', () => {
  const t = (c: number, w: number) => ({ ear: { correct: c, wrong: w, hinted: 0 }, silent: { correct: 0, wrong: 0, hinted: 0 } })
  const p = { ...newProgress(), unlocked: 3, stats: { K: t(0, 10), M: t(10, 0) } }, r = lcg(3)
  let k = 0, m = 0
  for (let i = 0; i < 3000; i++) { const c = nextChar(p, [], r); if (c === 'K') k++; if (c === 'M') m++ }
  expect(k > 2 * m).toBe(true)
})

test('a group is five lesson characters, never three alike in a row', () => {
  const r = lcg(4), p = { ...newProgress(), unlocked: 3 }
  for (let i = 0; i < 200; i++) {
    const g = nextGroup(p, ['K', 'K'], r, 5)
    expect(g.length).toBe(5)
    expect([...g].every(c => 'KMU'.includes(c))).toBe(true)
    expect(/(.)\1\1/.test(g)).toBe(false)
    expect(g.charAt(0)).not.toBe('K')                    // the two before it count too
  }
})
