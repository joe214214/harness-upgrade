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
 * The `xdotool` arguments that carry out one input.
 * @param input - what to do.
 * @returns the arguments, passed to the program without a shell.
 * @throws Error when a key name holds anything but letters, digits, `_` and `+`, or a number is not finite.
 */
export function screenInputArgs(input: ScreenInput): string[] {
  const at = (value: number): string => {
    if (!Number.isFinite(value)) throw new Error('Coordinates must be numbers')
    return String(Math.round(value))
  }
  switch (input.action) {
    case 'click': return ['mousemove', at(input.x), at(input.y), 'click', '1']
    case 'double_click': return ['mousemove', at(input.x), at(input.y), 'click', '--repeat', '2', '--delay', '80', '1']
    case 'right_click': return ['mousemove', at(input.x), at(input.y), 'click', '3']
    case 'drag': return ['mousemove', at(input.x), at(input.y), 'mousedown', '1', 'mousemove', at(input.toX), at(input.toY), 'mouseup', '1']
    case 'scroll': {
      const notches = Math.max(1, Math.min(30, Math.round(Math.abs(input.amount))))
      return ['mousemove', at(input.x), at(input.y), 'click', '--repeat', String(notches), '--delay', '20', input.amount < 0 ? '4' : '5']
    }
    // `--` ends the options, so text that begins with a dash is typed and not read as one.
    case 'type': return ['type', '--clearmodifiers', '--delay', '12', '--', input.text.slice(0, MAX_TYPED)]
    case 'key':
      if (!KEYS.test(input.key.trim())) throw new Error('A key is a name such as Return or a combination such as ctrl+s; several are separated by spaces')
      return ['key', '--clearmodifiers', '--delay', '40', '--', ...input.key.trim().split(' ')]
  }
}

const run = (args: readonly string[], timeout: number): Promise<{ ok: boolean; error: string }> => new Promise((resolve) => {
  execFile('xdotool', [...args], { timeout }, (error, _stdout, stderr) => { resolve({ ok: error === null, error: error === null ? '' : stderr.trim() || error.message }) })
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
 * Give the keyboard to a window, so what is typed next goes to it.
 * @param windowId - the window's X id as decimal text.
 * @throws Error when the window cannot be activated.
 */
export async function focusWindow(windowId: string): Promise<void> {
  if (!/^\d+$/u.test(windowId)) throw new Error('Not a window id')
  const result = await run(['windowactivate', '--sync', windowId], 10_000)
  if (!result.ok) throw new Error(`The window could not be given the keyboard: ${result.error}`)
}

/**
 * Send one input to the screen.
 * @param input - what to do.
 * @throws Error when the program fails or the input is malformed.
 */
export async function sendScreenInput(input: ScreenInput): Promise<void> {
  const result = await run(screenInputArgs(input), 60_000)
  if (!result.ok) throw new Error(`The input could not be sent: ${result.error}`)
}
