/**
 * Spoken input: what the user said while watching the agent, sorted into a control word that takes
 * effect at once, a question for the side model, or an instruction for the agent. A mark made
 * while speaking is what "this" and "here" refer to.
 * @module @deepseek-ai/dsh-co-canvas/voice
 */

import type { ElementPlace } from './types.ts'

/** What an utterance asks for. */
export type VoiceIntent = 'pause' | 'resume' | 'allow' | 'decline' | 'take' | 'handBack' | 'status' | 'ask' | 'tell'

/** Control phrases, each the whole utterance once trailing politeness and punctuation are dropped. */
const CONTROL: readonly (readonly [Exclude<VoiceIntent, 'ask' | 'tell' | 'status'>, RegExp])[] = [
  ['pause', /^(pause|stop|wait|hold on|hold it|freeze|stop it|暂停|停|停下|停一下|等一下|等等|先别动|别动|住手)$/u],
  ['resume', /^(resume|continue|go on|carry on|keep going|继续|接着做|接着来|往下做)$/u],
  ['take', /^(take over|let me|i'?ll do it|my turn|我来|让我来|我自己来|交给我)$/u],
  ['handBack', /^(hand back|your turn|you continue|back to you|交还|还给你|你来|你继续)$/u],
]

/** Answers to a held action; they mean nothing else, so they count only while one is open. */
const ALLOW = /^(yes|yeah|yep|ok|okay|allow|allow it|go ahead|do it|approve|confirm|sure|好|好的|可以|行|允许|同意|确认|没问题|做吧|继续)$/u
const DECLINE = /^(no|nope|don'?t|do not|decline|deny|cancel|stop|不|不要|不行|别|别点|拒绝|取消|算了)$/u

const QUESTION = /[?？]\s*$|^(what|which|why|how|where|who|when|is|are|does|do|did|can|could|should)\b|吗\s*[。.]?$|什么|为什么|怎么|哪个|哪里|哪儿|多少|是不是|能不能|有没有/u

/** Asking the agent how far it is: answered from the task brief at once, without a model. */
const STATUS = /^(status|progress|what are you doing|what'?s happening|what is happening|where are you|how far (are you|along)|how is it going|are you done|现在做到哪了?|做到哪了?|进度(如何|怎么样)?|你在(干嘛|干什么|做什么)|做完了吗|好了吗|怎么样了)$/u

/** Words that address the agent in hands-free listening, at the start of an utterance. */
const WAKE = /^(?:(?:hey|hi|ok|okay|嘿|喂)[\s,，]*)?(?:agent|assistant|computer|deep ?seek|小助手|助手|住手|助理)[\s,，:：.。!！]*/iu

/**
 * Take the word that addresses the agent off an utterance.
 * @param text - the transcript.
 * @returns whether the utterance was addressed to the agent, and what was said after the address.
 */
export function addressed(text: string): { readonly addressed: boolean; readonly rest: string } {
  const trimmed = text.trim()
  const match = WAKE.exec(trimmed)
  if (match === null) return { addressed: false, rest: trimmed }
  const rest = trimmed.slice(match[0].length).trim()
  // Recognition writes 助手 (assistant) as its homophone 住手 (stop). Followed by more words it is the address; alone it means stop.
  if (rest === '' && match[0].includes('住手')) return { addressed: false, rest: trimmed }
  return { addressed: true, rest }
}

/**
 * Sort one utterance.
 * @param text - the transcript.
 * @param confirming - whether an action waits for the user's decision.
 * @returns the intent; an empty transcript is `tell` and the caller ignores it.
 */
export function voiceIntent(text: string, confirming: boolean): VoiceIntent {
  const phrase = text.trim().toLowerCase().replace(/[\s,，]*(please|thanks|thank you|吧|啊|呀|哦)?[.!。！…\s]*$/u, '').trim()
  if (confirming && ALLOW.test(phrase)) return 'allow'
  if (confirming && DECLINE.test(phrase)) return 'decline'
  for (const [intent, pattern] of CONTROL) if (pattern.test(phrase)) return intent
  if (STATUS.test(phrase.replace(/[?？]+$/u, '').trim())) return 'status'
  return QUESTION.test(text.trim().toLowerCase()) ? 'ask' : 'tell'
}

/**
 * Text that carries a spoken instruction to the agent.
 * @param text - what the user said.
 * @returns the message body.
 */
export function voiceMessage(text: string): string {
  return `<user_voice>\nThe user said, while watching your screen: "${text.trim()}"\nTreat it as their instruction.\n</user_voice>`
}

/** One thing the user did on the page while they held control or the agent was paused. */
export interface Deed {
  /** `type`: characters typed on the desktop, counted and not read. `switch`: another window came to the front. */
  readonly action: 'click' | 'fill' | 'key' | 'type' | 'switch' | 'scroll'
  /** What it was done to: role or tag, with its text or label. */
  readonly what: string
  /** The value filled in, or the key pressed; empty for a click and for a password. */
  readonly value: string
  /** The field is a password: its value is never reported. */
  readonly secret: boolean
  /** How to find the element again on the page, for an action done in the shared browser. */
  readonly place?: ElementPlace
}

/**
 * Lines that tell the agent what the user did themselves, so it can continue from there and do
 * the same next time.
 * @param deeds - what the user did, oldest first.
 * @param max - most lines listed.
 * @returns numbered lines, or none.
 */
export function demonstrationLines(deeds: readonly Deed[], max: number): string[] {
  if (deeds.length === 0) return []
  const shown = deeds.slice(-max)
  const lines = ['While they had the screen, the user did this themselves; continue from the result, and do it this way next time:']
  if (deeds.length > shown.length) lines.push(`(${deeds.length - shown.length} earlier actions omitted)`)
  shown.forEach((deed, i) => {
    const how = deed.action === 'click' ? `clicked ${deed.what}`
      : deed.action === 'type' ? `typed ${deed.value} character${deed.value === '1' ? '' : 's'} in ${deed.what} (the text itself is not recorded: read it from the screen)`
      : deed.action === 'switch' ? `switched to ${deed.what}`
      : deed.action === 'scroll' ? `scrolled in ${deed.what}`
      : deed.action === 'key' ? `pressed ${deed.value} in ${deed.what}`
        : deed.secret ? `filled in ${deed.what} (a password; its value is withheld)` : `filled in ${deed.what} with "${deed.value}"`
    lines.push(`${i + 1}. ${how}`)
  })
  return lines
}

/** Something the user taught by doing it once, kept to be run again. */
export interface Routine {
  readonly id: string
  readonly name: string
  /** What the user did, one line per action, as the agent was told. */
  readonly steps: readonly string[]
  /** Page the demonstration started on; empty when it was not in the browser. */
  readonly url: string
  /** Epoch milliseconds when it was saved. */
  readonly at: number
}

/**
 * One line per action of a demonstration, without the numbering and the heading.
 * @param deeds - what the user did, oldest first.
 * @returns the steps to keep.
 */
export function routineSteps(deeds: readonly Deed[]): string[] {
  return demonstrationLines(deeds, deeds.length).slice(1).map(line => line.replace(/^\d+\. /u, ''))
}

/**
 * Text that asks the agent to repeat a routine.
 * @param routine - the saved routine.
 * @returns the message body.
 */
export function routineMessage(routine: Routine): string {
  return [
    '<user_routine>',
    `The user asks you to run "${routine.name}", which they taught you by doing it once themselves${routine.url === '' ? '' : ` starting at ${routine.url}`}. They did:`,
    ...routine.steps.map((step, i) => `${i + 1}. ${step}`),
    'Do the same now. The page may have changed since: find each element by what it is, not by where it was. Where a step filled in a password, stop and let the user fill it in.',
    '</user_routine>',
  ].join('\n')
}

/**
 * Find the routine an utterance asks to run: "run weekly report", "执行 周报".
 * @param text - the transcript.
 * @param routines - the saved routines.
 * @returns the routine, or undefined when the utterance names none.
 */
export function routineNamed(text: string, routines: readonly Routine[]): Routine | undefined {
  const match = /^(?:run|do|start|play|运行|执行|跑一下|做一下)\s*(.+?)[.!。！\s]*$/iu.exec(text.trim())
  const wanted = match?.[1]?.toLowerCase()
  if (wanted === undefined || wanted === '') return undefined
  return routines.find(routine => routine.name.toLowerCase() === wanted) ?? routines.find(routine => routine.name.toLowerCase().includes(wanted) || wanted.includes(routine.name.toLowerCase()))
}
