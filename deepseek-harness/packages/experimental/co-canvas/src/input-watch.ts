/**
 * The user's own mouse and keyboard on the desktop, observed while they hold control, so the agent
 * can be told what they did. Clicks, shortcuts and named keys are reported; the characters the
 * user types are only counted, never read, since nothing tells a password field from any other.
 * The source is the X server's raw input events on Linux; elsewhere no input is observed and only
 * the window in front is followed.
 * @module @deepseek-ai/dsh-co-canvas/input-watch
 */

import { execFile, spawn } from 'node:child_process'

/** One raw event of the user's devices. */
export type RawInput =
  | { readonly kind: 'button'; readonly button: number }
  | { readonly kind: 'key'; readonly code: number; readonly down: boolean }

/** What the user did, in the terms a person would use. */
export type InputAct =
  /** A mouse button went down: 1 left, 2 middle, 3 right. */
  | { readonly kind: 'click'; readonly button: number }
  /** A run of typed characters ended; only its length is known. */
  | { readonly kind: 'typed'; readonly count: number }
  /** A key that is not a character, or a combination with Ctrl, Alt or Super: `Return`, `ctrl+s`. */
  | { readonly kind: 'key'; readonly key: string }
  | { readonly kind: 'scroll' }

/** Reads `xinput test-xi2 --root` output, which arrives in pieces. */
export class Xi2Reader {
  private rest = ''
  private pending: 'press' | 'release' | 'keydown' | 'keyup' | undefined

  /**
   * Take the next piece of output.
   * @param text - the piece, ending anywhere.
   * @returns the raw events completed by it.
   */
  feed(text: string): RawInput[] {
    const lines = (this.rest + text).split('\n')
    this.rest = lines.pop() ?? ''
    const events: RawInput[] = []
    for (const line of lines) {
      const head = /^EVENT type \d+ \((\w+)\)/u.exec(line)
      if (head !== null) {
        // Only raw events are read: each press also arrives once more as a device event.
        this.pending = head[1] === 'RawButtonPress' ? 'press' : head[1] === 'RawButtonRelease' ? 'release'
          : head[1] === 'RawKeyPress' ? 'keydown' : head[1] === 'RawKeyRelease' ? 'keyup' : undefined
        continue
      }
      const detail = /^\s+detail:\s+(\d+)/u.exec(line)
      if (detail === null || this.pending === undefined) continue
      const value = Number(detail[1])
      if (this.pending === 'press') events.push({ kind: 'button', button: value })
      else if (this.pending !== 'release') events.push({ kind: 'key', code: value, down: this.pending === 'keydown' })
      this.pending = undefined
    }
    return events
  }
}

/**
 * Read the keyboard layout that `xmodmap -pke` prints.
 * @param text - its output.
 * @returns the unshifted key name of each key code.
 */
export function parseKeymap(text: string): Map<number, string> {
  const names = new Map<number, string>()
  for (const line of text.split('\n')) {
    const match = /^keycode\s+(\d+)\s+=\s+(\S+)/u.exec(line)
    if (match !== null) names.set(Number(match[1]), match[2] ?? '')
  }
  return names
}

const MODIFIERS: Readonly<Record<string, string>> = {
  Control_L: 'ctrl', Control_R: 'ctrl', Alt_L: 'alt', Alt_R: 'alt', Meta_L: 'alt', Meta_R: 'alt', Super_L: 'super', Super_R: 'super', ISO_Level3_Shift: 'altgr',
}
const SHIFT = /^(Shift_[LR]|Caps_Lock|Num_Lock|ISO_Level3_Shift)$/u
/** Keys that are reported by name; every other key is a typed character. */
const NAMED = /^(Return|KP_Enter|Tab|Escape|Delete|Insert|Home|End|Prior|Next|Up|Down|Left|Right|Menu|Print|F\d{1,2})$/u

