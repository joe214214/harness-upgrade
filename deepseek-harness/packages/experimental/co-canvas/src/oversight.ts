/**
 * Decisions the user makes about what the agent may do: confirming an action that may not be
 * undoable with its target shown on the live view, allowing desktop applications one by one,
 * and changing the plan the agent shared. The text the agent receives for each is built here.
 * @module @deepseek-ai/dsh-co-canvas/oversight
 */
import type { ActionVerb, CanvasAttention, CanvasPlan, CanvasPlanStep } from './types.ts'

/**
 * Default pattern of applications the agent may never operate or launch: terminals and shells,
 * through which a desktop action would run commands outside the shell tool's sandbox.
 */
export const BLOCKED_APPS = '^(terminal|iterm2?|warp|alacritty|kitty|wezterm|ghostty|hyper|konsole|gnome-terminal(-server)?|xterm|tilix|foot'
  + '|windows ?terminal|wt|cmd|command prompt|powershell|pwsh|conhost|bash|zsh|fish|sh|dash|ksh|csh|tcsh|nu)(\\.exe|\\.app)?$'

/** Model-facing reason for a desktop action on an application the user never allows. */
export const APP_BLOCKED = 'This action was not run: the user does not let you operate or launch terminals and shells through the desktop. '
  + 'Run commands with your shell tool; if it refuses, tell the user instead of looking for another way to run them.'

/** Model-facing reason for a desktop action on an application nobody could be asked about. */
export const APP_UNASKED = 'This action was not run: the user has not allowed you to operate this application, and nobody is watching the screen to ask. '
  + 'Tell the user which application you need; they can allow it in the co-canvas tab.'

/** Model-facing reason for an action the user declined. */
export const DECLINED = 'This action was not run: the user was shown what it would do and declined it. Do not repeat it; ask what they want instead.'

/**
 * Name the application a desktop action would operate or launch.
 * @param tool - tool name without its provider prefix.
 * @param args - the call's arguments.
 * @param windowApp - application of the window the action is aimed at, when one was found.
 * @returns the application's name, or undefined when the action names none and no window was found.
 */
export function actionApp(tool: string, args: Readonly<Record<string, unknown>>, windowApp: string | undefined): string | undefined {
  if (tool === 'launch_app' || tool === 'kill_app' || tool === 'bring_to_front') {
    for (const key of ['app', 'app_name', 'name', 'bundle_id', 'path', 'executable']) {
      const value = args[key]
      if (typeof value === 'string' && value.trim() !== '') return appName(value)
    }
  }
  return windowApp === undefined || windowApp === '' ? undefined : appName(windowApp)
}

/**
 * Reduce a path, bundle or executable to the name the user knows the application by.
 * @param value - application name, path or bundle identifier.
 * @returns the last path segment without `.app` or `.exe`.
 */
export function appName(value: string): string {
  const last = value.trim().replace(/[\\/]+$/u, '').split(/[\\/]/u).at(-1) ?? value
  return last.replace(/\.(app|exe)$/iu, '')
}

/**
 * The plan after the agent shares one: its steps as given, none struck out.
 * @param steps - the agent's steps, in order.
 * @param current - 1-based step the agent is on, if it says.
 * @returns the plan to show.
 */
export function newPlan(steps: readonly string[], current?: number): CanvasPlan {
  const clean = steps.map(text => text.trim()).filter(text => text !== '').slice(0, 30)
  return { steps: clean.map((text): CanvasPlanStep => ({ text: text.slice(0, 300), removed: false })), ...current === undefined ? {} : { current } }
}

/**
 * Carry the user's changes over when the agent shares its plan again: a step with the same text
 * keeps its strike-through and note, so re-sharing cannot quietly undo what the user struck out.
 * @param previous - the plan with the user's changes, if any.
 * @param next - the plan the agent just shared.
 * @returns the plan to show.
 */
