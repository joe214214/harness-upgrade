/** Wire types shared by the co-canvas Host service and its Web panel. */
import type {} from '@deepseek-ai/dsh-typert-protocol'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** Browser input was sent while the user did not hold control. */
    'co-canvas/not-in-control': { readonly control: CanvasControl }
    /** Marks were sent back to a past step before any agent used co-canvas or sent a message. */
    'co-canvas/no-agent': Record<string, never>
    /** A recorded step is no longer kept. */
    'co-canvas/no-step': { readonly step: string }
    /** The agent's plan has no step at that position. */
    'co-canvas/no-plan-step': { readonly index: number }
    /** Speech was sent but no speech recognition service is mounted. */
    'co-canvas/no-speech': Record<string, never>
    /** A routine was named that is not saved, or there is nothing to save as one. */
    'co-canvas/no-routine': { readonly id: string }
    /** A routine is already being replayed. */
    'co-canvas/routine-running': { readonly id: string }
    /** No configured model provider offers the model chosen for side questions. */
    'co-canvas/no-model': { readonly model: string }
    /** The desktop surface is disabled in this composition. */
    'co-canvas/no-desktop': Record<string, never>
  }
}

/** Where a mark was drawn: the shared browser's page or the primary display. */
export type CanvasSurface = 'browser' | 'desktop'

/** The desktop window under a desktop mark. Bounds are screen points. */
export interface DesktopWindow {
  /** Application name, empty when the platform does not report one. */
  readonly app: string
  readonly title: string
  readonly pid?: number
  /** Platform window id as decimal text. */
  readonly windowId?: string
  readonly bounds: CanvasRect
}

/** Who may operate the shared browser: the agent, nobody (paused), or the user. */
export type CanvasControl = 'agent' | 'paused' | 'human'

/** Rectangle in page CSS pixels of the shared browser's viewport, or in screen points on the desktop. */
export interface CanvasRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Mark kinds; an arrow points from its rectangle's origin to the opposite corner. */
export type MarkShape = 'box' | 'arrow' | 'point'

/** One mark drawn by the user on the live view. */
export interface MarkInput {
  /** Surface the rectangle refers to; omission means the browser. */
  readonly surface?: CanvasSurface
  readonly shape: MarkShape
  readonly rect: CanvasRect
  /** Free-text instruction attached to the mark. */
  readonly note?: string
}

/** The page element under a mark's focus point. */
export interface MarkTarget {
  /** Lower-case tag name. */
  readonly tag: string
  /** Visible text, trimmed and shortened. */
  readonly text: string
  /** Explicit or implicit ARIA role, when known. */
  readonly role?: string
  /** aria-label, title, placeholder, or alt text, when present. */
  readonly label?: string
  /** CSS selector that matches this element. */
  readonly selector: string
  /** 1-based position among elements with the same tag and text. */
  readonly nth: number
  /** Number of elements with the same tag and text. */
  readonly sameCount: number
}

/** A recorded mark with the page it was drawn on and its grounded element. */
export interface CanvasMark extends MarkInput {
  readonly surface: CanvasSurface
  readonly id: string
  readonly url: string
  readonly title: string
  /** Epoch milliseconds. */
  readonly at: number
  readonly target?: MarkTarget
  /** Window under a desktop mark's focus point. */
  readonly window?: DesktopWindow
}

/** A question from the agent that the user answers by marking the page. */
export interface CanvasQuestion {
  readonly id: string
  readonly text: string
}

