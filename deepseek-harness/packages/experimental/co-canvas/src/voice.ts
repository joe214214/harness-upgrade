/**
 * Spoken input: what the user said while watching the agent, sorted into a control word that takes
 * effect at once, a question for the side model, or an instruction for the agent. A mark made
 * while speaking is what "this" and "here" refer to.
 * @module @deepseek-ai/dsh-co-canvas/voice
 */

/** What an utterance asks for. */
export type VoiceIntent = 'pause' | 'resume' | 'allow' | 'decline' | 'take' | 'handBack' | 'ask' | 'tell'

/** Control phrases, each the whole utterance once trailing politeness and punctuation are dropped. */
const CONTROL: readonly (readonly [Exclude<VoiceIntent, 'ask' | 'tell'>, RegExp])[] = [
  ['pause', /^(pause|stop|wait|hold on|hold it|freeze|stop it|暂停|停|停下|停一下|等一下|等等|先别动|别动)$/u],
  ['resume', /^(resume|continue|go on|carry on|keep going|继续|接着做|接着来|往下做)$/u],
  ['take', /^(take over|let me|i'?ll do it|my turn|我来|让我来|我自己来|交给我)$/u],
  ['handBack', /^(hand back|your turn|you continue|back to you|交还|还给你|你来|你继续)$/u],
]

/** Answers to a held action; they mean nothing else, so they count only while one is open. */
const ALLOW = /^(yes|yeah|yep|ok|okay|allow|allow it|go ahead|do it|approve|confirm|sure|好|好的|可以|行|允许|同意|确认|没问题|做吧|继续)$/u
const DECLINE = /^(no|nope|don'?t|do not|decline|deny|cancel|stop|不|不要|不行|别|别点|拒绝|取消|算了)$/u

const QUESTION = /[?？]\s*$|^(what|which|why|how|where|who|when|is|are|does|do|did|can|could|should)\b|吗\s*[。.]?$|什么|为什么|怎么|哪个|哪里|哪儿|多少|是不是|能不能|有没有/u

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
  readonly action: 'click' | 'fill' | 'key'
  /** What it was done to: role or tag, with its text or label. */
  readonly what: string
  /** The value filled in, or the key pressed; empty for a click and for a password. */
  readonly value: string
  /** The field is a password: its value is never reported. */
  readonly secret: boolean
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
      : deed.action === 'key' ? `pressed ${deed.value} in ${deed.what}`
        : deed.secret ? `filled in ${deed.what} (a password; its value is withheld)` : `filled in ${deed.what} with "${deed.value}"`
    lines.push(`${i + 1}. ${how}`)
  })
  return lines
}
