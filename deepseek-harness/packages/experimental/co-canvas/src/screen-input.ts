/**
 * Real pointer and key events on the desktop, sent through the X server's test extension as the
 * user's own devices send them. Some applications ignore the events a computer-use runtime delivers
 * to a window and only react to these. Every call goes through the same checks as any desktop action.
 * @module @deepseek-ai/dsh-co-canvas/screen-input
 */

import { execFile } from 'node:child_process'

/** One thing to do on the screen; points are in screen coordinates. */
export type ScreenInput =
  | { readonly action: 'click' | 'double_click' | 'right_click'; readonly x: number; readonly y: number }
  | { readonly action: 'type'; readonly text: string }
  | { readonly action: 'key'; readonly key: string }
  | { readonly action: 'scroll'; readonly x: number; readonly y: number; readonly amount: number }
  | { readonly action: 'drag'; readonly x: number; readonly y: number; readonly toX: number; readonly toY: number }

/** Longest text typed in one call. */
export const MAX_TYPED = 4000

/** A key or a combination: `Return`, `ctrl+s`, `shift+Tab`; several are separated by spaces. */
const KEYS = /^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*( [A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*){0,19}$/u

/**
 * The `xdotool` invocations that carry out one input, in order.
 * @param input - what to do.
 * @returns the argument lists, each passed to the program without a shell.
 * @throws Error when a key name holds anything but letters, digits, `_` and `+`, or a number is not finite.
 */
export function screenInputArgs(input: ScreenInput): string[][] {
  const at = (value: number): string => {
    if (!Number.isFinite(value)) throw new Error('Coordinates must be numbers')
    return String(Math.round(value))
  }
  switch (input.action) {
    case 'click': return [['mousemove', at(input.x), at(input.y), 'click', '1']]
    case 'double_click': return [['mousemove', at(input.x), at(input.y), 'click', '--repeat', '2', '--delay', '80', '1']]
    case 'right_click': return [['mousemove', at(input.x), at(input.y), 'click', '3']]
    case 'drag': return [['mousemove', at(input.x), at(input.y), 'mousedown', '1', 'mousemove', at(input.toX), at(input.toY), 'mouseup', '1']]
    case 'scroll': {
      const notches = Math.max(1, Math.min(30, Math.round(Math.abs(input.amount))))
      return [['mousemove', at(input.x), at(input.y), 'click', '--repeat', String(notches), '--delay', '20', input.amount < 0 ? '4' : '5']]
    }
    case 'type': {
      // The program's own typing drops line breaks in many applications, so each line break and tab is
      // pressed as the key it is, between the runs of text.
      const calls: string[][] = []
      for (const part of input.text.slice(0, MAX_TYPED).replace(/\r\n?/gu, '\n').split(/(\n|\t)/u)) {
        if (part === '') continue
        if (part !== '\n' && part !== '\t') {
          // `--` ends the options, so text that begins with a dash is typed and not read as one.
          calls.push(['type', '--clearmodifiers', '--delay', '12', '--', part])
          continue
        }
        const key = part === '\n' ? 'Return' : 'Tab'
        const last = calls.at(-1)
        if (last?.[0] === 'key') last.push(key)
        else calls.push(['key', '--clearmodifiers', '--delay', '40', '--', key])
      }
      return calls
    }
    case 'key':
      if (!KEYS.test(input.key.trim())) throw new Error('A key is a name such as Return or a combination such as ctrl+s; several are separated by spaces')
      return [['key', '--clearmodifiers', '--delay', '40', '--', ...input.key.trim().split(' ')]]
  }
}

const run = (args: readonly string[], timeout: number): Promise<{ ok: boolean; out: string; error: string }> => new Promise((resolve) => {
  execFile('xdotool', [...args], { timeout }, (error, stdout, stderr) => {
    resolve({ ok: error === null, out: stdout.trim(), error: error === null ? '' : stderr.trim() || error.message })
  })
})

/**
 * Whether real input can be sent here: an X display and the `xdotool` program.
 * @returns true when {@link sendScreenInput} can work.
 */
export async function screenInputReady(): Promise<boolean> {
  if (process.platform !== 'linux' || (process.env.DISPLAY ?? '') === '') return false
  return (await run(['version'], 5000)).ok
}

/**
 * The window that has the keyboard.
 * @returns its X id and title, or undefined when none has it or the display does not say.
 */
export async function activeWindow(): Promise<{ id: string; title: string } | undefined> {
  const id = await run(['getactivewindow'], 3000)
  if (!id.ok || !/^\d+$/u.test(id.out)) return undefined
  const title = await run(['getwindowname', id.out], 3000)
  return { id: id.out, title: title.ok ? title.out : '' }
}

/**
 * Give the keyboard to a window, so what is typed next goes to it.
 * @param windowId - the window's X id as decimal text.
 * @returns whether the window manager took the request; a window behind a dialog of its own application does not take the keyboard, and that is not an error.
 */
export async function focusWindow(windowId: string): Promise<boolean> {
  if (!/^\d+$/u.test(windowId)) return false
  const result = await run(['windowactivate', windowId], 3000)
  // The window manager moves the keyboard a moment after it is asked.
  await new Promise(resolve => setTimeout(resolve, 150))
  return result.ok
}

/**
 * Send one input to the screen.
 * @param input - what to do.
 * @throws Error when the program fails or the input is malformed.
 */
export async function sendScreenInput(input: ScreenInput): Promise<void> {
  for (const args of screenInputArgs(input)) {
    const result = await run(args, 60_000)
    if (!result.ok) throw new Error(`The input could not be sent: ${result.error}`)
  }
}