/** Turns raw events into acts, keeping the characters the user types out of it. */
export class InputDigest {
  private readonly held = new Set<string>()
  private typed = 0
  private scrolling = false

  /**
   * @param keymap - key names by key code; an unknown code counts as a typed character.
   */
  constructor(private readonly keymap: ReadonlyMap<number, string>) {}

  /**
   * Take one raw event.
   * @param event - the event.
   * @returns the acts it completes, oldest first.
   */
  feed(event: RawInput): InputAct[] {
    if (event.kind === 'button') {
      if (event.button >= 4) {
        // One turn of the wheel is many events: a run of them is one scroll.
        if (this.scrolling) return []
        this.scrolling = true
        return [...this.flush(), { kind: 'scroll' }]
      }
      this.scrolling = false
      return [...this.flush(), { kind: 'click', button: event.button }]
    }
    const name = this.keymap.get(event.code) ?? ''
    const modifier = MODIFIERS[name]
    if (modifier !== undefined) {
      if (event.down) this.held.add(modifier); else this.held.delete(modifier)
      return []
    }
    if (!event.down || SHIFT.test(name)) return []
    this.scrolling = false
    const chord = [...this.held].filter(key => key !== 'altgr')
    // With Ctrl, Alt or Super held a key is a command, not text, so it is named.
    if (chord.length > 0) return [...this.flush(), { kind: 'key', key: [...chord.sort(), name.length === 1 ? name.toLowerCase() : name].join('+') }]
    if (NAMED.test(name)) return [...this.flush(), { kind: 'key', key: name === 'KP_Enter' ? 'Return' : name === 'Prior' ? 'PageUp' : name === 'Next' ? 'PageDown' : name }]
    if (name === 'BackSpace') this.typed = Math.max(0, this.typed - 1)
    else this.typed += 1
    return []
  }

  /**
   * End the run of typed characters, as when the user stops.
   * @returns the run as one act, or nothing when no character is pending.
   */
  flush(): InputAct[] {
    const count = this.typed
    this.typed = 0
    return count === 0 ? [] : [{ kind: 'typed', count }]
  }
}

/** A running observation of the user's input. */
export interface InputWatch {
  /** Stop observing; acts still pending are delivered first. */
  stop(): void
}

/**
 * Observe the user's mouse and keyboard through the X server, where there is one.
 * @param onAct - receives each act as it completes.
 * @returns the observation, or undefined on a system without `xinput` or without an X display.
 */
export async function watchInput(onAct: (act: InputAct) => void): Promise<InputWatch | undefined> {
  if (process.platform !== 'linux' || (process.env.DISPLAY ?? '') === '') return undefined
  const run = (command: string, args: readonly string[]): Promise<string | undefined> => new Promise((resolve) => {
    execFile(command, [...args], { timeout: 5000 }, (error, stdout) => { resolve(error === null ? stdout : undefined) })
  })
  // The listing fails where the program is missing or the display refuses it: then nothing is observed.
  if (await run('xinput', ['--version']) === undefined) return undefined
  const digest = new InputDigest(parseKeymap(await run('xmodmap', ['-pke']) ?? ''))
  const reader = new Xi2Reader()
  const child = spawn('xinput', ['test-xi2', '--root'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let idle: ReturnType<typeof setTimeout> | undefined
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (text: string) => {
    for (const event of reader.feed(text)) for (const act of digest.feed(event)) onAct(act)
    // A pause in typing ends the run, so "typed 7 characters" is reported where it happened.
    clearTimeout(idle)
    idle = setTimeout(() => { for (const act of digest.flush()) onAct(act) }, TYPING_PAUSE_MS)
  })
  child.on('error', () => { /* the listing could not start: nothing is observed */ })
  return {
    stop() {
      clearTimeout(idle)
      for (const act of digest.flush()) onAct(act)
      child.kill()
    },
  }
}

/** How long the user must stop typing before the characters so far count as one run. */
const TYPING_PAUSE_MS = 1500
