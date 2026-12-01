import { expect, test } from 'claude-code/testing'
import { base64, encodeWav, PEAK, renderSamples, SAMPLE_RATE } from './wav'

test('base64 matches RFC 4648 vectors', () => {
  const enc = (s: string) => base64(new TextEncoder().encode(s))
  expect(enc('')).toBe(''); expect(enc('f')).toBe('Zg=='); expect(enc('fo')).toBe('Zm8=')
  expect(enc('foo')).toBe('Zm9v'); expect(enc('foobar')).toBe('Zm9vYmFy')
})
test('K at 15 WPM: length, silence in the gap, click-free', () => {
  const s = renderSamples('K', 15)
  expect(s.length).toBe(16979)
  expect(s[0]).toBe(0)
  expect(s.slice(5292, 7056).every(v => v === 0)).toBe(true)
  expect(Math.max(...Array.from(s, Math.abs)) <= PEAK).toBe(true)
  expect(Math.max(...Array.from(s.slice(220, 5070), Math.abs)) >= 15500).toBe(true)
  let step = 0
  for (let i = 1; i < s.length; i++) step = Math.max(step, Math.abs(s[i] - s[i - 1]))
  expect(step <= 3000).toBe(true)
})
test('WAV header is 16-bit PCM mono', () => {
  const bytes = encodeWav(new Int16Array([1, -1, 2]))
  const v = new DataView(bytes.buffer)
  const tag = (o: number) => String.fromCharCode(...bytes.slice(o, o + 4))
  expect(tag(0)).toBe('RIFF'); expect(tag(8)).toBe('WAVE'); expect(tag(12)).toBe('fmt '); expect(tag(36)).toBe('data')
  expect(v.getUint32(4, true)).toBe(36 + 6)
  expect(v.getUint16(20, true)).toBe(1); expect(v.getUint16(22, true)).toBe(1)
  expect(v.getUint32(24, true)).toBe(SAMPLE_RATE); expect(v.getUint32(28, true)).toBe(SAMPLE_RATE * 2)
  expect(v.getUint16(32, true)).toBe(2); expect(v.getUint16(34, true)).toBe(16)
  expect(v.getUint32(40, true)).toBe(6); expect(v.getInt16(46, true)).toBe(-1)
  expect(bytes.length).toBe(44 + 6)
})