export function mergePlan(previous: CanvasPlan | undefined, next: CanvasPlan): CanvasPlan {
  if (previous === undefined) return next
  const kept = new Map(previous.steps.filter(step => step.removed || step.note !== undefined).map(step => [step.text, step]))
  return { ...next, steps: next.steps.map(step => kept.get(step.text) ?? step) }
}

/**
 * Text that tells the agent how the user changed its plan.
 * @param plan - the plan after the change.
 * @param index - 0-based step the user changed.
 * @returns the message body.
 */
export function planEditMessage(plan: CanvasPlan, index: number): string {
  const step = plan.steps[index]
  const lines = ['<user_plan_edit>']
  if (step !== undefined) {
    const note = step.note === undefined || step.note === '' ? '' : ` The user says: "${step.note}"`
    lines.push(step.removed
      ? `The user struck step ${index + 1} out of your plan: "${step.text}". Do not carry it out.${note}`
      : `The user wrote on step ${index + 1} of your plan ("${step.text}").${note}`)
  }
  lines.push('The plan as it stands:')
  plan.steps.forEach((s, i) => { lines.push(`${i + 1}. ${s.removed ? '(struck out) ' : ''}${s.text}${s.note === undefined || s.note === '' ? '' : ` — user: "${s.note}"`}`) })
  lines.push('Treat this as an instruction. A plan the user has seen does not approve actions that cannot be undone; those are still confirmed one by one.')
  lines.push('</user_plan_edit>')
  return lines.join('\n')
}

/**
 * The one state the tab's title shows.
 * @param state - what is going on.
 * @returns the most urgent of them.
 */
export function attentionOf(state: { failed: boolean; waiting: boolean; held: boolean; busy: boolean }): CanvasAttention {
  if (state.waiting) return 'needs-you'
  if (state.failed) return 'failed'
  if (state.held) return 'paused'
  return state.busy ? 'working' : 'idle'
}

/** Tool-name patterns and the kind of action each one is, most specific first. */
const VERBS: readonly (readonly [RegExp, ActionVerb, readonly string[]])[] = [
  [/upload|set_input_files/u, 'upload', ['element', 'paths', 'files']],
  [/select|choose/u, 'choose', ['values', 'element', 'label']],
  [/drag/u, 'drag', ['startElement', 'element']],
  [/click|tap/u, 'click', ['element', 'label', 'text']],
  [/type|fill|set_value|input/u, 'type', ['element', 'label', 'text', 'value']],
  [/hotkey|press|key/u, 'press', ['key', 'keys', 'combo']],
  [/navigate|open/u, 'open', ['url']],
  [/evaluate|run_code|script/u, 'run', ['element']],
  [/launch/u, 'launch', ['app', 'app_name', 'name', 'bundle_id', 'path']],
  [/kill|close/u, 'close', ['app', 'app_name', 'name']],
]

/**
 * Say what a tool call does in a few words a person can read or hear.
 * @param tool - tool name without its provider prefix.
 * @param args - the call's arguments.
 * @param label - what the targeted element says on the page, when known.
 * @returns the kind of action and what it acts on; `other` with the tool's name when neither is clear.
 */
export function actionSummary(tool: string, args: Readonly<Record<string, unknown>>, label = ''): { verb: ActionVerb; object: string } {
  const name = tool.toLowerCase()
  // What the element itself says comes first; the agent's own wording follows when it adds something.
  const named = (text: string): string => (label === '' || text.toLowerCase().includes(label.toLowerCase()) ? text : `${label} (${text})`).slice(0, 100)
  for (const [pattern, verb, keys] of VERBS) {
    if (!pattern.test(name)) continue
    for (const key of keys) {
      const value = args[key]
      const text = typeof value === 'string' ? value : Array.isArray(value) ? value.filter(item => typeof item === 'string').join(', ') : ''
      if (text.trim() !== '') return { verb, object: verb === 'click' ? named(text.trim().slice(0, 80)) : text.trim().slice(0, 80) }
    }
    if (label !== '') return { verb, object: label }
    break
  }
  return { verb: 'other', object: tool.replace(/_/gu, ' ') }
}
