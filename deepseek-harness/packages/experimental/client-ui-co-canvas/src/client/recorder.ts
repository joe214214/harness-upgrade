/** Microphone capture for one utterance, delivered as the 16 kHz mono PCM16 WAV that speech recognizers take. */

const RATE = 16_000

/**
 * Encode mono samples as a canonical 44-byte-header WAV.
 * @param samples - samples in [-1, 1] at `rate`.
 * @param rate - their sample rate.
 * @returns WAV bytes at 16 kHz.
 */
export function encodeWave(samples: Float32Array, rate: number): Uint8Array {
  const length = Math.floor(samples.length * RATE / rate)
  const out = new DataView(new ArrayBuffer(44 + length * 2))
  const ascii = (offset: number, text: string): void => { for (let i = 0; i < text.length; i++) out.setUint8(offset + i, text.charCodeAt(i)) }
  ascii(0, 'RIFF'); out.setUint32(4, 36 + length * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt ')
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true)
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true)
  ascii(36, 'data'); out.setUint32(40, length * 2, true)
  for (let i = 0; i < length; i++) {
    // Nearest-sample resampling: speech recognizers tolerate it, and it needs no filter state.
    const sample = Math.max(-1, Math.min(1, samples[Math.min(samples.length - 1, Math.round(i * rate / RATE))] ?? 0))
    out.setInt16(44 + i * 2, Math.round(sample * 32_767), true)
  }
  return new Uint8Array(out.buffer)
}

/**
 * Encode bytes as base64 without building one argument list per byte.
 * @param bytes - the bytes.
 * @returns base64 text.
 */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** One utterance being recorded. The microphone is held only between `start` and `stop`. */
export class VoiceRecorder {
  private stream: MediaStream | undefined
  private audio: AudioContext | undefined
  private readonly chunks: Float32Array[] = []

  /**
   * Ask for the microphone and begin recording.
   * @throws DOMException when the user or the browser refuses the microphone.
   */
  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
    this.audio = new AudioContext()
    const source = this.audio.createMediaStreamSource(this.stream)
    const tap = this.audio.createScriptProcessor(4096, 1, 1)
    tap.onaudioprocess = (event) => { this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0))) }
    source.connect(tap)
    tap.connect(this.audio.destination)
  }

  /**
   * Stop recording and release the microphone.
   * @returns the utterance as base64 WAV, or undefined when nothing was recorded.
   */
  async stop(): Promise<string | undefined> {
    const rate = this.audio?.sampleRate ?? RATE
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    await this.audio?.close()
    this.stream = undefined
    this.audio = undefined
    const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    if (total < rate / 5) return undefined
    const samples = new Float32Array(total)
    let offset = 0
    for (const chunk of this.chunks) { samples.set(chunk, offset); offset += chunk.length }
    return toBase64(encodeWave(samples, rate))
  }
}
