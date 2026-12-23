/**
 * Co-canvas: the user watches the agent's browser and desktop live, marks them,
 * and pauses or takes control. Marks reach the agent with its next tool result,
 * grounded to the element or window under each mark; the agent can also ask the
 * user to mark something with `ask_user_to_mark`. Side questions about the screen
 * are answered by a light model from a task brief, and every browser or desktop
 * action is kept on a step history the user can go back to. An action that may not be
 * undoable waits for the user with its target shown, desktop applications are allowed one
 * by one, and the agent's plan is shown for the user to change.
 * @module @deepseek-ai/dsh-co-canvas
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Service } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-experimental-speech-to-text'
import type {} from '@deepseek-ai/dsh-user-approval'
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { STORED_IMAGE_SCHEMA, imageBlock, routeAcceptsImages } from '@deepseek-ai/dsh-media-core'
import type { StoredImage } from '@deepseek-ai/dsh-media-core'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolDefinition, ToolExecution } from '@deepseek-ai/dsh-tools'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { SharedBrowser } from './browser.ts'
import { SharedDesktop, desktopAim, openCuaDriver } from './desktop.ts'
import type { DesktopShot } from './desktop.ts'
import { markOnScreen } from './screen-marker.ts'
import type { Page } from 'playwright-core'
import type { OverlayMessage, OverlayState } from './overlay.ts'
import { describeMark, marksMessage } from './marks.ts'
import { BRIEF_SYSTEM, TaskBriefTracker, parseBriefSummary } from './brief.ts'
import { StepHistory, describeArgs } from './history.ts'
import { askSide, listChoices, resolveChoice } from './sidecar.ts'
import {
  APP_BLOCKED, APP_UNASKED, BLOCKED_APPS, DECLINED, OWN_WINDOW, REAL_INPUT_APPS, SHELL_INPUT, actionApp, realInputOnly, actionSummary, appKey, attentionOf, drivesScreen, mergePlan, newPlan, planEditMessage,
} from './oversight.ts'
import { looksIrreversible } from './history.ts'
import { addressed, demonstrationLines, routineMessage, routineNamed, routineSteps, voiceIntent, voiceMessage } from './voice.ts'
import type { Deed } from './voice.ts'
import { parseSnapshot } from './refs.ts'
import { awaitPlace, replayAction, replayHandover } from './replay.ts'
import { watchInput } from './input-watch.ts'
import { activeWindow, focusWindow, screenInputReady, sendScreenInput } from './screen-input.ts'
import type { ScreenInput } from './screen-input.ts'
import type { InputAct, InputWatch } from './input-watch.ts'
import type { SnapshotElement } from './refs.ts'
import type { SideModels } from './sidecar.ts'
import type {
  CanvasConfirmation, CanvasControl, CanvasDecision, CanvasFrame, CanvasInput, CanvasMark, CanvasPlan, CanvasPointer, CanvasQuestion, CanvasRect, CanvasReplay, CanvasRoutine, CanvasState,
  CanvasSurface, RoutineAction,
  DesktopWindow, MarkInput,
  ModelChoice, VoiceInput, VoiceOutcome,
  ScreenMarkOutcome, SideAnswer, CanvasStep,
} from './types.ts'

export type * from './types.ts'
export { describeMark, describeTarget, describeWindow, marksMessage } from './marks.ts'
export { BRIEF_SYSTEM, TaskBriefTracker, parseBriefSummary } from './brief.ts'
export type { BriefAction, BriefSummarizer } from './brief.ts'
export { StepHistory, cropFrame, describeArgs, looksIrreversible } from './history.ts'
export type { StepInput } from './history.ts'
export { SIDE_SYSTEM, askSide, listChoices, resolveChoice } from './sidecar.ts'
export { addressed, demonstrationLines, routineMessage, routineNamed, routineSteps, voiceIntent, voiceMessage } from './voice.ts'
export type { Deed, Routine, VoiceIntent } from './voice.ts'
export { isSnapshotRef, parseSnapshot } from './refs.ts'
export { REPLAY_FIND_MS, awaitPlace, findPlace, replayAction, replayHandover } from './replay.ts'
export { InputDigest, Xi2Reader, parseKeymap, watchInput } from './input-watch.ts'
export { MAX_TYPED, activeWindow, focusWindow, screenInputArgs, screenInputReady, sendScreenInput } from './screen-input.ts'
export type { ScreenInput } from './screen-input.ts'
export type { InputAct, InputWatch, RawInput } from './input-watch.ts'
export type { SnapshotElement } from './refs.ts'
export { APP_BLOCKED, APP_UNASKED, BLOCKED_APPS, DECLINED, actionApp, appName, attentionOf, mergePlan, newPlan, planEditMessage, actionSummary, SHELL_INPUT, appKey, drivesScreen, OWN_WINDOW, REAL_INPUT_APPS, realInputOnly } from './oversight.ts'
export type { SideModels, SideRequest } from './sidecar.ts'
export { SharedDesktop, actionWindow, desktopAim, markSvg, openCuaDriver, windowAt } from './desktop.ts'
export type { DesktopAim, DesktopCapture, DesktopDriver, DesktopShot, DesktopToolResult, SharedDesktopOptions } from './desktop.ts'
export { SCREEN_MARKER_BINDING, markOnScreen, parseScreenMarks } from './screen-marker.ts'
export type { ScreenMarkResult, ScreenMarkerOptions } from './screen-marker.ts'
export { SharedBrowser, parseToolbarMessage, portInUse } from './browser.ts'
export type { Capture, SharedBrowserOptions } from './browser.ts'
export { OVERLAY_SOURCE } from './overlay.ts'
export type { OverlayMessage, OverlayState } from './overlay.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Live view, marks and control of the shared browser. */
    coCanvas: CoCanvas
  }
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /**
     * User marks and control handbacks attached to a tool result by co-canvas.
     * Readers preserve this message without the producer, which never reads the kind back.
     * @persistenceAttribution
     */
    'dsh-co-canvas': { kind: 'dsh-co-canvas' } & ContextFormed
  }
}

/** Deployment settings of the shared browser and of mark delivery. */
export interface Config {
  /** CDP port the agent's browser tools attach to. */
  debugPort: number
  /** Run the browser without a window; the Web panel shows it either way. */
  headless: boolean
  /** Chromium executable; omission uses `channel` or Playwright's browser. */
  executablePath?: string | undefined
  /** Installed browser channel, e.g. `chrome` or `msedge`. */
  channel?: string | undefined
  /** Browser profile directory. */
  userDataDir: string
  /** Page opened at launch. */
  startUrl: string
  /** Viewport width in CSS pixels. */
  viewportWidth: number
  /** Viewport height in CSS pixels. */
  viewportHeight: number
  /** JPEG quality of live frames. */
  frameQuality: number
  /** Inject the marking toolbar into every page, for marking directly in the browser window. */
  pageToolbar: boolean
  /** Regular expression matching the agent's browser tool names; matching calls wait while the user holds control. */
  gatedTools: string
  /** Most marks listed in one delivery. */
  maxMarksPerMessage: number
  /** Most cropped screenshots attached to one delivery on image-capable routes; zero disables them. */
  maxCropsPerMessage: number
  /** Context pixels around a cropped mark. */
  cropMargin: number
  /** How long ask_user_to_mark waits for an answer. */
  askTimeoutMs: number
  /** Offer the primary display as a second surface: live view, marks, and marking on the real screen. */
  desktop: boolean
  /** Pause between live desktop frames. */
  desktopFrameIntervalMs: number
  /** Longest edge of a live desktop frame in pixels; larger screens are scaled down. */
  desktopMaxFrameEdge: number
  /** Regular expression matching the agent's desktop action tool names; matching calls wait while the user holds control. */
  gatedDesktopTools: string
  /**
   * Regular expression for global tools hidden from every agent, such as the computer-use provider's
   * duplicate browser tools; empty hides nothing.
   */
  hiddenTools: string
  /**
   * Regular expression for windows never named as the target of a mark or action, matched against
   * title or application, such as invisible full-screen overlays; empty ignores none.
   */
  ignoredWindows: string
  /** Directory of the step history's frames and of the panel's settings. */
  dataDir: string
  /** Provider of the side-question model; empty uses the first provider with credentials that offers it. */
  askProvider: string
  /** Model that answers side questions and summarizes the task brief, until the user picks another in the panel. */
  askModel: string
  /** Output token cap of one side answer. */
  askMaxTokens: number
  /** Deadline of one side answer. */
  sideTimeoutMs: number
  /** Most recorded steps kept; older frames are deleted. */
  historyMaxSteps: number
  /** Wait after an action before its screen is recorded, so the screen has settled. */
  historySettleMs: number
  /** Actions between refreshes of the task brief's summary. */
  briefEverySteps: number
  /**
   * Hold an action that may not be undoable until the user decides, with its target shown on the live
   * view: `watched` only while someone has the co-canvas tab open, `always`, or `off`.
   */
  confirmRisky: 'off' | 'watched' | 'always'
  /** `ask`: a desktop action on an application the user has not allowed waits for them. `allow`: every application is allowed. */
  appAccess: 'ask' | 'allow'
  /** Regular expression of application names the agent may never operate or launch, matched in lower case. */
  blockedApps: string
  /** Pause the agent when the user presses a mouse button, a key or the wheel in the shared browser's own window while it works. */
  yieldOnInput: boolean
  /**
   * While the user holds control with the desktop surface on, tell the agent what they did on the desktop: where they clicked,
   * which shortcuts and named keys they pressed, and how many characters they typed, never which.
   */
  recordDesktop: boolean
  /**
   * Regular expression matching the names of tools that run shell commands. A command through one of them that would
   * synthesize mouse or keyboard input or rearrange windows is refused; empty lets every command through.
   */
  shellTools: string
  /**
   * Regular expression of applications, by lower-case name, that only react to real input. Where `desktop_input` is on offer, the
   * computer-use runtime's typing, keys, menu calls and accessibility-tree reads on their windows are refused with a pointer to it; empty refuses none.
   */
  realInputApps: string
  /**
   * `real`: where `desktop_input` is on offer it is the one way to act on the desktop, and the computer-use runtime's own pointer and
   * keyboard tools are withdrawn from every agent, so none spends steps on input that does not land. `both` keeps them, for the
   * runtime's delivery to a window in the background, which does not take the user's pointer.
   */
  inputTools: 'real' | 'both'
}

/** Model-facing reason for a browser or desktop action that was chosen before the user's latest input. */
export const STALE_ACTION = 'This action was not run: the user acted on the screen after you chose it. Re-plan from their input below.'

/** Start of the refusal of a browser action while the shared browser is down; the launch error follows. */
export const BROWSER_DOWN = 'The shared browser failed to start, so browser tools cannot run. Do not start a browser yourself; tell the user it failed to start and show this error:'

/** Text of a delivery that only brings the crops of marks a refusal already described. */
export const CARRIED_CROPS = '<user_marks>\nScreenshots that go with your refused action: the user\'s marks and the places they clicked, each drawn in red.\n</user_marks>'

/** Result of one `ask_user_to_mark` call. */
export interface AskResult {
  readonly text: string
  readonly images: StoredImage[]
}

/** Default {@link Config.gatedDesktopTools}: Cua Driver tools that change the desktop, from either provider. */
export const DESKTOP_ACTIONS = '^(cua_driver_native__|mcp__cua-driver-mcp__)(click|double_click|right_click|drag|mouse_button_down|mouse_drag|mouse_button_up'
  + '|parallel_mouse_drag|type_text|press_key|hotkey|set_value|scroll|launch_app|kill_app|bring_to_front|set_window_frame|invoke_menu|move_cursor'
  + '|clipboard_write|replay_trajectory)$'

/**
 * Default {@link Config.ignoredWindows}: invisible windows that cover the screen on Windows, such as
 * the NVIDIA overlay, the desktop itself, and the input-method host.
 */
export const IGNORED_WINDOWS = '^(NVIDIA GeForce Overlay.*|Program Manager|Windows Input Experience|Microsoft Text Input Application'
  + '|Windows Shell Experience Host|Windows 输入体验|Windows Shell 体验主机)$'

/** Model-facing reason for a browser or desktop action refused because the user went back to an earlier step. */
export const REWOUND = 'This action was not run: the user went back to an earlier step of your work and marked what went wrong. '
  + 'Their message follows; re-plan from it.'

/** Settings the user changes in the panel, kept across restarts. */
interface PanelSettings {
  readonly askModel?: ModelChoice
  readonly pauseOnAsk?: boolean
  readonly wakeWord?: boolean
  /** Applications allowed with "always". */
  readonly apps?: readonly string[]
  readonly routines?: readonly CanvasRoutine[]
}

/** How a held action ended: the user's decision, or `marked` when they sent marks instead. */
type Settled = CanvasDecision | 'marked'

interface OpenConfirmation {
  readonly info: CanvasConfirmation
  readonly settle: (how: Settled) => void
}

/** Name of the tool that sends real pointer and key events to the desktop. */
export const SCREEN_INPUT_TOOL = 'desktop_input'

/** Default pattern of tools that run shell commands. */
export const SHELL_TOOLS = '^(bash|shell|sh|exec|run_command|execute_command|terminal_send|terminal_open|powershell)$'

/** Most side answers kept for the panel. */
const MAX_ANSWERS = 50

/** Most of the user's own actions kept for one delivery, and most things pointed out at once. */
const MAX_DEEDS = 40
const MAX_POINTERS = 5
const MAX_ROUTINES = 30
const MAX_OWN_TITLES = 8

/** Whether a saved value is a routine action that can be replayed. */
function isRoutineAction(value: unknown): value is RoutineAction {
  const a = value as Partial<Record<keyof RoutineAction, unknown>> | null
  const p = a?.place as Partial<Record<string, unknown>> | null | undefined
  return (a?.action === 'click' || a?.action === 'fill' || a?.action === 'key') && typeof a.value === 'string' && typeof a.secret === 'boolean'
    && p != null && typeof p.tag === 'string' && typeof p.text === 'string' && typeof p.selector === 'string' && typeof p.nth === 'number' && typeof p.count === 'number'
}

/** Longest part of the agent's reply kept for reading aloud. */
const SPOKEN_REPLY = 280

/** How often the window in front is looked up where the user's input cannot be observed. */
const FRONT_WINDOW_INTERVAL_MS = 1000

/** Input on the page counts as the agent's for this long after a browser tool starts, and after it returns. */
const ACTING_LIMIT_MS = 30_000
const ACTING_GRACE_MS = 700