/** Live state of the shared browser and the collaboration around it. */
export interface CanvasState {
  readonly connected: boolean
  /** Why the shared browser could not start; null while it runs or is starting. */
  readonly failure: string | null
  readonly url: string
  readonly title: string
  readonly control: CanvasControl
  /** What the agent is doing and where, kept for side questions; null before the agent acts. */
  readonly brief: TaskBrief | null
  /** Side questions and their answers, oldest first. */
  readonly answers: readonly SideAnswer[]
  /** Model that answers side questions; null when none is resolved yet. */
  readonly askModel: ModelChoice | null
  /** Pause the agent while a side question is answered. */
  readonly pauseOnAsk: boolean
  /** The agent's recorded browser and desktop actions, oldest first. */
  readonly steps: readonly CanvasStep[]
  /** Whether the desktop surface is enabled. */
  readonly desktop: boolean
  readonly question: CanvasQuestion | null
  /** Marks the user sent that the agent has not received yet. */
  readonly pending: readonly CanvasMark[]
  /** Marks drawn but neither sent nor asked about; the agent never sees them. */
  readonly drafts: readonly CanvasMark[]
  /** The top-level agent's turn is running. */
  readonly busy: boolean
  readonly viewport: { readonly width: number; readonly height: number }
  /** An action of the agent that waits for the user's decision; null when none does. */
  readonly confirmation: CanvasConfirmation | null
  /** The plan the agent shared for its current task, with the user's changes; null before it shares one. */
  readonly plan: CanvasPlan | null
  /** Desktop applications the user allowed the agent to operate. */
  readonly apps: readonly string[]
  /** What the tab's title shows without the tab being open. */
  readonly attention: CanvasAttention
  /** Things the agent pointed out on the screen for the user, oldest first. */
  readonly pointers: readonly CanvasPointer[]
  /** In hands-free listening only utterances that address the agent are instructions; control words always act. */
  readonly wakeWord: boolean
  /** The agent's latest reply to the user, for reading aloud; null before the first. */
  readonly lastReply: { readonly at: number; readonly text: string } | null
  /** The agent was paused because the user touched the shared browser while it was working. */
  readonly yielded: boolean
  /** A permission question the conversation is waiting on, asked outside this tab; null when none is open. */
  readonly approval: { readonly tool: string; readonly reason: string } | null
  /** What the user did themselves during the latest takeover, one line each; it can be saved as a routine. */
  readonly demonstration: readonly string[]
  /** Routines the user saved, newest first. */
  readonly routines: readonly CanvasRoutine[]
  /** The routine being replayed, or null. */
  readonly replay: CanvasReplay | null
}

/** How a recorded action names its element: a path, what the element says, and its place among elements of the same tag that say the same. */
export interface ElementPlace {
  readonly tag: string
  /** The element's text or value, collapsed and cut to 80 characters. */
  readonly text: string
  /** CSS path from the nearest ancestor with an id. */
  readonly selector: string
  /** 1-based position among elements with the same tag and text, and how many there were. */
  readonly nth: number
  readonly count: number
}

/** One action of a routine, as it can be done again without a model. */
export interface RoutineAction {
  readonly action: 'click' | 'fill' | 'key'
  readonly place: ElementPlace
  /** The value filled in or the key pressed; empty for a click and for a password. */
  readonly value: string
  /** The field is a password: the replay stops there for the user. */
  readonly secret: boolean
}

/** A routine being replayed on the shared browser. */
export interface CanvasReplay {
  readonly id: string
  readonly name: string
  /** Steps replayed so far, and how many the routine has. */
  readonly done: number
  readonly total: number
  /** `password`: the next step is a password field the user fills in themselves before continuing. */
  readonly waiting: 'password' | null
}

/** Something the user taught by doing it once, kept to be run again. */
export interface CanvasRoutine {
  readonly id: string
  readonly name: string
  readonly steps: readonly string[]
  /** The steps as they can be replayed exactly; present when every step was done on a page of the shared browser. */
  readonly actions?: readonly RoutineAction[]
  /** Page the demonstration started on; empty when it was not in the browser. */
  readonly url: string
  readonly at: number
}

/** Something the agent points out to the user on the live view. */
export interface CanvasPointer {
  readonly id: string
  readonly surface: CanvasSurface
  /** What the agent says about it. */
  readonly text: string
  /** Where it is, in the live view's coordinates; absent when the target could not be located. */
  readonly rect?: CanvasRect
  /** Page the pointer was drawn on; it is withdrawn when the page changes. */
  readonly url: string
}

/** One spoken or typed utterance of the user, with what they pointed at while saying it. */
export interface VoiceInput {
  /** A 16 kHz mono PCM16 WAV recording, base64; used when `text` is absent. */
  readonly audioBase64?: string
  /** The utterance as text, when it was typed or already recognized. */
  readonly text?: string
  /** What the user marked on the live view while speaking. */
  readonly mark?: MarkInput
  /** The utterance was picked up by the open microphone, not spoken into a held one: unless it addresses the agent, only control words act. */
  readonly handsFree?: boolean
  /** Language the user speaks, as a hint to recognition, such as `zh` or `en`. */
  readonly language?: string
}

/** What was understood and what was done with it. */
export interface VoiceOutcome {
  readonly heard: string
  /** `nothing`: no speech was recognized. Otherwise the intent that was carried out. */
  /** `ignored`: heard by the open microphone and not addressed to the agent. `status`: answered with `reply`. */
  readonly did: 'nothing' | 'ignored' | 'pause' | 'resume' | 'allow' | 'decline' | 'take' | 'handBack' | 'status' | 'ask' | 'tell' | 'run'
  /** What to say back to the user, when the utterance is answered at once. */
  readonly reply?: string
}

/**
 * One state for a glance: `needs-you` while a question or a confirmation waits, `failed` when the
 * browser could not start, `paused` while the user holds control, `working` during the agent's turn.
 */
