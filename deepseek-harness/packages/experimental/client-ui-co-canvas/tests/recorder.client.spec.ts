import { describe, expect, it } from 'vitest'
import { Segmenter, encodeWave, toBase64 } from '../src/client/recorder.ts'

const RATE = 16_000
/** About 32 ms, as the browser delivers them. */
const FRAME = 512

/** Frames of a tone at one loudness, or of faint noise. */
function frames(seconds: number, level: number): Float32Array[] {
  const out: Float32Array[] = []
  for (let n = 0; n < Math.ceil(seconds * RATE / FRAME); n++) {
    out.push(Float32Array.from({ length: FRAME }, (_, i) => level * Math.sin(2 * Math.PI * 220 * (n * FRAME + i) / RATE)))
  }
  return out
}

/** Feed frames and collect the utterances that end. */
function run(segmenter: Segmenter, input: Float32Array[]): Float32Array[] {
  return input.flatMap((frame) => {
    const utterance = segmenter.feed(frame)
    return utterance === undefined ? [] : [utterance]
  })
}

describe('hands-free listening', () => {
  it('cuts speech into one utterance per pause and keeps the syllable before speech was noticed', () => {
    const segmenter = new Segmenter(RATE)
    const quiet = 0.002
    const heard = run(segmenter, [
      ...frames(1, quiet), ...frames(1.2, 0.2), ...frames(1.2, quiet), ...frames(0.8, 0.2), ...frames(1.2, quiet),
    ])
    expect(heard).toHaveLength(2)
    // Each utterance holds its speech, the pause that ended it, and a little of what came before.
    expect(heard[0]!.length / RATE).toBeGreaterThan(1.2 + 0.9)
    expect(heard[0]!.length / RATE).toBeLessThan(1.2 + 0.9 + 0.6)
    expect(heard[1]!.length / RATE).toBeGreaterThan(0.8 + 0.8)
  })

  it('ignores a click or a cough, steady room noise, and what it hears while muted', () => {
    const segmenter = new Segmenter(RATE)
    // A burst shorter than speech.
    expect(run(segmenter, [...frames(1, 0.002), ...frames(0.13, 0.3), ...frames(1.5, 0.002)])).toEqual([])
    // Loud but steady noise raises the floor that speech has to clear.
    expect(run(segmenter, frames(3, 0.011))).toEqual([])
    // Speech cut off by a reset, as while the computer itself speaks, is dropped.
    run(segmenter, frames(0.6, 0.2))
    segmenter.reset()
    expect(run(segmenter, frames(1.5, 0.002))).toEqual([])
  })

  it('lets the user talk over the computer only by being clearly louder for longer, so its own voice does not start an utterance', () => {
    const over = new Segmenter(RATE)
    const hear = (input: Float32Array[]) => input.map(frame => over.feed(frame, true))
    // The computer's voice as the microphone picks it up, and a short loud sound: neither counts.
    hear([...frames(1, 0.002), ...frames(1, 0.025)])
    expect(over.hearing).toBe(false)
    hear([...frames(0.2, 0.2), ...frames(0.5, 0.002)])
    expect(over.hearing).toBe(false)
    // The user speaking up does.
    hear(frames(0.5, 0.2))
    expect(over.hearing).toBe(true)
  })

  it('ends an utterance that never pauses, so a held microphone cannot grow without bound', () => {
    const heard = run(new Segmenter(RATE), [...frames(0.5, 0.002), ...frames(22, 0.2)])
    expect(heard).toHaveLength(1)
    expect(heard[0]!.length / RATE).toBeLessThan(21)
  })

  it('encodes samples as 16 kHz mono 16-bit WAV at any input rate', () => {
    const wave = encodeWave(Float32Array.from({ length: 48_000 }, () => 0.5), 48_000)
    const view = new DataView(wave.buffer)
    expect(String.fromCharCode(...wave.subarray(0, 4))).toBe('RIFF')
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(22, true)).toBe(1)
    expect(wave.byteLength).toBe(44 + 16_000 * 2)
    expect(view.getInt16(44, true)).toBe(Math.round(0.5 * 32_767))
    expect(atob(toBase64(wave)).length).toBe(wave.byteLength)
  })
})