/** The computer-use runtime's tools that type, press keys, call menus or read a window's accessibility tree. */
const RUNTIME_KEYS_AND_TREE = /^(cua_driver_native__|mcp__cua-driver-mcp__)(type_text|press_key|hotkey|set_value|invoke_menu|get_window_state)$/u

/** Wait between real input and the picture of its result. */
const SCREEN_SETTLE_MS = 450

/**
 * What about a `desktop_input` call can be risky: whether it presses Enter, and the keys it names.
 * @param args - the call's arguments.
 * @returns the two; a call that cannot be read presses nothing.
 */
function realInputRisk(args: Readonly<Record<string, unknown>>): { enter: boolean; keys: string } {
  let inputs: ScreenInput[] = []
  try { inputs = screenInputsOf(args) } catch (error: unknown) { void error } // the tool itself reports the malformed call
  const keys = inputs.flatMap(input => (input.action === 'key' ? [input.key] : [])).join(' ')
  return { enter: /\b(Return|KP_Enter|Enter)\b/iu.test(keys) || inputs.some(input => input.action === 'type' && /[\n\r]/u.test(input.text)), keys }
}

/** The computer-use runtime's pointer and keyboard tools, which real input replaces. */
const RUNTIME_INPUT = /^(cua_driver_native__|mcp__cua-driver-mcp__)(click|double_click|right_click|drag|mouse_button_down|mouse_drag|mouse_button_up|parallel_mouse_drag|type_text|press_key|hotkey|set_value|scroll|invoke_menu|move_cursor)$/u

/** Tools that end an application. */
const ENDS_APP = /^(kill_app|quit_app|close_app|terminate_app)$/u

/** Half the edge of the box drawn around a desktop action's point, in screen points. */
const POINT_BOX = 22

/** The text blocks of a tool result, joined; other content is skipped. */
function resultText(result: unknown): string {
  const content = (result as { content?: unknown } | null)?.content
  if (!Array.isArray(content)) return ''
  return content.map(block => (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text' ? String((block as { text?: unknown }).text ?? '') : '')).join('\n')
}

const optionalString = z.union([z.string().min(1), z.const(undefined)])

/** One undelivered mark with its crop, taken when it was drawn. */
interface PendingMark {
  readonly mark: CanvasMark
  readonly crop: Buffer | undefined
}

interface OpenQuestion extends CanvasQuestion {
  readonly settle: () => void
}

/**
 * The `ask_user_to_mark` tool definition.
 * @param ask - shows the question to the user and resolves with the marks as model-facing text and crops.
 * @returns the tool, ready to register.
 */
export function askUserToMarkTool(ask: (question: string, exec: ToolExecution) => Promise<AskResult>): ToolDefinition {
  return defineTool({
    name: 'ask_user_to_mark',
    description: 'Ask the user to point at something in the shared browser, and wait for their answer. '
      + 'They see your question beside the live page and answer by marking it; you get each marked element with a CSS selector. '
      + 'Use it when the target is ambiguous or you cannot find it, instead of guessing.',
    parameters: {
      question: { type: 'string', required: true, description: 'What the user should mark, e.g. "Which Submit button should I press?"' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { text: { type: 'string', required: true }, images: { type: 'array', items: { ...STORED_IMAGE_SCHEMA }, required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.text }, ...value.images.map(image => imageBlock(image))],
    },
    execute: async (args, exec) => {
      const { text, images } = await ask(args.question, exec)
      return { text, images }
    },
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Ask the user to mark: ${args.question}`, kind: 'other' }
    },
  })
}

/**
 * The `share_plan` tool definition.
 * @param share - shows the plan to the user and returns what the agent is told.
 * @returns the tool, ready to register.
 */
export function sharePlanTool(share: (steps: readonly string[], current: number | undefined, exec: ToolExecution) => string): ToolDefinition {
  return defineTool({
    name: 'share_plan',
    description: 'Show the user the steps you plan to take in the browser or on the desktop, before you start and whenever the plan changes. '
      + 'They see it beside the live view and can strike a step out or write on it. A plan they have seen does not approve actions that cannot be undone.',
    parameters: {
      steps: { type: 'array', items: { type: 'string' }, required: true, description: 'The steps in order, one short line each.' },
      current: { type: 'number', description: '1-based step you are on now.' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    isConcurrencySafe: () => true,
    execute: (args, exec) => Promise.resolve(share(args.steps, args.current, exec)),
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Share a plan of ${args.steps.length} steps`, kind: 'other' }
    },
  })
}

/** Most keyboard steps that may follow the main action of one `desktop_input` call. */
const MAX_THEN = 12

/**
 * Read the inputs one `desktop_input` call asks for: its main action, then its keyboard steps.
 * @param args - the call's arguments.
 * @returns the inputs in order.
 * @throws Error when the action lacks what it needs, or a following step is neither text nor a key.
 */
export function screenInputsOf(args: Readonly<Record<string, unknown>>): ScreenInput[] {
  const point = (): { x: number; y: number } => {
    if (typeof args.x !== 'number' || typeof args.y !== 'number') throw new Error(`${String(args.action)} needs x and y`)
    return { x: args.x, y: args.y }
  }
  const inputs: ScreenInput[] = []
  switch (args.action) {
    case 'type':
      if (typeof args.text !== 'string' || args.text === '') throw new Error('type needs text')
      inputs.push({ action: 'type', text: args.text })
      break
    case 'key':
      if (typeof args.key !== 'string' || args.key.trim() === '') throw new Error('key needs key')
      inputs.push({ action: 'key', key: args.key })
      break
    case 'scroll': inputs.push({ action: 'scroll', ...point(), amount: typeof args.amount === 'number' && args.amount !== 0 ? args.amount : 3 }); break
    case 'drag':
      if (typeof args.to_x !== 'number' || typeof args.to_y !== 'number') throw new Error('drag needs to_x and to_y')
      inputs.push({ action: 'drag', ...point(), toX: args.to_x, toY: args.to_y })
      break
    case 'click': case 'double_click': case 'right_click': inputs.push({ action: args.action, ...point() }); break
    default: throw new Error('action must be click, double_click, right_click, type, key, scroll or drag')
  }
  const then = Array.isArray(args.then) ? args.then : []
  if (then.length > MAX_THEN) throw new Error(`then holds at most ${MAX_THEN} steps`)
  for (const step of then) {
    const { text, key } = (typeof step === 'object' && step !== null ? step : {}) as { text?: unknown; key?: unknown }
    if (typeof text === 'string' && text !== '') inputs.push({ action: 'type', text })
    else if (typeof key === 'string' && key.trim() !== '') inputs.push({ action: 'key', key })
    else throw new Error('each step of then is {"text": "..."} to type or {"key": "..."} to press')
  }
  return inputs
}

/**
 * The `desktop_input` tool definition.
 * @param act - carries out the inputs in order and returns what the screen shows afterwards.
 * @returns the tool, ready to register.
 */
export function desktopInputTool(act: (inputs: readonly ScreenInput[], exec: ToolExecution) => Promise<AskResult>): ToolDefinition {
  return defineTool({
    name: SCREEN_INPUT_TOOL,
    description: 'Act on the desktop: send real pointer and key events, exactly as the user\'s own mouse and keyboard would, and get back a picture of the window in front afterwards, so no separate screenshot is needed. '
      + 'Points are screen coordinates. Typing and keys go to the window that has the keyboard: click where the text belongs first, or let a dialog you just opened take them. '
      + 'Typed text may hold tabs and line breaks, which move between the cells of a table or the fields of a form, so a whole table is one call. '
      + 'With `then`, one call does a whole keyboard sequence after its action: a shortcut that opens a dialog, the text for it, Tab to the next field, Return. Prefer one such call to one call per key, '
      + 'and prefer shortcuts and Tab to clicking small controls. '
      + 'Look before acting with a window state or zoom_screen; LibreOffice stalls while its accessibility tree is read, so look at it with pictures only.',
    parameters: {
      action: { type: 'string', required: true, enum: ['click', 'double_click', 'right_click', 'type', 'key', 'scroll', 'drag'], description: 'What to do first.' },
      x: { type: 'number', description: 'Screen x of the click, the scroll, or the start of the drag.' },
      y: { type: 'number', description: 'Screen y of the click, the scroll, or the start of the drag.' },
      to_x: { type: 'number', description: 'Screen x where the drag ends.' },
      to_y: { type: 'number', description: 'Screen y where the drag ends.' },
      text: { type: 'string', description: 'Text to type; tabs and line breaks are pressed as Tab and Enter.' },
      key: { type: 'string', description: 'Key or combination such as Return, Escape, ctrl+s, shift+Tab; several in order are separated by spaces.' },
      amount: { type: 'number', description: 'Notches to scroll: positive is down, negative is up.' },
      then: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' }, key: { type: 'string' } } },
        description: 'Keyboard steps to carry out right after the action, in order: {"text": "..."} types, {"key": "..."} presses. At most 12.',
      },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { text: { type: 'string', required: true }, images: { type: 'array', items: { ...STORED_IMAGE_SCHEMA }, required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.text }, ...value.images.map(image => imageBlock(image))],
    },
    execute: (args, exec) => act(screenInputsOf(args), exec),
    presentCall(args): GenericCallView {
      const what = args.action === 'type' ? JSON.stringify((args.text ?? '').slice(0, 40)) : args.action === 'key' ? args.key ?? '' : `${args.x ?? ''}, ${args.y ?? ''}`
      return { card: 'generic', title: `Desktop ${args.action}: ${what}${(args.then?.length ?? 0) > 0 ? ` +${args.then?.length}` : ''}`, kind: 'other' }
    },
  })
}

/**
 * The `show_user` tool definition.
 * @param show - draws the pointer for the user and returns what the agent is told.
 * @returns the tool, ready to register.
 */
export function showUserTool(
  show: (text: string, target: string | undefined, region: readonly number[] | undefined, surface: CanvasSurface, exec: ToolExecution) => Promise<string>,
): ToolDefinition {
  return defineTool({
    name: 'show_user',
    description: 'Point something out to the user on the screen they are watching: a box is drawn there with your note. '
      + 'Use it to show where something is, what you found, or where they should act themselves, instead of describing the place in words. It changes nothing on the screen.',
    parameters: {
      text: { type: 'string', required: true, description: 'What to tell the user about this place, one short line.' },
      target: { type: 'string', description: 'CSS selector of the element in the shared browser.' },
      region: { type: 'array', items: { type: 'number' }, description: '[x1, y1, x2, y2] instead of a selector: page CSS pixels in the browser, screen points on the desktop.' },
      surface: { type: 'string', enum: ['browser', 'desktop'], description: 'Where to point; the browser when omitted.' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    isConcurrencySafe: () => true,
    execute: (args, exec) => show(args.text, args.target, args.region, args.surface === 'desktop' ? 'desktop' : 'browser', exec),
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Point out: ${args.text}`, kind: 'other' }
    },
  })
}

/**
 * The `zoom_screen` tool definition.
 * @param zoom - captures the area and returns it as text and, where the model takes images, an image.
 * @returns the tool, ready to register.
 */
export function zoomScreenTool(zoom: (surface: CanvasSurface, region: readonly number[], exec: ToolExecution) => Promise<AskResult>): ToolDefinition {
  return defineTool({
    name: 'zoom_screen',
    description: 'Look closer at one area of the shared browser page or of the desktop: returns that area enlarged, for small text and dense controls. '
      + 'It changes nothing on the screen.',
    parameters: {
      region: { type: 'array', items: { type: 'number' }, required: true, description: '[x1, y1, x2, y2]: two opposite corners, in page CSS pixels for the browser or screen points for the desktop.' },
      surface: { type: 'string', enum: ['browser', 'desktop'], description: 'Where to look; the browser when omitted.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { text: { type: 'string', required: true }, images: { type: 'array', items: { ...STORED_IMAGE_SCHEMA }, required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.text }, ...value.images.map(image => imageBlock(image))],
    },
    isConcurrencySafe: () => true,
    execute: (args, exec) => zoom(args.surface === 'desktop' ? 'desktop' : 'browser', args.region, exec),
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Look closer at the ${args.surface ?? 'browser'}`, kind: 'read' }
    },
  })
}

/** Owner of the shared browser and of the user's marks and control. */
export default class CoCanvas extends TypertRemoteService {
  static inject = ['tools', 'systemPrompt', 'typert']
  static Config: z<Partial<Config>, Config> = z.object({
    debugPort: z.natural().min(1).max(65535).default(9333),
    headless: z.boolean().default(true),
    executablePath: optionalString,
    channel: optionalString,
    userDataDir: z.string().min(1).default(join(tmpdir(), 'dsh-co-canvas-profile')),
    startUrl: z.string().min(1).default('about:blank'),
    viewportWidth: z.natural().min(320).default(1280),
    viewportHeight: z.natural().min(240).default(800),
    frameQuality: z.natural().min(10).max(100).default(60),
    pageToolbar: z.boolean().default(true),
    gatedTools: z.string().min(1).default('(^|__)browser_'),
    maxMarksPerMessage: z.natural().min(1).default(10),
    maxCropsPerMessage: z.natural().default(3),
    cropMargin: z.natural().default(120),
    askTimeoutMs: z.natural().min(1000).default(300_000),
    desktop: z.boolean().default(false),
    desktopFrameIntervalMs: z.natural().min(100).default(1000),
    desktopMaxFrameEdge: z.natural().min(320).default(1600),
    gatedDesktopTools: z.string().min(1).default(DESKTOP_ACTIONS),
    hiddenTools: z.string().default(''),
    ignoredWindows: z.string().default(IGNORED_WINDOWS),
    dataDir: z.string().min(1).default(join(homedir(), '.dsh-co-canvas')),
    askProvider: z.string().default(''),
    askModel: z.string().min(1).default('deepseek-flash'),
    askMaxTokens: z.natural().min(64).default(600),
    sideTimeoutMs: z.natural().min(1000).default(60_000),
    historyMaxSteps: z.natural().min(1).default(300),
    historySettleMs: z.natural().default(400),
    briefEverySteps: z.natural().min(1).default(4),
    confirmRisky: z.union([z.const('off' as const), z.const('watched' as const), z.const('always' as const)]).default('watched'),
    appAccess: z.union([z.const('ask' as const), z.const('allow' as const)]).default('ask'),
    blockedApps: z.string().min(1).default(BLOCKED_APPS),
    yieldOnInput: z.boolean().default(true),
    recordDesktop: z.boolean().default(true),
    shellTools: z.string().default(SHELL_TOOLS),
    realInputApps: z.string().default(REAL_INPUT_APPS),
    inputTools: z.union([z.const('real' as const), z.const('both' as const)]).default('real'),
  })