export type CanvasAttention = 'idle' | 'working' | 'paused' | 'needs-you' | 'failed'

/** An action held until the user decides. */
export interface CanvasConfirmation {
  readonly id: string
  /** `irreversible`: the action may not be undoable. `app`: the agent wants to operate an application it was not yet allowed. */
  readonly kind: 'irreversible' | 'app'
  readonly surface: CanvasSurface
  /** Tool name without its provider prefix. */
  readonly tool: string
  /** The call's arguments in one line. */
  readonly action: string
  /** What the action does, for a sentence a person can read or hear: the kind of action and what it acts on. */
  readonly verb: ActionVerb
  readonly object: string
  /** Where the action lands, in the live view's coordinates; absent when the target could not be located. */
  readonly rect?: CanvasRect
  /** Application the action would operate; present for `app`. */
  readonly app?: string
}

/** The kinds of action a confirmation names in words; `other` names the tool itself. */
export type ActionVerb = 'click' | 'type' | 'write' | 'press' | 'open' | 'choose' | 'drag' | 'upload' | 'run' | 'launch' | 'close' | 'other'

/** The user's answer to a {@link CanvasConfirmation}; `always` also remembers an application. */
export type CanvasDecision = 'allow' | 'always' | 'deny'

/** The agent's plan as the user sees it. */
export interface CanvasPlan {
  readonly steps: readonly CanvasPlanStep[]
  /** 1-based step the agent says it is on; absent before it starts. */
  readonly current?: number
}

/** One planned step. */
export interface CanvasPlanStep {
  readonly text: string
  /** The user struck the step out; the agent is told to skip it. */
  readonly removed: boolean
  /** What the user wrote on the step. */
  readonly note?: string
}

/** One JPEG frame of the active page or of the primary display. */
export interface CanvasFrame {
  /** Base64 JPEG bytes. */
  readonly data: string
  /** Page CSS width and height, or screen points, the frame depicts. */
  readonly width: number
  readonly height: number
}

/** User input forwarded to the shared browser while the user has control. */
export type CanvasInput =
  | { readonly type: 'click'; readonly x: number; readonly y: number }
  | { readonly type: 'scroll'; readonly x: number; readonly y: number; readonly deltaY: number }
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'key'; readonly key: string }

/** What the user did when marking the real screen, and how many marks were recorded. */
export interface ScreenMarkOutcome {
  /** `allow` and `deny` decide the action that was waiting; `hold` keeps the marks as drafts for the words that follow. */
  readonly action: 'send' | 'ask' | 'cancel' | 'allow' | 'deny' | 'hold'
  readonly marks: number
}

/** What the agent is working on and where, recorded while it acts. */
export interface TaskBrief {
  /** The user's request, as the agent was given it or as the user corrected it. */
  readonly goal: string
  /** The user edited the goal; later requests do not replace it. */
  readonly goalEdited: boolean
  /** Application of the window the agent last acted in. */
  readonly app: string
  /** Title of that window, or of the shared browser's page. */
  readonly window: string
  /** Address of the shared browser's page when the agent last used it. */
  readonly url: string
  /** One-line summary of what is done and what is next; empty until summarized. */
  readonly progress: string
  /** Browser and desktop actions recorded in this run of the service. */
  readonly steps: number
}

/** A model that can answer side questions. */
export interface ModelChoice {
  readonly provider: string
  readonly model: string
  /** Display name. */
  readonly name: string
  /** The model accepts images, so it sees the marked screenshots. */
  readonly image: boolean
}

/** One side question about the screen and its answer. */
export interface SideAnswer {
  readonly id: string
  readonly question: string
  /** Answer text so far. */
  readonly answer: string
  readonly status: 'answering' | 'done' | 'failed'
  /** Model that answered, as provider/model. */
  readonly model: string
  /** Epoch milliseconds. */
  readonly at: number
  /** StepHistory step the question was asked on; absent for the live view. */
  readonly step?: number
  /** Number of marks the question referred to. */
  readonly marks: number
}

/** One recorded browser or desktop action of the agent, with the screen after it. */
export interface CanvasStep {
  readonly id: string
  /** 1-based position in the step history. */
  readonly index: number
  /** Epoch milliseconds. */
  readonly at: number
  readonly surface: CanvasSurface
  /** Tool name. */
  readonly tool: string
  /** Short description of the action's arguments. */
  readonly action: string
  readonly app: string
  readonly window: string
  readonly url: string
  /** The action looks like one that cannot be undone, such as submitting, paying, sending, or deleting. */
  readonly irreversible: boolean
}
