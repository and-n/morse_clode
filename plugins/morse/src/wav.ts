// Renders Morse text to a 16-bit PCM mono WAV, built in plain TypeScript (no Node, no DOM).

import { segments } from './morse'

export const SAMPLE_RATE = 22050
export const PEAK = 16000
const RAMP_SECONDS = 0.005
const TAIL_SECONDS = 0.05

/**
 * A sine inside each keyed element, silence elsewhere. Each element fades in and out linearly
 * over 5 ms (shorter for very short elements) so there are no clicks; the buffer runs 50 ms
 * past the last element.
 */
export function renderSamples(text: string, wpm: number, frequency = 600, sampleRate = SAMPLE_RATE): Int16Array {
  const parts = segments(text, wpm)
  if (parts.length === 0) return new Int16Array(0)
  const lastEnd = Math.max(...parts.map(p => p.start + p.duration))
  const samples = new Int16Array(Math.ceil((lastEnd + TAIL_SECONDS) * sampleRate))
  const omega = (2 * Math.PI * frequency) / sampleRate
  const rampSamples = Math.max(1, Math.round(RAMP_SECONDS * sampleRate))

  for (const part of parts) {
    const first = Math.max(0, Math.round(part.start * sampleRate))
    const last = Math.min(samples.length, Math.round((part.start + part.duration) * sampleRate))
    const length = last - first
    if (length <= 0) continue
    const ramp = Math.min(rampSamples, Math.max(1, Math.floor(length / 2)))
    for (let index = first; index < last; index++) {
      const k = index - first
      const gain = Math.min(1, Math.min(k, length - k) / ramp)
      samples[index] = Math.round(PEAK * gain * Math.sin(omega * index))
    }
  }
  return samples
}

/** Wraps samples in a RIFF/WAVE container: PCM, 16-bit, mono. */
export function encodeWav(samples: Int16Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2
  const bytes = new Uint8Array(44 + dataBytes)
  const view = new DataView(bytes.buffer)
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < 4; i++) bytes[offset + i] = text.charCodeAt(i)
  }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  tag(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i], true)
  return bytes
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Standard base64 with padding (RFC 4648). */
export function base64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const triple = (a << 16) | (b << 8) | c
    out += ALPHABET[(triple >> 18) & 63] + ALPHABET[(triple >> 12) & 63]
    out += i + 1 < bytes.length ? ALPHABET[(triple >> 6) & 63] : '='
    out += i + 2 < bytes.length ? ALPHABET[triple & 63] : '='
  }
  return out
}

/** The WAV for `text` at `wpm`, base64-encoded for `$.audio.play`. */
export function wavBase64(text: string, wpm: number, frequency = 600): string {
  return base64(encodeWav(renderSamples(text, wpm, frequency)))
}
