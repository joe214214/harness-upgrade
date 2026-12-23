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

/** Quietest level counted as speech, and how far above the room's noise speech must be. */
const SPEECH_FLOOR = 0.012
const SPEECH_OVER_NOISE = 3
/** Speech this long starts an utterance; this much silence ends it; this little speech is a click or a cough. */
const START_SECONDS = 0.12
const END_SECONDS = 0.9
const MIN_SPEECH_SECONDS = 0.25
const MAX_SECONDS = 20
/** To interrupt the computer's own speech, the user must be this much louder than usual, for this long. */
const BARGE_IN_LOUDER = 2.5
const BARGE_IN_SECONDS = 0.3
/** Frames kept from before speech was noticed, so the first syllable is not cut off. */
const LEAD_FRAMES = 3

/**
 * Cuts a continuous microphone signal into utterances by loudness: speech starts when the level
 * stays above the room's noise, and ends after a pause.
 */
export class Segmenter {
  private noise = 0.004
  private lead: Float32Array[] = []
  private chunks: Float32Array[] = []
  private rising = 0
  private silent = 0
  private length = 0
  /** Seconds of the utterance in progress that were loud. */
  private voiced = 0
  private active = false

  constructor(private readonly rate: number) {}

  /** Forget the utterance in progress, as when the computer itself is speaking. */
  reset(): void {
    this.lead = []
    this.chunks = []
    this.rising = 0
    this.silent = 0
    this.length = 0
    this.voiced = 0
    this.active = false
  }

  /** Whether speech is being collected right now. */
  get hearing(): boolean { return this.active }

  /**
   * Take the next frame of samples.
   * @param frame - mono samples in [-1, 1].
   * @param overSpeech - the computer itself is speaking: only clearly louder and longer speech starts an utterance, so its own voice does not.
   * @returns a finished utterance, or undefined while none has ended.
   */
  feed(frame: Float32Array, overSpeech = false): Float32Array | undefined {
    let sum = 0
    for (const value of frame) sum += value * value
    const level = Math.sqrt(sum / Math.max(1, frame.length))
    const seconds = frame.length / this.rate
    const loud = level > Math.max(SPEECH_FLOOR, this.noise * SPEECH_OVER_NOISE) * (overSpeech && !this.active ? BARGE_IN_LOUDER : 1)
    if (!this.active) {
      this.lead = [...this.lead, frame].slice(-LEAD_FRAMES)
      if (loud) this.rising += seconds
      else {
        this.rising = 0
        this.noise = this.noise * 0.95 + level * 0.05
      }
      if (this.rising < (overSpeech ? BARGE_IN_SECONDS : START_SECONDS)) return undefined
      this.active = true
      this.voiced = this.rising
      this.chunks = this.lead
      this.length = this.chunks.reduce((total, chunk) => total + chunk.length, 0) / this.rate
      this.silent = 0
      return undefined
    }
    this.chunks.push(frame)
    this.length += seconds
    this.silent = loud ? 0 : this.silent + seconds
    if (loud) this.voiced += seconds
    if (this.silent < END_SECONDS && this.length < MAX_SECONDS) return undefined
    const spoken = this.voiced
    const chunks = this.chunks
    this.reset()
    if (spoken < MIN_SPEECH_SECONDS) return undefined
    const samples = new Float32Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
    let offset = 0
    for (const chunk of chunks) { samples.set(chunk, offset); offset += chunk.length }
    return samples
  }
}

/** The microphone held open: each utterance is delivered as it ends. */
export class VoiceListener {
  private stream: MediaStream | undefined
  private audio: AudioContext | undefined

  /**
   * Ask for the microphone and listen until stopped.
   * @param onUtterance - receives each utterance as base64 WAV.
   * @param speaking - true while the computer itself is speaking.
   * @param interrupt - called once when the user starts talking over it.
   * @throws DOMException when the user or the browser refuses the microphone.
   */
  async start(onUtterance: (audioBase64: string) => void, speaking: () => boolean, interrupt: () => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
    this.audio = new AudioContext()
    const rate = this.audio.sampleRate
    const segmenter = new Segmenter(rate)
    const source = this.audio.createMediaStreamSource(this.stream)
    const tap = this.audio.createScriptProcessor(2048, 1, 1)
    tap.onaudioprocess = (event) => {
      const over = speaking()
      const utterance = segmenter.feed(new Float32Array(event.inputBuffer.getChannelData(0)), over)
      // The user talks over the computer: it stops and listens.
      if (over && segmenter.hearing) interrupt()
      if (utterance !== undefined) onUtterance(toBase64(encodeWave(utterance, rate)))
    }
    source.connect(tap)
    tap.connect(this.audio.destination)
  }

  /** Stop listening and release the microphone. */
  async stop(): Promise<void> {
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    await this.audio?.close()
    this.stream = undefined
    this.audio = undefined
  }
}