  /** The shared Chromium the agent's browser tools attach to. */
  readonly browser: SharedBrowser
  private control: CanvasControl = 'agent'
  /** Control the user held since the agent's last delivery. */
  private handback: CanvasControl | undefined
  /** Marks the user sent; delivered with the agent's next tool result. */
  private pending: PendingMark[] = []
  /** Marks drawn but not yet sent or asked about; the agent never sees them. */
  private drafts: PendingMark[] = []
  /** The top-level agent's turn is running. */
  private busy = false
  /** Window of the agent's latest desktop action, for side questions about nothing in particular. */
  private lastWindow: DesktopWindow | undefined
  private question: OpenQuestion | undefined
  /** Crops of marks already described in a refusal, delivered with the next tool result. */
  private carried: PendingMark[] = []
  private readonly listeners = new Set<() => void>()
  /** Settles when the browser launch ends: undefined once it runs, else the launch error. */
  private launch: PromiseWithResolvers<string | undefined> | undefined
  private failure: string | undefined
  /** The primary display, when {@link Config.desktop} is on. */
  readonly desktop: SharedDesktop | undefined
  /** Top-level agent that most recently ran a tool or received a user message; side answers and rewinds go to it. */
  private agent: Agent | undefined
  private screenMarking = false
  /** What the agent is doing and where. */
  readonly brief: TaskBriefTracker
  /** Screens after the agent's browser and desktop actions. */
  readonly history: StepHistory
  private answers: SideAnswer[] = []
  /** The user's choice of side-question model; undefined uses the configured one. */
  private askChoice: ModelChoice | undefined
  private pauseOnAsk = false
  /** The user went back to an earlier step: the agent's next gated action is refused once. */
  private rewound = false
  /** Recording of the latest action's screen; the next gated action waits for it. */
  private capturing: Promise<void> = Promise.resolve()
  private confirmation: OpenConfirmation | undefined
  /** Applications allowed until the Host stops, and those allowed for good. */
  private readonly sessionApps = new Set<string>()
  private rememberedApps = new Set<string>()
  private readonly blockedApps: RegExp
  private readonly realInput: RegExp | undefined
  private plan: CanvasPlan | undefined
  /** Clients following the state: someone has the tab open. */
  private watchers = 0
  /** What the user did on the page themselves since the agent's last delivery. */
  private deeds: Deed[] = []
  private pointers: CanvasPointer[] = []
  /** Referenced elements of the page snapshot in the latest browser tool result. */
  private snapshot: Map<string, SnapshotElement> | undefined
  /** Until when input on the page is the agent's own: a browser tool is running or has just finished. */
  private actingUntil = 0
  private yielded = false
  /** What the user did during the latest takeover, kept after delivery so it can be saved as a routine. */
  private demo: Deed[] = []
  /** The agent has been told the demonstration: the user's next action begins a new one. */
  private demoDelivered = false
  private demoUrl = ''
  private routines: CanvasRoutine[] = []
  /** The user's inputs through the live view, replayed one after another. */
  private inputChain: Promise<void> = Promise.resolve()
  /** What a finished replay did, for the agent's next step. */
  private replayNotes: string[] = []
  /** The routine being replayed on the shared browser. */
  private replayRun: { routine: CanvasRoutine; actions: readonly RoutineAction[]; done: number; waiting: 'password' | null; stop: boolean; resume: CanvasControl } | undefined
  /** Observation of the user's own mouse and keyboard while they hold control of the desktop. */
  private inputWatch: InputWatch | undefined
  private watchStarting = false
  /** Follows the window in front where input cannot be observed. */
  private frontTimer: ReturnType<typeof setInterval> | undefined
  private frontWindow = ''
  /** The user's desktop actions are described one after another, in the order they happened. */
  private deedQueue: Promise<void> = Promise.resolve()
  /** Screenshots of where the user clicked on the desktop, for the next delivery. */
  private deedShots: PendingMark[] = []
  /** Titles of the windows that show this tab; what the user does in them is not a demonstration. */
  private ownTitles: string[] = []
  /** Hands-free listening acts only on utterances that address the agent. */
  private wakeWord = true
  private lastReply: { at: number; text: string } | undefined
  /** Permission questions open in the conversation, oldest first. */
  private approvals: { readonly tool: string; readonly reason: string }[] = []
  /** Applications in which the user allowed Enter during the current request. */
  private readonly enterAllowed = new Set<string>()
  /** Real input is on offer here, so calls an application would ignore can be pointed to it. */
  private realInputOffered = false
  /** The window the agent last clicked with real input: its typing and keys belong there. */
  private inputWindow: DesktopWindow | undefined

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'coCanvas', { namespace: 'coCanvas' })
    this.browser = new SharedBrowser({
      userDataDir: config.userDataDir,
      debugPort: config.debugPort,
      headless: config.headless,
      ...config.executablePath === undefined ? {} : { executablePath: config.executablePath },
      ...config.channel === undefined ? {} : { channel: config.channel },
      viewport: { width: config.viewportWidth, height: config.viewportHeight },
      startUrl: config.startUrl,
      frameQuality: config.frameQuality,
      pageToolbar: config.pageToolbar,
    })
    this.browser.onToolbar = (page, message) => { void this.onToolbarMessage(page, message) }
    this.desktop = config.desktop
      ? new SharedDesktop({
        frameIntervalMs: config.desktopFrameIntervalMs,
        frameQuality: config.frameQuality,
        maxFrameEdge: config.desktopMaxFrameEdge,
        openDriver: openCuaDriver,
        ...config.ignoredWindows === '' ? {} : { ignoredWindows: new RegExp(config.ignoredWindows, 'u') },
      })
      : undefined
    this.history = new StepHistory(join(config.dataDir, 'steps'), config.historyMaxSteps)
    this.blockedApps = new RegExp(config.blockedApps, 'u')
    this.realInput = config.realInputApps === '' ? undefined : new RegExp(config.realInputApps, 'u')
    const summarize = (input: string, signal: AbortSignal): ReturnType<CoCanvas['summarizeBrief']> => this.summarizeBrief(input, signal)
    this.brief = new TaskBriefTracker(config.briefEverySteps, summarize, () => { this.changed() })

    // MCP tools are registered as `mcp__<server>__<tool>`, so the default also matches a prefixed name.
    const gated = new RegExp(config.gatedTools, 'u')
    const gatedDesktop = new RegExp(config.gatedDesktopTools, 'u')
    const shell = config.shellTools === '' ? undefined : new RegExp(config.shellTools, 'u')
    ctx.on('tools/pre-execute', async (exec, next) => {
      const root = this.isRoot(exec.agent)
      if (root && exec.agent !== undefined) {
        this.agent = exec.agent
        if (!this.busy) {
          this.busy = true
          this.changed()
        }
      }
      // The screen is operated through the desktop tools, which the user watches; never through the shell, for any agent.
      if (shell?.test(exec.name) === true && drivesScreen(exec.arguments)) return { kind: 'deny', reason: SHELL_INPUT }
      const unheard = await this.unheardBy(exec)
      if (unheard !== undefined) return { kind: 'deny', reason: realInputOnly(unheard) }
      const browserTool = gated.test(exec.name)
      if (!browserTool && !gatedDesktop.test(exec.name) && exec.name !== SCREEN_INPUT_TOOL) return next()
      if (browserTool) {
        const down = await this.launchFailure(exec.signal)
        if (down !== undefined) return { kind: 'deny', reason: `${BROWSER_DOWN}\n${down}` }
      }
      if (this.control !== 'agent') await this.untilAgentControl(exec.signal)
      // Marks belong to the conversation the user sees; a subagent's action waits for control but takes none of them.
      if (!root) return next()
      // The previous action's screen is recorded before this one changes it.
      await this.capturing
      if (this.rewound) {
        this.rewound = false
        return { kind: 'deny', reason: REWOUND }
      }
      // An action chosen before the user's latest marks, or before the user operated the screen, is not run.
      // A bare pause changes nothing on the screen, so the action runs and the handback follows its result.
      const stale = this.staleDenial()
      if (stale !== undefined) return stale
      const held = await this.oversee(exec, browserTool ? 'browser' : 'desktop')
      if (held !== undefined) return held
      // Input on the page from now until shortly after the result is the agent's; a call that never returns stops counting after a while.
      if (browserTool) this.actingUntil = Date.now() + ACTING_LIMIT_MS
      return next()
    })
    // The user's own request becomes part of the task brief.
    // Hidden tools are withdrawn per agent through the tool registry's own restriction, so their
    // definitions leave every request; the restriction ends with the agent.
    if (config.hiddenTools !== '') {
      const hidden = new RegExp(config.hiddenTools, 'u')
      ctx.on('agent/created', ({ agent }) => {
        const deny = ctx.tools.getAll().map(d => d.name).filter(name => hidden.test(name))
        if (deny.length > 0) agent.ctx.tools.restrict({ deny })
        return undefined
      })
    }
    // With real input on offer there is one way to act on the desktop. The restriction is applied when an
    // agent is created, by which time the service knows whether real input works here.
    ctx.on('agent/created', ({ agent }) => {
      if (!this.realInputOffered || config.inputTools !== 'real') return undefined
      const deny = ctx.tools.getAll().map(d => d.name).filter(name => RUNTIME_INPUT.test(name))
      if (deny.length > 0) agent.ctx.tools.restrict({ deny })
      return undefined
    })
    ctx.on('agent/turn-stopping', ({ agent }) => {
      if (!this.isRoot(agent) || !this.busy) return
      this.busy = false
      const reply = agent.session.deriveMessages().findLast(m => m.role === 'assistant')
      const said = reply === undefined ? '' : reply.content.map(b => (b.type === 'text' ? b.text : '')).join('')
      this.brief.settle(said)
      // Kept short and without markup, so it can be read aloud.
      const plain = said.replace(/```[\s\S]*?```/gu, ' ').replace(/[*_`#>|]/gu, '').replace(/\s+/gu, ' ').trim()
      if (plain !== '') this.lastReply = { at: Date.now(), text: plain.length > SPOKEN_REPLY ? `${plain.slice(0, SPOKEN_REPLY)}…` : plain }
      this.changed()
    })
    ctx.on('agent/inbox/inserted', ({ agent, message }) => {
      if (message.source.kind !== 'user' || !this.isRoot(agent)) return
      this.agent = agent
      this.busy = true
      // A new request makes what was pointed out for the last one stale, and ends what was allowed for the last one.
      this.pointers = []
      this.enterAllowed.clear()
      this.brief.noteRequest(message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n'))
    })
    // A permission question asked in the conversation waits for the user too: the tab, its title and the
    // floating window say so, since the user may be looking at another application.
    ctx.on('approval/request', async (req, next) => {
      const asking = { tool: req.toolName, reason: (req.reason ?? '').slice(0, 300) }
      this.approvals = [...this.approvals, asking]
      this.changed()
      try {
        return await next()
      } finally {
        this.approvals = this.approvals.filter(entry => entry !== asking)
        this.changed()
      }
    }, { prepend: true })
    ctx.on('tools/post-execute', async (exec, _result, next) => {
      const downstream = await next()
      if (!this.isRoot(exec.agent)) return downstream
      const surface: CanvasSurface | undefined = gated.test(exec.name) ? 'browser' : gatedDesktop.test(exec.name) || exec.name === SCREEN_INPUT_TOOL ? 'desktop' : undefined
      if (surface === 'browser') {
        this.actingUntil = Date.now() + ACTING_GRACE_MS
        const text = resultText(_result)
        const parsed = parseSnapshot(text)
        if (parsed !== undefined) this.snapshot = parsed
      }
      if (surface !== undefined) {
        // Recorded after the result returns, while the model thinks; the next gated action waits for it.
        this.capturing = this.capturing.then(() => this.recordStep(exec, surface)).catch((error: unknown) => {
          console.error('[co-canvas]', `could not record a recorded step: ${String(error)}`)
        })
      }
      const context = await this.takeDelivery(exec)
      if (context === undefined) return downstream
      return { ...downstream, additionalContexts: [...downstream.additionalContexts ?? [], context] }
    })

    ctx.systemPrompt.section({
      name: 'tool:ask_user_to_mark',
      order: ctx.systemPrompt.getSectionOrder('TOOL_ASK_USER_TO_MARK'),
      interpolate: false,
      text: ({ scope }) => ctx.tools.get('ask_user_to_mark', scope) === undefined
        ? ''
        : 'The user watches your browser and desktop live and can mark things on them. Their marks arrive in <user_marks> after a tool result '
          + 'or as a message; they take priority over your plan. While the user holds control, your browser and desktop actions wait until it is handed back; '
          + 'an action chosen before the user\'s latest input is not run. The user may go back to an earlier step and mark what went wrong (<user_rewind>). '
          + 'Questions the user asks a separate assistant about the screen arrive as <user_side_question> for your information; do not answer them. '
          + 'Before a browser or desktop task of several steps, show the user your plan with share_plan; their changes arrive as <user_plan_edit> and are instructions. '
          + 'An action that may not be undoable, and the first action on a desktop application, may wait for the user\'s decision; when they decline, do not look for another way to do the same thing. '
          + 'To read small text or a dense part of the screen, look closer with zoom_screen. '
          + 'To show the user something on the screen instead of describing where it is, point it out with show_user. '
          + 'What the user says aloud arrives as <user_voice>, and what they did on the screen themselves is listed in <user_marks>; learn from it how they want it done.',
    })

    ctx.tools.register(askUserToMarkTool((question, exec) => this.askUser(question, exec)))
    ctx.tools.register(sharePlanTool((steps, current, exec) => this.sharePlan(steps, current, exec)))
    ctx.tools.register(zoomScreenTool((surface, region, exec) => this.zoomScreen(surface, region, exec)))
    ctx.tools.register(showUserTool((text, target, region, surface, exec) => this.showUser(text, target, region, surface, exec)))
  }

  async* [Service.init](): AsyncGenerator<() => Promise<void> | void, void, void> {
    await this.loadSettings()
    // Offered only where it can work: a desktop surface, an X display and the program that sends the events.
    if (this.desktop !== undefined && await screenInputReady()) {
      this.ctx.tools.register(desktopInputTool((inputs, exec) => this.screenAct(inputs, exec)))
      this.realInputOffered = true
    }
    // Resolved in the background so the panel names the model before the first question.
    this.defaultChoice().catch((error: unknown) => { console.error('[co-canvas]', `could not resolve the side-question model: ${String(error)}`) })
    yield async () => {
      this.question?.settle()
      this.confirmation?.settle('deny')
      this.stopDesktopWatch()
      await this.desktop?.close()
      await this.browser.close()
    }
    // A failed or stalled launch must be visible on the console as well as to the agent.
    // Operator lines go to stderr with a tag, as the DeepSeek provider's do.
    const log = (message: string): void => { console.error('[co-canvas]', message) }
    const { executablePath, channel, debugPort, userDataDir } = this.config
    const launch = `${executablePath ?? channel ?? 'Playwright Chromium'}, port ${debugPort}, profile ${userDataDir}`
    const slow = setTimeout(() => { log(`the browser has not started after 30 s (${launch})`) }, 30_000)
    this.launch = Promise.withResolvers<string | undefined>()
    try {
      await this.browser.start()
      this.launch.resolve(undefined)
    } catch (error) {
      // The service stays up so its gate can refuse browser tools with this error;
      // disposing it would leave the agent's tools to fail with a bare refused connection.
      log(`could not start the browser (${launch}): ${String(error)}`)
      this.failure = `could not start ${launch}: ${String(error)}`
      this.launch.resolve(this.failure)
      this.changed()
      return
    } finally {
      clearTimeout(slow)
    }
    log(`browser ready; browser tools attach at ${this.browser.endpoint}`)
    yield this.browser.subscribe(() => { this.changed() })
  }

  /**
   * Follow the browser and collaboration state.
   * @param signal - Client observation lifetime.
   * @returns the current state, then each change.
   */
  @Remote({ mode: 'stream' })
  async* follow(signal: AbortSignal): AsyncIterable<CanvasState> {
    // A key added after startup makes the default side-question model resolvable now.
    if (this.defaultResolved === undefined) {
      this.defaultChoice().catch((error: unknown) => { console.error('[co-canvas]', `could not resolve the side-question model: ${String(error)}`) })
    }
    let wake = Promise.withResolvers<undefined>()
    const notify = (): void => { wake.resolve(undefined) }
    this.listeners.add(notify)
    this.watchers += 1
    signal.addEventListener('abort', notify, { once: true })
    try {
      while (!signal.aborted) {
        yield await this.state()
        await wake.promise
        wake = Promise.withResolvers<undefined>()
      }
    } finally {
      this.listeners.delete(notify)
      this.watchers -= 1
      signal.removeEventListener('abort', notify)
    }
  }

  /**
   * Take one utterance of the user: a control word takes effect at once, a question goes to the side
   * model, and anything else goes to the agent as an instruction. A mark made while speaking is
   * recorded first, so "this one" has something to refer to.
   * @param input - the recording or its text, and the mark made while speaking.
   * @param signal - Client cancellation.
   * @returns what was heard and what was done.
   * @throws RemoteError when a recording is sent and no speech recognition service is mounted.
   */
  @Remote
  async voice(input: VoiceInput, signal: AbortSignal): Promise<VoiceOutcome> {
    let heard = input.text?.trim() ?? ''
    if (heard === '' && input.audioBase64 !== undefined) {
      const speech = this.ctx.get('speechToText')
      if (speech === undefined) throw new RemoteError('co-canvas/no-speech', 'No speech recognition is set up', {})
      const audio = Buffer.from(input.audioBase64, 'base64')
      let spec
      try {
        spec = speech.resolve({ audio, ...input.language === undefined ? {} : { language: input.language } })
      } catch (error: unknown) {
        // The recognizer does not list this language: it listens without a hint.
        void error
        spec = speech.resolve({ audio })
      }
      heard = (await speech.transcribe(spec, signal)).text.trim()
    }
    if (heard === '' && input.mark === undefined) return { heard, did: 'nothing' }
    // "Agent, pause": the address is not part of what is asked.
    const said = addressed(heard)
    const words = said.rest === '' ? heard : said.rest
    const routine = input.mark === undefined ? routineNamed(words, this.routines) : undefined
    const intent = input.mark === undefined ? voiceIntent(words, this.confirmation !== undefined) : voiceIntent(words, false) === 'ask' ? 'ask' : 'tell'
    // The open microphone hears everyone in the room: what is not addressed to the agent only acts when it is
    // a control word, which stops or answers something and starts nothing.
    const starts = routine !== undefined || intent === 'tell' || intent === 'ask' || intent === 'status'
    if (input.handsFree === true && this.wakeWord && !said.addressed && starts && input.mark === undefined) return { heard, did: 'ignored' }
    if (routine !== undefined) {
      this.runRoutine(routine.id)
      return { heard, did: 'run' }
    }
    heard = words
    switch (intent) {
      case 'status': return { heard, did: 'status', reply: this.statusLine() }
      case 'pause': this.setControl('paused'); break
      case 'resume': case 'handBack': this.setControl('agent'); break
      case 'take': this.setControl('human'); break
      case 'allow': case 'decline':
        if (this.confirmation !== undefined) this.decide(this.confirmation.info.id, intent === 'allow' ? 'allow' : 'deny')
        break
      case 'ask':
        if (input.mark !== undefined) await this.mark(input.mark)
        await this.ask(heard)
        break
      case 'tell':
        if (input.mark !== undefined) {
          await this.mark(input.mark)
          await this.send(heard)
        } else if (this.drafts.length > 0) {
          // Marks drawn and not yet sent are what the words are about.
          if (this.control === 'paused') this.setControl('agent')
          await this.send(heard)
        } else {
          const agent = this.agent ?? this.latestRoot()
          if (agent === undefined) throw new RemoteError('co-canvas/no-agent', 'Start a conversation with the agent first', {})
          this.brief.noteRequest(heard)
          agent.steer(createUserMessage({
            content: [{ type: 'text', text: voiceMessage(heard) }],
            source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Said: ${heard}`) },
          }))
        }
        break
    }
    return { heard, did: intent }
  }

  /**
   * Tell the Host the title of the window that shows this tab, so the user's clicks in it are not taken for a demonstration.
   * @param title - the document's title.
   */
  @Remote
  present(title: string): void {
    const clean = title.trim().slice(0, 200)
    if (clean === '' || this.ownTitles.includes(clean)) return
    this.ownTitles = [...this.ownTitles, clean].slice(-MAX_OWN_TITLES)
  }

  /**
   * Keep what the user did during the latest takeover as a routine that can be run again.
   * @param name - what the user calls it.
   * @returns the saved routine.
   * @throws RemoteError when the user did nothing that was recorded.
   */
  @Remote
  async saveRoutine(name: string): Promise<CanvasRoutine> {
    const steps = routineSteps(this.demo)
    if (steps.length === 0) throw new RemoteError('co-canvas/no-routine', 'There is nothing to save: take over and do it once first', { id: '' })
    // Replayable when every step was done on a page, where each element can be found again.
    const actions = this.demo.flatMap((deed): RoutineAction[] => (deed.place !== undefined && (deed.action === 'click' || deed.action === 'fill' || deed.action === 'key')
      ? [{ action: deed.action, place: deed.place, value: deed.value, secret: deed.secret }] : []))
    const routine: CanvasRoutine = {
      id: randomUUID(), name: name.trim().slice(0, 80) || `Routine ${this.routines.length + 1}`, steps, url: this.demoUrl, at: Date.now(),
      ...actions.length === this.demo.length && this.demoUrl !== '' ? { actions } : {},
    }
    this.routines = [routine, ...this.routines].slice(0, MAX_ROUTINES)
    this.demo = []
    await this.saveSettings()
    this.changed()
    return routine
  }

  /**
   * Forget a saved routine.
   * @param id - the routine.
   */
  @Remote
  async deleteRoutine(id: string): Promise<void> {
    this.routines = this.routines.filter(routine => routine.id !== id)
    await this.saveSettings()
    this.changed()
  }

  /**
   * Run a saved routine. One whose every step was done on a page is replayed there exactly, without a
   * model; any other, or with `agent`, is given to the agent to repeat.
   * @param id - the routine.
   * @param mode - `agent` to have the agent repeat it even when it could be replayed.
   * @throws RemoteError when the routine is not saved, one is already being replayed, or no conversation exists for the agent to run it in.
   */
  @Remote
  runRoutine(id: string, mode?: 'replay' | 'agent'): void {
    const routine = this.routines.find(candidate => candidate.id === id)
    if (routine === undefined) throw new RemoteError('co-canvas/no-routine', 'That routine is no longer saved', { id })
    if (this.replayRun !== undefined) throw new RemoteError('co-canvas/routine-running', 'A routine is already running', { id: this.replayRun.routine.id })
    if (mode !== 'agent' && routine.actions !== undefined && this.browser.page !== undefined) {
      this.replayRun = { routine, actions: routine.actions, done: 0, waiting: null, stop: false, resume: this.control === 'human' ? 'human' : 'agent' }
      // The agent waits while the page is operated for the user.
      if (this.control === 'agent') this.setControl('paused')
      this.changed()
      void this.replay(true)
      return
    }
    this.askAgentToRun(routineMessage(routine), routine.name)
  }

  /** Stop the routine being replayed; what it did so far stays done. */
  @Remote
  stopRoutine(): void {
    const run = this.replayRun
    if (run === undefined) return
    run.stop = true
    // A replay that waits for the user has no loop running to notice.
    if (run.waiting !== null) this.endReplay()
  }

  /** Go on with a replay that stopped for the user to fill in a password. */
  @Remote
  continueRoutine(): void {
    const run = this.replayRun
    if (run?.waiting !== 'password') return
    run.waiting = null
    // The password step is the user's; the replay goes on after it.
    run.done += 1
    if (this.control !== 'paused') this.setControl('paused')
    this.changed()
    void this.replay(false)
  }

  private askAgentToRun(text: string, name: string): void {
    const agent = this.agent ?? this.latestRoot()
    if (agent === undefined) throw new RemoteError('co-canvas/no-agent', 'Start a conversation with the agent first', {})
    if (this.control !== 'agent') this.setControl('agent')
    this.brief.noteRequest(`Run the routine "${name}"`)
    agent.steer(createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Run routine: ${name}`) },
    }))
  }

  /** End the replay: the agent's next step learns what was done on the page, as after any takeover. */
  private endReplay(): void {
    const run = this.replayRun
    if (run === undefined) return
    this.replayRun = undefined
    if (run.done > 0) {
      this.replayNotes = [
        `The user ran their routine "${run.routine.name}" on the page${run.done < run.actions.length ? `, and stopped it after ${run.done} of its ${run.actions.length} steps` : ''}. Done exactly as they recorded it:`,
        ...run.routine.steps.slice(0, run.done).map((step, i) => `${i + 1}. ${step}`),
      ]
      this.handback = 'human'
    }
    if (this.control !== run.resume) this.setControl(run.resume)
    this.changed()
  }

  /**
   * Carry out the routine's steps from where the replay stands. A password step hands the page to the
   * user; a step that may not be undoable waits for them; a step whose element cannot be found ends the
   * replay and gives the rest to the agent.
   */
  private async replay(fromStart: boolean): Promise<void> {
    const run = this.replayRun
    const page = this.browser.page
    if (run === undefined || page === undefined) return
    try {
      // The routine starts where it was recorded; a page that differs only in its fragment is already there.
      const sameDocument = (a: string, b: string): boolean => a.split('#')[0] === b.split('#')[0]
      if (fromStart && run.routine.url !== '' && !sameDocument(page.url(), run.routine.url)) await page.goto(run.routine.url, { waitUntil: 'domcontentloaded' })
      while (run.done < run.actions.length && !run.stop) {
        const action = run.actions[run.done] as RoutineAction
        const told = run.routine.steps[run.done] ?? ''
        if (action.secret) {
          // A password is never kept, so the user types it themselves.
          run.waiting = 'password'
          this.setControl('human')
          this.changed()
          return
        }
        const target = await awaitPlace(page, action.place)
        if (run.stop) break
        if (target === undefined) {
          this.handOver(run, `its element could not be found on the page as it is now (${told}).`)
          return
        }
        if (action.action !== 'fill' && looksIrreversible('browser_click', `${told} ${action.place.text}`)) {
          const box = await target.boundingBox().catch(() => null)
          const decision = await this.confirm({
            kind: 'irreversible', surface: 'browser', tool: 'routine', action: told, verb: action.action === 'key' ? 'press' : 'click',
            object: action.place.text === '' ? told : action.place.text, ...box === null ? {} : { rect: { x: box.x, y: box.y, width: box.width, height: box.height } },
          }, AbortSignal.timeout(this.config.askTimeoutMs))
          if (decision !== 'allow' && decision !== 'always') break
        }
        await replayAction(page, target, action)
        run.done += 1
        this.changed()
      }
      this.endReplay()
    } catch (error: unknown) {
      this.handOver(run, `it failed on the page (${error instanceof Error ? error.message.split('\n')[0] : String(error)}).`)
    }
  }

  /** End a replay that cannot go on and give what remains to the agent, when there is one to give it to. */
  private handOver(run: NonNullable<CoCanvas['replayRun']>, why: string): void {
    this.replayRun = undefined
    try {
      this.askAgentToRun(replayHandover(run.routine.name, run.routine.steps, run.done, why), run.routine.name)
    } catch (error: unknown) {
      // No conversation to hand it to: the replay just ends where it stopped.
      void error
      if (this.control !== run.resume) this.setControl(run.resume)
    }
    this.changed()
  }

  /**
   * Choose whether hands-free listening needs the agent to be addressed.
   * @param on - true to act only on utterances that begin with a word such as "agent".
   */
  @Remote
  async setWakeWord(on: boolean): Promise<void> {
    this.wakeWord = on
    await this.saveSettings()
    this.changed()
  }

  /** Where the work stands, in a sentence a person can hear: what waits for them first, then what the agent is doing. */
  private statusLine(): string {
    const brief = this.brief.snapshot()
    const doing = brief === null ? '' : [brief.goal, brief.progress].filter(part => part !== '').join(' — ')
    if (this.confirmation !== undefined) return `Waiting for your decision: ${this.confirmation.info.tool.replace(/_/gu, ' ')} ${this.confirmation.info.object}.`
    if (this.approvals.length > 0) return 'Waiting for your answer to a permission question in the chat.'
    if (this.question !== undefined) return `Waiting for you to mark: ${this.question.text}`
    if (this.control === 'human') return 'You have control.'
    if (this.control === 'paused') return `Paused.${doing === '' ? '' : ` ${doing}`}`
    if (!this.busy) return doing === '' ? 'Idle; nothing has been asked yet.' : `Idle. Last task: ${doing}`
    return doing === '' ? 'Working.' : `Working: ${doing}`
  }

  /**
   * Remove something the agent pointed out.
   * @param id - the pointer.
   */
  @Remote
  dismissPointer(id: string): void {
    this.pointers = this.pointers.filter(pointer => pointer.id !== id)
    this.changed()
  }

  /**
   * Decide a held action: run it, run it and remember the application, or decline it.
   * @param id - the confirmation being answered.
   * @param decision - the user's decision.
   */
  @Remote
  decide(id: string, decision: CanvasDecision): void {
    if (this.confirmation?.info.id === id) this.confirmation.settle(decision)
  }

  /**
   * Withdraw an application the user allowed; the agent's next action on it asks again.
   * @param app - the application's name as listed.
   */
  @Remote
  async revokeApp(app: string): Promise<void> {
    // Every spelling of the application's name goes with it.
    const key = appKey(app)
    for (const allowed of [...this.sessionApps]) if (appKey(allowed) === key) this.sessionApps.delete(allowed)
    for (const allowed of [...this.rememberedApps]) if (appKey(allowed) === key) this.rememberedApps.delete(allowed)
    this.changed()
    await this.saveSettings()
  }

  /**
   * Strike a step out of the agent's plan, restore it, or write on it. The agent is told at its next step.
   * @param index - 0-based step.
   * @param removed - whether the step is struck out.
   * @param note - what the user writes on the step; empty clears it.
   * @throws RemoteError when the plan has no such step.
   */
  @Remote
  editPlan(index: number, removed: boolean, note: string): void {
    const step = this.plan?.steps[index]
    if (this.plan === undefined || step === undefined) throw new RemoteError('co-canvas/no-plan-step', 'The plan has no such step', { index })
    const text = note.trim().slice(0, 300)
    const steps = this.plan.steps.map((s, i) => (i === index ? { text: s.text, removed, ...text === '' ? {} : { note: text } } : s))
    this.plan = { ...this.plan, steps }
    this.changed()
    const agent = this.agent ?? this.latestRoot()
    agent?.send(createUserMessage({
      content: [{ type: 'text', text: planEditMessage(this.plan, index) }],
      source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Plan step ${index + 1} ${removed ? 'struck out' : 'changed'}${text === '' ? '' : `: ${text}`}`) },
    }), 'next-step', false)
  }

  /**
   * Stream JPEG frames of the active page.
   * @param signal - Client observation lifetime.
   * @returns frames; slow readers receive only the newest. While the agent is paused the stream
   * holds its last frame, so the user marks a still view.
   */
  @Remote({ mode: 'stream' })
  frames(signal: AbortSignal): AsyncIterable<CanvasFrame> {
    return this.holdWhilePaused(this.browser.frames(signal), signal)
  }

  /**
   * Stream JPEG frames of the primary display.
   * @param signal - Client observation lifetime.
   * @returns frames sized in screen points, one per configured interval. While the agent is paused
   * no screenshot is taken, so the last frame stays on screen and desktop marks are cropped from it.
   * @throws RemoteError when the desktop surface is disabled.
   */
  @Remote({ mode: 'stream' })
  desktopFrames(signal: AbortSignal): AsyncIterable<CanvasFrame> {
    return this.holdWhilePaused(this.requireDesktop().frames(signal), signal)
  }

  /**
   * Ask a light model about the screen without stopping the agent. On the live view the draft marks
   * are the subject, and the agent never receives them as instructions; on a recorded step, the marks
   * drawn on that step's frame are. The question and answer are then left for the agent at its next
   * step, without waking it or asking it to reply.
   * @param question - the user's question.
   * @param step - recorded step the marks were drawn on; omitted for the live view.
   * @param marks - marks on that step's frame, in its coordinates.
   * @returns the answer's id; its text arrives through `follow`.
   */
  @Remote
  async ask(question: string, step?: string, marks?: readonly MarkInput[]): Promise<string> {
    const text = question.trim() === '' ? 'What is this?' : question.trim()
    const onStep = step === undefined ? undefined : this.history.get(step)
    if (step !== undefined && onStep === undefined) throw new RemoteError('co-canvas/no-step', 'That step is no longer kept', { step })
    const live = onStep === undefined ? this.drafts.splice(0) : []
    const subject = onStep === undefined ? live.map(p => p.mark) : marks ?? []
    const id = randomUUID()
    const choice = this.askChoice ?? await this.defaultChoice()
    const entry: SideAnswer = {
      id, question: text, answer: '', status: 'answering', model: choice === undefined ? '' : `${choice.provider}/${choice.model}`,
      at: Date.now(), marks: subject.length, ...onStep === undefined ? {} : { step: onStep.index },
    }
    this.answers = [...this.answers, entry].slice(-MAX_ANSWERS)
    if (this.pauseOnAsk && this.control === 'agent') this.control = 'paused'
    this.changed()
    void this.answer$(entry, choice, onStep, live, marks ?? [])
    return id
  }

  /**
   * List the models that can answer side questions: every model of every provider with credentials.
   * @returns models, image-capable ones first.
   */
  @Remote
  async askModels(): Promise<ModelChoice[]> {
    const llm = this.ctx.get('llm')
    return llm === undefined ? [] : listChoices(llm, AbortSignal.timeout(30_000))
  }

  /**
   * Choose the model that answers side questions and summarizes the task brief.
   * @param choice - the model, as listed by `askModels`.
   */
  @Remote
  async setAskModel(choice: ModelChoice): Promise<void> {
    this.askChoice = choice
    this.changed()
    await this.saveSettings()
  }

  /**
   * Pause the agent while a side question is answered, or let it keep working.
   * @param on - pause while answering.
   */
  @Remote
  async setPauseOnAsk(on: boolean): Promise<void> {
    this.pauseOnAsk = on
    this.changed()
    await this.saveSettings()
  }

  /**
   * Correct the task brief's goal; an empty goal returns to following the user's requests.
   * @param goal - the goal as the user wants it understood.
   */
  @Remote
  editGoal(goal: string): void {
    this.brief.edit(goal)
  }

  /**
   * The screen after one recorded step.
   * @param step - step id.
   * @returns the frame.
   * @throws RemoteError when the step is no longer kept.
   */
  @Remote
  async stepFrame(step: string): Promise<CanvasFrame> {
    const frame = await this.history.frame(step)
    if (frame === undefined) throw new RemoteError('co-canvas/no-step', 'That step is no longer kept', { step })
    return frame
  }

  /**
   * Send the agent back to an earlier step: its next browser or desktop action is refused, and it
   * receives the step's screen with the user's marks, the actions it took since, and the request to
   * return to that state before continuing. The agent resumes if it was paused.
   * @param step - step id.
   * @param marks - marks on that step's frame, in its coordinates.
   * @param note - what went wrong, in the user's words.
   * @throws RemoteError when the step is gone or no agent has acted yet.
   */
  @Remote
  async rewind(step: string, marks: readonly MarkInput[], note: string): Promise<void> {
    const target = this.history.get(step)
    if (target === undefined) throw new RemoteError('co-canvas/no-step', 'That step is no longer kept', { step })
    const agent = this.agent ?? this.latestRoot()
    if (agent === undefined) throw new RemoteError('co-canvas/no-agent', 'Start a conversation with the agent first', {})
    const later = this.history.after(step)
    const lines = [`<user_rewind step="${target.index}">`,
      `The user went back to step ${target.index} of your work, after you ran ${target.tool} ${target.action}, and marked where it went wrong.`,
      `The screen then: ${[target.app, target.window, target.url].filter(x => x !== '').join(' · ') || 'unknown'}.`]
    if (note.trim() !== '') lines.push(`The user says: "${note.trim()}"`)
    for (const [i, mark] of marks.entries()) lines.push(`Mark ${i + 1}: ${mark.shape} at (${Math.round(mark.rect.x)}, ${Math.round(mark.rect.y)}) on that screen${mark.note === undefined || mark.note === '' ? '' : `, note: "${mark.note}"`}.`)
    if (later.length > 0) {
      lines.push('What you did after that step, oldest first:')
      for (const s of later) lines.push(`${s.index}. ${s.tool} ${s.action}${s.irreversible ? ' (may not be undoable)' : ''}`)
    }
    lines.push(`Return to the state of step ${target.index} before continuing: undo or navigate back where you can${target.url === '' ? '' : ` (the page then was ${target.url})`}. `
      + 'Actions such as submitting, paying, or sending cannot be undone; if you took one, tell the user instead of repeating it.')
    lines.push('</user_rewind>')
    const crops = await this.history.crops(step, marks, this.config.cropMargin)
    const accepts = crops.length > 0 && this.ctx.get('attachments') !== undefined
      && await routeAcceptsImages(this.ctx, { agent, signal: AbortSignal.timeout(30_000) })
    const images: ContentBlock[] = accepts ? (await this.storeImages(crops.slice(-this.config.maxCropsPerMessage))).map(attachment => ({ type: 'image', attachment })) : []
    if (note.trim() !== '') this.brief.noteRequest(note)
    this.rewound = true
    this.handback = undefined
    if (this.control !== 'agent') this.control = 'agent'
    this.changed()
    agent.steer(createUserMessage({
      content: [{ type: 'text', text: lines.join('\n') }, ...images],
      source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Back to step ${target.index}${note.trim() === '' ? '' : `: ${note.trim()}`}`) },
    }))
  }

  /**
   * Mark the real screen: after a delay, show a frozen screenshot full screen and collect marks on it.
   * @param delayMs - time to bring the screen to mark to the front.
   * @param locale - language of the marker's toolbar, the panel's own.
   * @param defaultQuestion - question asked when the user asks without writing a note, in that language.
   * @param hold - keep sent marks as drafts instead of delivering them: the user's spoken words follow through `voice` and take them along.
   * @returns what the user chose and how many marks were recorded.
   * @throws RemoteError when the desktop surface is disabled.
   */
  @Remote
  async markScreen(delayMs: number, locale?: string, defaultQuestion?: string, hold?: boolean): Promise<ScreenMarkOutcome> {
    const desktop = this.requireDesktop()
    if (this.screenMarking) return { action: 'cancel', marks: 0 }
    this.screenMarking = true
    try {
      await new Promise(resolve => setTimeout(resolve, Math.min(Math.max(0, delayMs), 10_000)))
      const shot = await desktop.screenshot()
      const held = this.confirmation?.info
      // The marker is interactive by nature, so it always opens a window, even beside a headless shared browser.
      const result = await markOnScreen(shot, {
        headless: false,
        ...this.config.executablePath === undefined ? {} : { executablePath: this.config.executablePath },
        ...this.config.channel === undefined ? {} : { channel: this.config.channel },
        ...locale === undefined ? {} : { locale },
        // The frozen screen shows what the tab shows: the action that waits and what the agent pointed out.
        overlay: {
          ...held === undefined ? {} : { pending: { text: `${held.tool} ${held.action}`.trim().slice(0, 300), ...held.surface === 'desktop' && held.rect !== undefined ? { rect: held.rect } : {} } },
          pointers: this.pointers.flatMap(pointer => (pointer.surface === 'desktop' && pointer.rect !== undefined ? [{ text: pointer.text, rect: pointer.rect }] : [])),
          listening: hold === true,
        },
      }, AbortSignal.timeout(this.config.askTimeoutMs))
      if (result.action === 'cancel') return { action: 'cancel', marks: 0 }
      if (result.action === 'allow' || result.action === 'deny') {
        if (held !== undefined) this.decide(held.id, result.action)
        return { action: result.action, marks: 0 }
      }
      for (const input of result.marks) await this.recordDesktop({ ...input, surface: 'desktop' }, shot)
      if (hold === true && result.action === 'send') return { action: 'hold', marks: result.marks.length }
      if (result.action === 'ask') {
        const notes = result.marks.map(m => m.note ?? '').filter(n => n !== '').join('; ')
        await this.ask(notes === '' ? defaultQuestion ?? '' : notes)
      }
      else {
        if (this.control === 'paused') this.setControl('agent')
        await this.send()
      }
      return { action: result.action, marks: result.marks.length }
    } finally {
      this.screenMarking = false
    }
  }

  /**
   * Record one mark as a draft, grounded to the element or window under its focus point. A draft
   * reaches the agent only once the user sends it; asking about it never does.
   * @param input - shape, rectangle in page CSS pixels or screen points, optional note.
   * @returns the recorded mark.
   */
  @Remote
  mark(input: MarkInput): Promise<CanvasMark> {
    return input.surface === 'desktop' ? this.recordDesktop(input, undefined) : this.record(input, undefined)
  }

  /**
   * Withdraw a draft or an undelivered mark.
   * @param id - mark id.
   */
  @Remote
  removeMark(id: string): void {
    this.drafts = this.drafts.filter(p => p.mark.id !== id)
    this.pending = this.pending.filter(p => p.mark.id !== id)
    this.changed()
  }

  /**
   * Send the draft marks to the agent as instructions. A working agent receives them with its next
   * tool result, and an action it chose before them is refused; an idle agent takes no next step, so
   * the marks start a turn instead.
   * @param note - the user's instruction, attached to the last draft.
   */
  @Remote
  async send(note?: string): Promise<void> {
    if (this.drafts.length === 0) return
    const text = note?.trim() ?? ''
    const drafts = this.drafts.splice(0)
    const last = drafts.at(-1)
    if (last !== undefined && text !== '') {
      const joined = last.mark.note === undefined || last.mark.note === '' ? text : `${last.mark.note}; ${text}`
      drafts[drafts.length - 1] = { ...last, mark: { ...last.mark, note: joined.slice(0, 500) } }
    }
    this.pending.push(...drafts)
    // Marks sent while an action waits for a decision answer it: the action is refused with the marks.
    this.confirmation?.settle('marked')
    this.changed()
    const agent = this.busy ? undefined : this.agent ?? this.latestRoot()
    const taken = agent === undefined ? undefined : this.takePending()
    if (agent === undefined || taken === undefined) return
    const message = marksMessage(taken.pending.map(p => p.mark), taken.handback, this.config.maxMarksPerMessage, taken.demonstration)
    const images = await this.saveCrops([...taken.shots, ...taken.pending], agent, AbortSignal.timeout(30_000))
    const notes = taken.pending.map(p => p.mark.note).filter(n => n !== undefined && n !== '')
    agent.steer(createUserMessage({
      content: [{ type: 'text', text: message }, ...images.map(imageBlock)],
      source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Marks (${taken.pending.length})${notes.length === 0 ? '' : `: ${notes.join('; ')}`}`) },
    }))
  }

  /**
   * Give the browser to the agent, pause it, or take it.
   * @param control - new holder.
   */
  @Remote
  setControl(control: CanvasControl): void {
    if (control === this.control) return
    // A pause the user caused by touching the page is their own operation of it.
    if (control === 'agent') this.handback = this.control === 'human' || this.handback === 'human' || this.yielded ? 'human' : 'paused'
    if (control !== 'paused') this.yielded = false
    this.control = control
    // Taking over the desktop is showing the agent how: what the user does there is noted until they hand back.
    if (this.desktop !== undefined && this.config.recordDesktop && control === 'human') void this.startDesktopWatch()
    else this.stopDesktopWatch()
    this.changed()
  }

  /**
   * Replay the user's input on the shared browser.
   * @param input - click, scroll, text, or key press.
   * @throws RemoteError unless the user holds control.
   */
  @Remote
  async input(input: CanvasInput): Promise<void> {
    if (this.control !== 'human') throw new RemoteError('co-canvas/not-in-control', 'Take control before operating the browser', { control: this.control })
    // Keys arrive faster than the page takes them: each waits for the one before, or typed characters change places.
    const sent = this.inputChain.then(() => this.browser.input(input))
    this.inputChain = sent.catch(() => undefined)
    await sent
  }

  /**
   * Answer the open question with the marks drawn so far.
   * @param questionId - the question being answered.
   */
  @Remote
  answer(questionId: string): void {
    if (this.question?.id === questionId) this.question.settle()
  }

  private async record(input: MarkInput, page: Page | undefined): Promise<CanvasMark> {
    const margin = this.config.maxCropsPerMessage > 0 ? this.config.cropMargin : undefined
    const { target, crop } = await this.browser.capture(page, input.shape, input.rect, focusOf(input), margin)
    const where = await this.browser.describe(page)
    const mark: CanvasMark = {
      ...input, surface: 'browser', id: randomUUID(), url: where.url, title: where.title, at: Date.now(), ...target === undefined ? {} : { target },
    }
    this.drafts.push({ mark, crop })
    this.changed()
    return mark
  }

  private async recordDesktop(input: MarkInput, shot: DesktopShot | undefined): Promise<CanvasMark> {
    const margin = this.config.maxCropsPerMessage > 0 ? this.config.cropMargin : undefined
    const { window, crop } = await this.requireDesktop().capture(input.shape, input.rect, focusOf(input), margin, shot)
    const mark: CanvasMark = {
      ...input, surface: 'desktop', id: randomUUID(), url: '', title: window?.title ?? '', at: Date.now(), ...window === undefined ? {} : { window },
    }
    this.drafts.push({ mark, crop })
    this.changed()
    return mark
  }

  private async onToolbarMessage(page: Page, message: OverlayMessage): Promise<void> {
    switch (message.type) {
      case 'hello': this.browser.pushToolbarStateTo(page, this.toolbarState(page.url())); return
      case 'mark': await this.record({ shape: message.shape, rect: message.rect, ...message.note === '' ? {} : { note: message.note } }, page); return
      case 'control': this.setControl(message.control); return
      case 'answer': this.answer(message.questionId); return
      case 'ask': await this.ask(message.question); return
      case 'send': await this.send(message.note); return
      case 'did':
        // Reported only while the agent does not hold control, so these are the user's own actions.
        {
          // The user's own actions: while they hold control or the agent is paused, and also while the
          // agent is idle, when nothing else could have pressed a key on its page.
          const idle = this.control === 'agent' && !this.busy && Date.now() > this.actingUntil
          if (this.control === 'agent' && !idle) return
          // A replay's own clicks are the routine being done, not a new demonstration.
          if (this.replayRun !== undefined && this.replayRun.waiting === null) return
          this.noteDeed({ action: message.action, what: message.what, value: message.value, secret: message.secret, ...message.place === undefined ? {} : { place: message.place } }, page.url())
          // The agent's next step learns that the screen is no longer as it left it.
          if (idle) this.handback = 'human'
          this.changed()
        }
        return
      case 'touch':
        // The user reached into the agent's browser while it worked: the agent steps aside at once.
        if (this.config.yieldOnInput && this.control === 'agent' && this.busy && Date.now() > this.actingUntil && this.confirmation === undefined && this.question === undefined) {
          this.yielded = true
          this.setControl('paused')
        }
        return
    }
  }

  private toolbarState(url: string): OverlayState {
    return {
      control: this.control,
      answer: this.answers.at(-1)?.answer ?? null,
      pending: this.pending.length,
      drafts: this.drafts.length,
      question: this.question === undefined ? null : { id: this.question.id, text: this.question.text },
      marks: [...this.pending, ...this.drafts].filter(p => p.mark.surface === 'browser' && p.mark.url === url).map(p => ({ shape: p.mark.shape, rect: p.mark.rect })),
      url,
    }
  }

  private async state(): Promise<CanvasState> {
    const page = await this.browser.describe()
    return {
      connected: this.browser.page !== undefined,
      failure: this.failure ?? null,
      ...page,
      control: this.control,
      brief: this.brief.snapshot(),
      answers: this.answers,
      askModel: this.askChoice ?? this.defaultResolved ?? null,
      pauseOnAsk: this.pauseOnAsk,
      steps: this.history.list(),
      desktop: this.desktop !== undefined,
      question: this.question === undefined ? null : { id: this.question.id, text: this.question.text },
      pending: this.pending.map(p => p.mark),
      drafts: this.drafts.map(p => p.mark),
      busy: this.busy,
      viewport: this.browser.viewport(),
      confirmation: this.confirmation?.info ?? null,
      plan: this.plan ?? null,
      apps: [...new Set([...this.rememberedApps, ...this.sessionApps])].sort(),
      pointers: this.currentPointers(page.url),
      wakeWord: this.wakeWord,
      lastReply: this.lastReply ?? null,
      yielded: this.yielded,
      approval: this.approvals[0] ?? null,
      demonstration: routineSteps(this.demo),
      routines: this.routines,
      replay: this.replayRun === undefined ? null : this.replayState(this.replayRun),
      attention: attentionOf({
        failed: this.failure !== undefined, waiting: this.question !== undefined || this.confirmation !== undefined || this.approvals.length > 0,
        held: this.control !== 'agent', busy: this.busy,
      }),
    }
  }

  /** How real input reaches the screen; replaced in tests. */
  private screen = { send: sendScreenInput, focus: focusWindow, active: activeWindow }

  /**
   * Send one real input. Keys go to whichever window has the keyboard, and answering a confirmation in
   * the tab moves the keyboard to the tab: so when this tab's window has the keyboard, it is given back
   * to the window the agent last clicked, and typing with no such window is refused. A dialog the
   * agent just opened keeps the keyboard, since that is where the typing is meant to go.
   */
  private async screenInput(input: ScreenInput): Promise<void> {
    const desktop = this.desktop
    if (desktop === undefined) throw new Error('The desktop surface is off')
    if (input.action === 'type' || input.action === 'key') {
      const active = await this.screen.active()
      if (active !== undefined && await this.isOwnWindow({ app: '', title: active.title, bounds: { x: 0, y: 0, width: 0, height: 0 } })) {
        const target = this.inputWindow?.windowId
        if (target === undefined) throw new Error('Nothing was typed: the keyboard is in the window that shows this conversation. Click inside the application first, then type.')
        await this.screen.focus(target)
      }
    }
    await this.screen.send(input)
    if (input.action === 'click' || input.action === 'double_click' || input.action === 'right_click') {
      this.inputWindow = await desktop.aimed({ screen: true, point: { x: input.x, y: input.y } })
    }
  }

  /**
   * Carry out the inputs of one `desktop_input` call, then show the agent the window that has the
   * keyboard, so it sees the result without a second call.
   */
  private async screenAct(inputs: readonly ScreenInput[], exec: ToolExecution): Promise<AskResult> {
    for (const input of inputs) await this.screenInput(input)
    const count = inputs.length === 1 ? 'Sent.' : `Sent ${inputs.length} inputs in order.`
    try {
      // Menus open and text lands a moment after the events.
      await new Promise(resolve => setTimeout(resolve, SCREEN_SETTLE_MS))
      const desktop = this.requireDesktop()
      const window = await desktop.window()
      const attachments = this.ctx.get('attachments')
      if (attachments === undefined || exec.agent === undefined || !await routeAcceptsImages(this.ctx, { agent: exec.agent, signal: exec.signal })) {
        return { text: `${count} Look at the screen before the next step.`, images: [] }
      }
      const png = await desktop.windowImage(window?.bounds)
      const ref = await attachments.saveImage({ data: png, mediaType: 'image/png', name: 'after input.png' })
      const where = window === undefined ? 'The screen now'
        : `The window in front now, "${window.title}": its top-left corner is at screen point ${Math.round(window.bounds.x)}, ${Math.round(window.bounds.y)}, so add that to a position in the picture`
      return {
        text: `${count} ${where}.`,
        images: [{ attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height, ...ref.name === undefined ? {} : { name: ref.name } }],
      }
    } catch (error: unknown) {
      // The inputs were sent; only the picture of the result is missing.
      return { text: `${count} The screen could not be captured (${String(error)}); look at it before the next step.`, images: [] }
    }
  }

  /**
   * The application that would ignore a call or stall on it: one that only reacts to real input, asked
   * for typing, keys, a menu call or its accessibility tree through the computer-use runtime.
   * @returns the application's name, or undefined when the call may go ahead.
   */
  private async unheardBy(exec: ToolExecution): Promise<string | undefined> {
    if (!this.realInputOffered || this.realInput === undefined || !RUNTIME_KEYS_AND_TREE.test(exec.name)) return undefined
    const args = typeof exec.arguments === 'object' && exec.arguments !== null ? exec.arguments as Record<string, unknown> : {}
    // A window state without the tree is a screenshot, which is harmless.
    if (/get_window_state$/u.test(exec.name) && args.include_accessibility_tree === false) return undefined
    const window = await this.aimedWindow(args)
    return window !== undefined && this.realInput.test(window.app.toLowerCase()) ? window.app : undefined
  }

  /** Add one thing the user did themselves to the next delivery and to the demonstration that can be saved. */
  private noteDeed(deed: Deed, url: string): void {
    this.deeds = [...this.deeds, deed].slice(-MAX_DEEDS)
    // What follows a delivered demonstration is a new one.
    if (this.demoDelivered) {
      this.demo = []
      this.demoDelivered = false
    }
    if (this.demo.length === 0) this.demoUrl = url
    this.demo = [...this.demo, deed].slice(-MAX_DEEDS)
  }

  /** Begin observing the user's desktop input; where it cannot be observed, follow the window in front. */
  private async startDesktopWatch(): Promise<void> {
    if (this.inputWatch !== undefined || this.frontTimer !== undefined || this.watchStarting) return
    this.watchStarting = true
    try {
      const watch = await watchInput((act) => { this.queueDesktopAct(act) })
      // The user may have handed back while the observation was starting.
      if (this.control !== 'human') {
        watch?.stop()
        return
      }
      this.inputWatch = watch
      if (watch === undefined) {
        this.frontWindow = ''
        this.frontTimer = setInterval(() => { this.queueDesktopAct(undefined) }, FRONT_WINDOW_INTERVAL_MS)
      }
    } finally {
      this.watchStarting = false
    }
  }

  private stopDesktopWatch(): void {
    this.inputWatch?.stop()
    this.inputWatch = undefined
    clearInterval(this.frontTimer)
    this.frontTimer = undefined
  }

  private queueDesktopAct(act: InputAct | undefined): void {
    this.deedQueue = this.deedQueue.then(() => this.recordDesktopAct(act)).catch((error: unknown) => {
      console.error('[co-canvas]', `could not describe what the user did on the desktop: ${String(error)}`)
    })
  }

  /** Whether a window shows this tab, its floating window, the frozen screen, or the shared browser, whose page reports for itself. */
  private async isOwnWindow(window: DesktopWindow): Promise<boolean> {
    if (window.title === 'co-canvas' || this.ownTitles.some(title => window.title.startsWith(title))) return true
    const page = await this.browser.describe()
    return page.title !== '' && window.title.startsWith(page.title) && /chrom|edge|brave/iu.test(`${window.app} ${window.title}`)
  }

  /**
   * Describe one thing the user did on the desktop: the window it landed in and, for a click, where in
   * it, with a screenshot of the place. Without an act, note the window in front when it has changed.
   */
  private async recordDesktopAct(act: InputAct | undefined): Promise<void> {
    const desktop = this.desktop
    if (desktop === undefined || this.control === 'agent') return
    const named = (window: DesktopWindow): string => `window "${window.title}"${window.app === '' ? '' : ` (${window.app})`}`
    let deed: Deed
    if (act === undefined || act.kind === 'typed' || act.kind === 'key') {
      const window = await desktop.window()
      if (window === undefined || await this.isOwnWindow(window)) return
      if (act === undefined) {
        const key = `${window.windowId ?? ''} ${window.title}`
        if (key === this.frontWindow) return
        this.frontWindow = key
        deed = { action: 'switch', what: named(window), value: '', secret: false }
      } else {
        deed = act.kind === 'typed'
          ? { action: 'type', what: named(window), value: String(act.count), secret: false }
          : { action: 'key', what: named(window), value: act.key, secret: false }
      }
    } else {
      const at = await desktop.cursor()
      if (at === undefined) return
      const captured = await desktop.capture('point', { x: at.x, y: at.y, width: 0, height: 0 }, at, act.kind === 'click' ? this.config.cropMargin : undefined)
      const window = captured.window
      if (window !== undefined && await this.isOwnWindow(window)) return
      const place = window === undefined
        ? `the desktop at screen point ${Math.round(at.x)}, ${Math.round(at.y)}`
        : `${named(window)} at ${Math.round(at.x - window.bounds.x)}, ${Math.round(at.y - window.bounds.y)} from its top-left corner`
      if (act.kind === 'scroll') deed = { action: 'scroll', what: window === undefined ? 'the desktop' : named(window), value: '', secret: false }
      else {
        deed = { action: 'click', what: `${act.button === 3 ? 'with the right button ' : act.button === 2 ? 'with the middle button ' : ''}${place}`, value: '', secret: false }
        if (captured.crop !== undefined) {
          const mark: CanvasMark = { id: randomUUID(), surface: 'desktop', shape: 'point', rect: { x: at.x, y: at.y, width: 0, height: 0 }, url: '', title: window?.title ?? '', at: Date.now() }
          this.deedShots = [...this.deedShots, { mark, crop: captured.crop }].slice(-Math.max(1, this.config.maxCropsPerMessage))
        }
      }
    }
    this.noteDeed(deed, '')
    this.changed()
  }

  private replayState(run: NonNullable<CoCanvas['replayRun']>): CanvasReplay {
    return { id: run.routine.id, name: run.routine.name, done: run.done, total: run.actions.length, waiting: run.waiting }
  }

  /** Pointers still true of the page: one drawn on a page the browser has left is withdrawn. */
  private currentPointers(url: string): CanvasPointer[] {
    const kept = this.pointers.filter(pointer => pointer.surface === 'desktop' || pointer.url === url)
    if (kept.length !== this.pointers.length) this.pointers = kept
    return kept
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
    this.browser.pushToolbarState(url => this.toolbarState(url))
  }

  private requireDesktop(): SharedDesktop {
    if (this.desktop === undefined) throw new RemoteError('co-canvas/no-desktop', 'The desktop surface is disabled', {})
    return this.desktop
  }

  /**
   * Wait for the browser launch.
   * @param signal - The waiting tool call's abort signal.
   * @returns the launch error, or undefined when the browser runs or no launch has begun.
   */
  private launchFailure(signal: AbortSignal): Promise<string | undefined> {
    if (this.launch === undefined) return Promise.resolve(undefined)
    const { promise, reject } = Promise.withResolvers<undefined>()
    const abort = (): void => { reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
    return Promise.race([this.launch.promise, promise]).finally(() => { signal.removeEventListener('abort', abort) })
  }

  /** Wait until the agent holds control. */
  /**
   * Pass frames through while the agent acts or the user holds control; while paused, stop reading
   * so the viewer keeps the last frame.
   * @param frames - the live source, read lazily.
   * @param signal - the observation lifetime.
   * @returns the frames shown to the viewer.
   */
  private async* holdWhilePaused(frames: AsyncIterable<CanvasFrame>, signal: AbortSignal): AsyncIterable<CanvasFrame> {
    const source = frames[Symbol.asyncIterator]()
    try {
      for (;;) {
        // A replay pauses the agent but moves the page: the viewer keeps seeing it.
        if (this.control === 'paused' && this.replayRun === undefined) await this.untilLive(signal)
        if (signal.aborted) return
        const next = await source.next()
        if (next.done === true) return
        yield next.value
      }
    } finally {
      await source.return?.()
    }
  }

  private untilLive(signal: AbortSignal): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<undefined>()
    const check = (): void => { if (this.control !== 'paused' || this.replayRun !== undefined || signal.aborted) resolve(undefined) }
    this.listeners.add(check)
    signal.addEventListener('abort', check, { once: true })
    return promise.finally(() => {
      this.listeners.delete(check)
      signal.removeEventListener('abort', check)
    }).then(() => {})
  }

  private untilAgentControl(signal: AbortSignal): Promise<void> {
    const released = (): boolean => this.control === 'agent'
    if (released()) return Promise.resolve()
    const { promise, resolve, reject } = Promise.withResolvers<undefined>()
    const check = (): void => { if (released()) resolve(undefined) }
    const abort = (): void => { reject(signal.reason) }
    this.listeners.add(check)
    signal.addEventListener('abort', abort, { once: true })
    return promise.finally(() => {
      this.listeners.delete(check)
      signal.removeEventListener('abort', abort)
    }).then(() => {})
  }

  private async askUser(text: string, exec: ToolExecution): Promise<AskResult> {
    const signal = exec.signal
    if (this.question !== undefined) throw new Error('another ask_user_to_mark question is still open')
    const { promise, resolve } = Promise.withResolvers<undefined>()
    const question: OpenQuestion = { id: randomUUID(), text, settle: () => { resolve(undefined) } }
    this.question = question
    this.changed()
    const timer = setTimeout(question.settle, this.config.askTimeoutMs)
    signal.addEventListener('abort', question.settle, { once: true })
    try {
      await promise
      signal.throwIfAborted()
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', question.settle)
      this.question = undefined
      this.changed()
    }
    const answered = [...this.pending.splice(0), ...this.drafts.splice(0)]
    this.changed()
    if (answered.length === 0) return { text: 'The user did not mark anything. Ask in your reply, or continue with your best judgement.', images: [] }
    const marks = marksMessage(answered.map(p => p.mark), undefined, this.config.maxMarksPerMessage)
    return { text: marks, images: exec.agent === undefined ? [] : await this.saveCrops(answered, exec.agent, exec.signal) }
  }

  /** Persist the newest crops when the agent's route accepts images. */
  private async answer$(entry: SideAnswer, choice: ModelChoice | undefined, step: CanvasStep | undefined,
    live: readonly PendingMark[], stepMarks: readonly MarkInput[]): Promise<void> {
    const update = (patch: Partial<SideAnswer>): void => {
      this.answers = this.answers.map(a => (a.id === entry.id ? { ...a, ...patch } : a))
    }
    const llm = this.ctx.get('llm')
    if (llm === undefined || choice === undefined) {
      update({ status: 'failed', answer: `No model can answer: ${this.config.askModel} is not offered by any provider with an API key. Pick a model above, or add a key in Settings > Models.` })
      this.changed()
      return
    }
    const context = [this.brief.text()]
    if (step === undefined) {
      for (const [i, p] of live.entries()) context.push(`Mark ${i + 1}: ${describeMark(p.mark)}`)
      if (live.length === 0) {
        context.push(this.lastWindow === undefined || this.brief.snapshot()?.url !== ''
          ? 'The user marked nothing; the screenshot shows the whole screen.'
          : `The user marked nothing; the screenshot shows the window the agent last acted in: "${this.lastWindow.title}".`)
      }
    } else {
      context.push(`The question is about step ${step.index} of the agent's work, after it ran ${step.tool} ${step.action}; `
        + `the screen then: ${[step.app, step.window, step.url].filter(x => x !== '').join(' · ') || 'unknown'}.`)
      for (const [i, m] of stepMarks.entries()) context.push(`Mark ${i + 1}: ${m.shape}${m.note === undefined || m.note === '' ? '' : `, note: "${m.note}"`}`)
    }
    let last = 0
    try {
      const pngs = !choice.image ? [] : await this.subjectImages(step, live, stepMarks)
      const images = await this.storeImages(pngs)
      const answer = await askSide(llm, {
        choice, context: context.join('\n'), question: `Question: ${entry.question}`, images, maxTokens: this.config.askMaxTokens,
        signal: AbortSignal.timeout(this.config.sideTimeoutMs),
      }, (text) => {
        update({ answer: text })
        if (Date.now() - last > 120) {
          last = Date.now()
          this.changed()
        }
      })
      update({ answer, status: 'done' })
      this.changed()
      this.shareAnswer(entry, answer, context.slice(1))
    } catch (error) {
      update({ status: 'failed', answer: `The answer failed: ${error instanceof Error ? error.message : String(error)}` })
      this.changed()
    }
  }

  /** The marks' crops, or the whole screen when nothing was marked. */
  private async subjectImages(
    step: CanvasStep | undefined, live: readonly PendingMark[], stepMarks: readonly MarkInput[],
  ): Promise<Buffer[]> {
    const max = Math.max(1, this.config.maxCropsPerMessage)
    if (step !== undefined) {
      if (stepMarks.length > 0) return (await this.history.crops(step.id, stepMarks, this.config.cropMargin)).slice(-max)
      const frame = await this.history.frame(step.id)
      return frame === undefined ? [] : [Buffer.from(frame.data, 'base64')]
    }
    const crops = live.flatMap(p => (p.crop === undefined ? [] : [p.crop])).slice(-max)
    if (live.length > 0) return crops
    // Nothing marked: the window the agent last acted in, so the panel and the rest of the screen do not distract the answer.
    if (this.desktop !== undefined && this.brief.snapshot()?.url === '') {
      return [await this.desktop.windowImage(this.lastWindow?.bounds)]
    }
    const frame = await this.browserFrame()
    return frame === undefined ? [] : [Buffer.from(frame.data, 'base64')]
  }

  private async browserFrame(): Promise<CanvasFrame | undefined> {
    const page = this.browser.page
    if (page === undefined) return undefined
    const jpeg = await page.screenshot({ type: 'jpeg', quality: this.config.frameQuality })
    const { width, height } = this.browser.viewport()
    return { data: jpeg.toString('base64'), width, height }
  }

  /** Leave the question and answer for the agent at its next step, without waking it. */
  private shareAnswer(entry: SideAnswer, answer: string, about: readonly string[]): void {
    const agent = this.agent ?? this.latestRoot()
    if (agent === undefined) return
    const text = [`<user_side_question${entry.step === undefined ? '' : ` step="${entry.step}"`}>`,
      'The user asked a separate assistant about the screen while you worked. This is for your information; do not answer it, '
        + 'and change your plan only if it shows you misunderstood the task.',
      `Question: ${entry.question}`, ...about, `Answer (${entry.model}): ${answer}`, '</user_side_question>'].join('\n')
    agent.send(createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'dsh-co-canvas', form: 'notice', summary: boundContextSummary(`Side question: ${entry.question}`) },
    }), 'next-step', false)
  }

  private defaultResolved: ModelChoice | undefined

  /** The configured side-question model, resolved to a provider with credentials. */
  private async defaultChoice(): Promise<ModelChoice | undefined> {
    const llm = this.ctx.get('llm')
    if (this.defaultResolved !== undefined || llm === undefined) return this.defaultResolved
    this.defaultResolved = await resolveChoice(llm, this.config.askProvider, this.config.askModel, AbortSignal.timeout(30_000))
    if (this.defaultResolved !== undefined && this.askChoice === undefined) this.changed()
    return this.defaultResolved
  }

  private async summarizeBrief(input: string, signal: AbortSignal): Promise<{ goal?: string; progress?: string } | undefined> {
    const llm: SideModels | undefined = this.ctx.get('llm')
    const choice = this.askChoice ?? await this.defaultChoice()
    if (llm === undefined || choice === undefined) return undefined
    const text = await askSide(llm, { choice: { ...choice, image: false }, context: input, question: 'Write the brief.', images: [], maxTokens: 200, signal, system: BRIEF_SYSTEM }, () => {})
    return parseBriefSummary(text)
  }

  /** Record the screen after one browser or desktop action, and note the action in the brief. */
  private async recordStep(exec: ToolExecution, surface: CanvasSurface): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, this.config.historySettleMs))
    const args = typeof exec.arguments === 'object' && exec.arguments !== null ? exec.arguments as Record<string, unknown> : {}
    const tool = exec.name.replace(/^(mcp__.+?__|cua_driver_native__)/u, '')
    const action = describeArgs(args)
    let frame: CanvasFrame | undefined
    let app = ''
    let window = ''
    let url = ''
    if (surface === 'browser') {
      frame = await this.browserFrame()
      const page = await this.browser.describe()
      window = page.title
      url = page.url
    } else if (this.desktop !== undefined) {
      frame = await this.desktop.toFrame(await this.desktop.screenshot())
      try {
        const found = await this.desktop.aimed(desktopAim(args))
        if (found !== undefined) this.lastWindow = found
        app = found?.app ?? ''
        window = found?.title ?? ''
      } catch (error) {
        // The step is kept without its window when the runtime cannot list windows.
        void error
      }
    }
    if (frame === undefined) return
    await this.history.record({ at: Date.now(), surface, tool, action, app, window, url }, frame)
    this.brief.noteAction({ tool, action, app, window, url })
  }

  /** Store PNGs as attachments for a model request. */
  private async storeImages(pngs: readonly Buffer[]): Promise<ImageAttachmentRef[]> {
    const attachments = this.ctx.get('attachments')
    if (attachments === undefined) return []
    const refs: ImageAttachmentRef[] = []
    for (const [i, png] of pngs.entries()) refs.push(await attachments.saveImage({ data: png, mediaType: png[0] === 0xff ? 'image/jpeg' : 'image/png', name: `co-canvas ${i + 1}` }))
    return refs
  }

  private async loadSettings(): Promise<void> {
    try {
      const saved = JSON.parse(await readFile(join(this.config.dataDir, 'settings.json'), 'utf8')) as Partial<Record<keyof PanelSettings, unknown>>
      const model = saved.askModel as Partial<Record<keyof ModelChoice, unknown>> | undefined
      if (typeof model?.provider === 'string' && typeof model.model === 'string') {
        this.askChoice = { provider: model.provider, model: model.model, name: typeof model.name === 'string' ? model.name : model.model, image: model.image === true }
      }
      this.pauseOnAsk = saved.pauseOnAsk === true
      this.wakeWord = saved.wakeWord !== false
      if (Array.isArray(saved.apps)) this.rememberedApps = new Set(saved.apps.filter((app): app is string => typeof app === 'string'))
      if (Array.isArray(saved.routines)) {
        this.routines = saved.routines.flatMap((value): CanvasRoutine[] => {
          const r = value as Partial<Record<keyof CanvasRoutine, unknown>> | null
          if (typeof r?.id !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.steps)) return []
          const steps = r.steps.filter((step): step is string => typeof step === 'string')
          const actions = Array.isArray(r.actions) ? r.actions.filter(isRoutineAction) : []
          return [{
            id: r.id, name: r.name, steps, url: typeof r.url === 'string' ? r.url : '', at: typeof r.at === 'number' ? r.at : 0,
            // Only a complete list can be replayed.
            ...actions.length > 0 && actions.length === steps.length ? { actions } : {},
          }]
        }).slice(0, MAX_ROUTINES)
      }
    } catch (error) {
      // No saved settings yet: the configured defaults apply.
      void error
    }
  }

  private async saveSettings(): Promise<void> {
    await mkdir(this.config.dataDir, { recursive: true })
    const settings: PanelSettings = {
      ...this.askChoice === undefined ? {} : { askModel: this.askChoice }, pauseOnAsk: this.pauseOnAsk, wakeWord: this.wakeWord, apps: [...this.rememberedApps].sort(), routines: this.routines,
    }
    await writeFile(join(this.config.dataDir, 'settings.json'), JSON.stringify(settings, null, 2))
  }

  private async saveCrops(marks: readonly PendingMark[], agent: Agent, signal: AbortSignal): Promise<StoredImage[]> {
    const attachments = this.ctx.get('attachments')
    const crops = marks.filter(p => p.crop !== undefined).slice(-this.config.maxCropsPerMessage)
    if (crops.length === 0 || attachments === undefined || !await routeAcceptsImages(this.ctx, { agent, signal })) return []
    const saved: StoredImage[] = []
    for (const { mark, crop } of crops) {
      const ref = await attachments.saveImage({ data: crop as Buffer, mediaType: 'image/png', name: `mark ${mark.id.slice(0, 8)}.png` })
      saved.push({ attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height,
        ...ref.name === undefined ? {} : { name: ref.name } })
    }
    return saved
  }

  /**
   * Refuse an action chosen before the user's latest marks, or before the user operated the screen.
   * A bare pause changes nothing on the screen, so the action runs and the handback follows its result.
   */
  private staleDenial(): { kind: 'deny'; reason: string } | undefined {
    if (this.pending.length === 0 && this.handback !== 'human') return undefined
    const taken = this.takePending()
    if (taken === undefined) return undefined
    const marks = marksMessage(taken.pending.map(p => p.mark), taken.handback, this.config.maxMarksPerMessage, taken.demonstration)
    // A refusal carries text only; the crops follow with the next tool result.
    this.carried.push(...taken.shots, ...taken.pending.filter(p => p.crop !== undefined))
    return { kind: 'deny', reason: `${STALE_ACTION}\n${marks}` }
  }

  /**
   * Hold an action for the user when it needs their decision: a desktop action on an application they
   * have not allowed, or an action that may not be undoable. The user sees the action and, where it can
   * be located, a box around its target.
   * @param exec - the tool call.
   * @param surface - where it acts.
   * @returns the refusal, or undefined when the action may run.
   */
  private async oversee(exec: ToolExecution, surface: CanvasSurface): Promise<{ kind: 'deny'; reason: string } | undefined> {
    const args = typeof exec.arguments === 'object' && exec.arguments !== null ? exec.arguments as Record<string, unknown> : {}
    // Real input is judged by what it does: `desktop_key` with Enter is a key press like any other.
    const tool = exec.name === SCREEN_INPUT_TOOL ? `desktop_${typeof args.action === 'string' ? args.action : 'input'}` : exec.name.replace(/^(mcp__.+?__|cua_driver_native__)/u, '')
    const action = describeArgs(args)
    // The window that shows this tab is where the user allows and declines: the agent never operates it.
    let aimedAt = surface === 'desktop' ? await this.aimedWindow(args) : undefined
    // Real typing lands in the window that has the keyboard, which is not always the one on top.
    if (exec.name === SCREEN_INPUT_TOOL && typeof args.x !== 'number') {
      const active = await this.screen.active().catch(() => undefined)
      if (active !== undefined) aimedAt = await this.aimedWindow({ window_id: active.id }) ?? aimedAt
    }
    if (aimedAt !== undefined && await this.isOwnWindow(aimedAt)) {
      // Real typing while this tab has the keyboard is given back to the window the agent last clicked.
      const typing = exec.name === SCREEN_INPUT_TOOL && typeof args.x !== 'number'
      if (!typing || this.inputWindow === undefined) return { kind: 'deny', reason: OWN_WINDOW }
      aimedAt = this.inputWindow
    }
    if (surface === 'desktop' && this.config.appAccess === 'ask') {
      const app = actionApp(tool, args, aimedAt?.app)
      if (app !== undefined) {
        if (this.blockedApps.test(app.toLowerCase())) return { kind: 'deny', reason: APP_BLOCKED }
        if (!this.appAllowed(app)) {
          if (this.watchers === 0) return { kind: 'deny', reason: `${APP_UNASKED} Application: ${app}.` }
          // The first action on an application is shown where it will land, like any held action.
          const where = await this.desktopTarget(args)
          const decision = await this.confirm({ kind: 'app', surface, tool, action, ...actionSummary(tool, args), app, ...where === undefined ? {} : { rect: where } }, exec.signal)
          if (decision === 'marked') return this.staleDenial()
          if (decision === 'deny') return { kind: 'deny', reason: DECLINED }
          this.sessionApps.add(app)
          if (decision === 'always') {
            this.rememberedApps.add(app)
            await this.saveSettings()
          }
          this.changed()
        }
      }
    }
    const confirms = this.config.confirmRisky === 'always' || (this.config.confirmRisky === 'watched' && this.watchers > 0)
    if (!confirms) return undefined
    // The agent's wording of its target may leave out what the element says: "the Plan A card" for a button that reads "Submit order".
    const label = surface === 'browser' ? await this.targetLabel(args) : ''
    // Ending an application can lose what the user has not saved, whatever the call says.
    // Real input is judged by its keys, not by the words typed: a line break or Return presses Enter,
    // which can send or submit, and a key such as Delete is named.
    const real = exec.name === SCREEN_INPUT_TOOL ? realInputRisk(args) : undefined
    // What is typed is content, not a command: the words "book" or "order" in a cell do not make typing them risky.
    const risky = real !== undefined ? real.enter || looksIrreversible('', real.keys) : ENDS_APP.test(tool) || looksIrreversible(tool, `${action} ${label}`)
    if (!risky) return undefined
    // Enter alone, with no risky word about it: on the desktop it is asked about once per application and request,
    // or filling a table would ask at every row.
    const enterOnly = surface === 'desktop' && !ENDS_APP.test(tool) && (real !== undefined ? !looksIrreversible('', real.keys) : !looksIrreversible('', `${action} ${label}`))
    const enterIn = enterOnly ? appKey(aimedAt?.app ?? '') : undefined
    if (enterIn !== undefined && this.enterAllowed.has(enterIn)) return undefined
    const rect = surface === 'browser' ? await this.locateTarget(args) : await this.desktopTarget(args)
    const decision = await this.confirm({ kind: 'irreversible', surface, tool, action, ...actionSummary(tool, args, label), ...rect === undefined ? {} : { rect } }, exec.signal)
    if (decision === 'marked') return this.staleDenial()
    if (decision === 'deny') return { kind: 'deny', reason: DECLINED }
    if (enterIn !== undefined) this.enterAllowed.add(enterIn)
    return undefined
  }

  /** What the element a browser call names says on the page: from the latest snapshot for a reference, from the page for a selector. */
  private async targetLabel(args: Readonly<Record<string, unknown>>): Promise<string> {
    const target = [args.target, args.ref, args.selector].find((value): value is string => typeof value === 'string' && value.trim() !== '')
    if (target === undefined) return ''
    return this.snapshot?.get(target.trim())?.name ?? await this.browser.label(target)
  }

  /** Whether the user allowed this application, under any spelling of its name. */
  private appAllowed(app: string): boolean {
    const key = appKey(app)
    return [...this.sessionApps, ...this.rememberedApps].some(allowed => appKey(allowed) === key)
  }

  /** Box of the element a browser call names, by selector or by snapshot reference. */
  private async locateTarget(args: Readonly<Record<string, unknown>>): Promise<CanvasRect | undefined> {
    const target = [args.target, args.ref, args.selector].find((value): value is string => typeof value === 'string' && value.trim() !== '')
    return target === undefined ? undefined : this.browser.locate(target, this.snapshot?.get(target.trim()))
  }

  /** Box around the point a desktop action names, in screen points. */
  private async desktopTarget(args: Readonly<Record<string, unknown>>): Promise<CanvasRect | undefined> {
    const aim = desktopAim(args)
    if (this.desktop === undefined || aim.point === undefined) return undefined
    const box = (x: number, y: number): CanvasRect => ({ x: x - POINT_BOX, y: y - POINT_BOX, width: POINT_BOX * 2, height: POINT_BOX * 2 })
    if (aim.screen) return box(aim.point.x, aim.point.y)
    try {
      // The point is relative to the window the action names.
      const window = await this.desktop.aimed(aim)
      return window === undefined ? undefined : box(window.bounds.x + aim.point.x, window.bounds.y + aim.point.y)
    } catch (error: unknown) {
      // The runtime cannot list windows: the action is shown without a box.
      void error
      return undefined
    }
  }

  /**
   * The window a desktop action would land in, when the runtime can tell: the window it names, the
   * one under its point on the screen, or the frontmost one for a keystroke at the desktop.
   */
  private async aimedWindow(args: Readonly<Record<string, unknown>>): Promise<DesktopWindow | undefined> {
    if (this.desktop === undefined) return undefined
    try {
      return await this.desktop.aimed(desktopAim(args))
    } catch (error: unknown) {
      // The runtime cannot list windows: the action names no application and is not asked about.
      void error
      return undefined
    }
  }

  /** Show one held action and wait for the user; an unanswered one is declined when the wait runs out. */
  private async confirm(info: Omit<CanvasConfirmation, 'id'>, signal: AbortSignal): Promise<Settled> {
    if (this.confirmation !== undefined) return 'deny'
    const { promise, resolve } = Promise.withResolvers<Settled>()
    const open: OpenConfirmation = { info: { ...info, id: randomUUID() }, settle: resolve }
    const decline = (): void => { resolve('deny') }
    this.confirmation = open
    this.changed()
    const timer = setTimeout(decline, this.config.askTimeoutMs)
    signal.addEventListener('abort', decline, { once: true })
    try {
      const settled = await promise
      signal.throwIfAborted()
      return settled
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', decline)
      this.confirmation = undefined
      this.changed()
    }
  }

  private sharePlan(steps: readonly string[], current: number | undefined, exec: ToolExecution): string {
    if (!this.isRoot(exec.agent)) return 'Noted. Only the top-level conversation shows its plan to the user.'
    this.plan = mergePlan(this.plan, newPlan(steps, current))
    this.changed()
    const struck = this.plan.steps.flatMap((step, i) => (step.removed ? [i + 1] : []))
    return `The user sees this plan beside the live view and may strike steps out or write on them; you will be told.${
      struck.length === 0 ? '' : ` The user already struck out step ${struck.join(', ')}: do not carry ${struck.length === 1 ? 'it' : 'them'} out.`}`
  }

  private async showUser(text: string, target: string | undefined, region: readonly number[] | undefined, surface: CanvasSurface, exec: ToolExecution): Promise<string> {
    if (!this.isRoot(exec.agent)) return 'Noted. Only the top-level conversation points things out to the user.'
    const [x1, y1, x2, y2] = region ?? []
    const rect = x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined
      ? { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
      : surface === 'browser' && target !== undefined ? await this.browser.locate(target, this.snapshot?.get(target.trim())) : undefined
    const url = surface === 'browser' ? (await this.browser.describe()).url : ''
    const pointer: CanvasPointer = { id: randomUUID(), surface, text: text.trim().slice(0, 300), url, ...rect === undefined ? {} : { rect } }
    this.pointers = [...this.pointers, pointer].slice(-MAX_POINTERS)
    this.changed()
    return rect === undefined
      ? 'The user sees your note beside the live view, but the place could not be located, so nothing is drawn on it. Name the element by a reference from the latest snapshot, by a CSS selector, or give a region.'
      : 'The user sees a box there with your note beside the live view.'
  }

  private async zoomScreen(surface: CanvasSurface, region: readonly number[], exec: ToolExecution): Promise<AskResult> {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = region
    const rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
    if (rect.width < 4 || rect.height < 4) throw new Error('region must be [x1, y1, x2, y2] with at least 4 units between the corners')
    const png = surface === 'desktop' ? await this.requireDesktop().windowImage(rect) : await this.browser.zoom(rect)
    if (png === undefined) throw new Error('the shared browser has no page to look at')
    const attachments = this.ctx.get('attachments')
    if (attachments !== undefined && exec.agent !== undefined && await routeAcceptsImages(this.ctx, { agent: exec.agent, signal: exec.signal })) {
      const ref = await attachments.saveImage({ data: png, mediaType: 'image/png', name: 'zoom.png' })
      return {
        text: `The ${surface} area (${Math.round(rect.x)}, ${Math.round(rect.y)}) to (${Math.round(rect.x + rect.width)}, ${Math.round(rect.y + rect.height)}), enlarged.`,
        images: [{ attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height, ...ref.name === undefined ? {} : { name: ref.name } }],
      }
    }
    // A route without image input gets the file instead, for a tool that can read images for it.
    const dir = join(this.config.dataDir, 'zoom')
    await mkdir(dir, { recursive: true })
    const file = join(dir, `${randomUUID()}.png`)
    await writeFile(file, png)
    return { text: `You cannot view images on this model. The enlarged area was saved to ${file}; ask about it with ask_image if you have that tool.`, images: [] }
  }

  private takePending(): { pending: PendingMark[]; handback: CanvasControl | undefined; demonstration: string[]; shots: PendingMark[] } | undefined {
    if (this.pending.length === 0 && this.handback === undefined) return undefined
    if (this.deeds.length > 0) this.demoDelivered = true
    const demonstration = [...this.replayNotes.splice(0), ...demonstrationLines(this.deeds.splice(0), MAX_DEEDS)]
    const shots = demonstration.length === 0 ? [] : this.deedShots.splice(0)
    if (shots.length > 0) demonstration.push(`Screenshots of the last ${shots.length === 1 ? 'place' : `${shots.length} places`} they clicked on the desktop follow in order, the point drawn in red.`)
    const taken = { pending: this.pending.splice(0), handback: this.handback, demonstration, shots }
    this.handback = undefined
    this.changed()
    return taken
  }

  /**
   * Whether an agent is a top-level conversation; executions without an agent count as top-level.
   * A subagent's Session and a side conversation record their origin, and neither is the conversation the user marks for.
   * @param agent - the executing or receiving agent.
   * @returns false for a subagent or a side conversation.
   */
  private isRoot(agent: Agent | undefined): boolean {
    const origin = agent?.session.header.origin
    return origin !== 'subagent' && origin !== 'side'
  }

  /** The most recently registered top-level conversation, for input that arrives before any agent acted. */
  private latestRoot(): Agent | undefined {
    return this.ctx.get('agents')?.list().findLast(agent => this.isRoot(agent))
  }

  private async takeDelivery(exec: ToolExecution): Promise<UserMessage | undefined> {
    const taken = this.takePending()
    const carried = this.carried.splice(0)
    if (taken === undefined && carried.length === 0) return undefined
    const text = taken === undefined
      ? CARRIED_CROPS
      : marksMessage(taken.pending.map(p => p.mark), taken.handback, this.config.maxMarksPerMessage, taken.demonstration)
    const images = exec.agent === undefined ? [] : await this.saveCrops([...carried, ...taken?.shots ?? [], ...taken?.pending ?? []], exec.agent, exec.signal)
    if (taken === undefined && images.length === 0) return undefined
    const content: ContentBlock[] = [{ type: 'text', text }, ...images.map(imageBlock)]
    return createUserMessage({ content, source: { kind: 'dsh-co-canvas' } })
  }
}

/** Point a mark refers to: a box's centre, an arrow's head, or the point itself. */
function focusOf(input: MarkInput): { x: number; y: number } {
  const { x, y, width, height } = input.rect
  return input.shape === 'box' ? { x: x + width / 2, y: y + height / 2 } : input.shape === 'arrow' ? { x: x + width, y: y + height } : { x, y }
}
