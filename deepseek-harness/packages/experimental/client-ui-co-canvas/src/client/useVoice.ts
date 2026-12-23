/** Talking to the agent from the tab or the floating window: one utterance at a time, or hands-free, with spoken replies. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MarkInput, VoiceInput, VoiceOutcome } from '@deepseek-ai/dsh-co-canvas/types'
import { VoiceListener, VoiceRecorder } from './recorder.ts'

/** What the views need to offer talking. */
export interface Voice {
  /** `listening` holds the microphone for one utterance; `working` waits for recognition. */
  readonly talk: 'idle' | 'listening' | 'working'
  /** What was last heard and done with it, for a few seconds. */
  readonly heard: string | null
  /** The mark drawn while speaking, shown until the utterance is sent. */
  readonly spoken: MarkInput | null
  readonly handsFree: boolean
  readonly speaking: boolean
  readonly setHandsFree: (on: boolean) => void
  readonly setSpeaking: (on: boolean) => void
  readonly start: () => void
  readonly stop: () => void
  /** Whether a mark drawn now belongs to the utterance being recorded. */
  readonly recording: () => boolean
  readonly point: (mark: MarkInput) => void
  /** Record until `during` settles, then deliver the words; `during` says whether marks wait for them. */
  readonly around: (during: () => Promise<boolean>) => Promise<void>
  /** Read text aloud when the user turned speaking on. */
  readonly say: (text: string) => void
}

const HEARD_SECONDS = 8

const saved = (key: string): boolean => {
  try { return localStorage.getItem(`dsh-co-canvas.${key}`) === '1' } catch (error) { void error; return false } // storage is off: the default applies
}
const save = (key: string, on: boolean): void => {
  try { localStorage.setItem(`dsh-co-canvas.${key}`, on ? '1' : '0') } catch (error) { void error } // storage is off: the choice lasts for this page
}

/**
 * Hold the microphone, send utterances, and speak.
 * @param options - the Host's voice call, a way to send marks alone, wording, and where errors go.
 * @returns the talking state and its actions.
 */
export function useVoice(options: {
  readonly voice: (input: VoiceInput) => Promise<VoiceOutcome>
  readonly sendMarks: () => Promise<void>
  readonly wording: (outcome: VoiceOutcome) => string
  readonly fail: (message: string) => void
}): Voice {
  const { voice, sendMarks, wording, fail } = options
  const [talk, setTalk] = useState<Voice['talk']>('idle')
  const [heard, setHeard] = useState<string | null>(null)
  const [spoken, setSpoken] = useState<MarkInput | null>(null)
  const [handsFree, setHandsFreeState] = useState(() => saved('handsFree'))
  const [speaking, setSpeakingState] = useState(() => saved('speak'))
  const recorder = useRef<VoiceRecorder | null>(null)
  const pointed = useRef<MarkInput | null>(null)
  // The latest callbacks, so a long-lived listener never calls stale ones.
  const live = useRef({ voice, sendMarks, wording, fail })
  live.current = { voice, sendMarks, wording, fail }
  const speakingRef = useRef(speaking)
  speakingRef.current = speaking
  const sayRef = useRef<(text: string) => void>(() => undefined)

  const explain = (error: unknown): void => { live.current.fail(error instanceof Error ? error.message : String(error)) }
  const deliver = useCallback(async (input: VoiceInput, quiet: boolean): Promise<VoiceOutcome | undefined> => {
    const outcome = await live.current.voice({ ...input, language: (document.documentElement.lang || navigator.language).slice(0, 2).toLowerCase() })
    if (outcome.did !== 'nothing' || !quiet) setHeard(live.current.wording(outcome))
    // An answer the Host gives at once is read aloud like any other.
    if (outcome.reply !== undefined) sayRef.current(outcome.reply)
    return outcome
  }, [])

  useEffect(() => {
    if (heard === null) return undefined
    const timer = setTimeout(() => { setHeard(null) }, HEARD_SECONDS * 1000)
    return () => { clearTimeout(timer) }
  }, [heard])

  // Hands-free: the microphone stays open and every utterance is delivered as it ends.
  useEffect(() => {
    if (!handsFree) return undefined
    const listener = new VoiceListener()
    let busy = 0
    listener.start((audioBase64) => {
      busy += 1
      setTalk('working')
      deliver({ audioBase64, handsFree: true }, true).catch(explain).finally(() => { busy -= 1; if (busy === 0) setTalk('idle') })
    }, () => typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking, () => { speechSynthesis.cancel() }).catch((error: unknown) => {
      explain(error)
      setHandsFreeState(false)
    })
    return () => { void listener.stop() }
  }, [handsFree, deliver])

  const start = (): void => {
    if (recorder.current !== null || handsFree) return
    const next = new VoiceRecorder()
    recorder.current = next
    pointed.current = null
    setSpoken(null); setHeard(null); setTalk('listening')
    next.start().catch((error: unknown) => {
      recorder.current = null
      setTalk('idle')
      explain(error)
    })
  }
  const finish = async (marksWait: boolean): Promise<void> => {
    const active = recorder.current
    if (active === null) return
    recorder.current = null
    setTalk('working')
    try {
      const audioBase64 = await active.stop()
      const mark = pointed.current
      if (audioBase64 === undefined && mark === null) {
        if (marksWait) await live.current.sendMarks()
        else setHeard(live.current.wording({ heard: '', did: 'nothing' }))
        return
      }
      const outcome = await deliver({ ...audioBase64 === undefined ? {} : { audioBase64 }, ...mark === null ? {} : { mark } }, false)
      // Marks that waited for words are sent alone when no words were heard.
      if (marksWait && outcome?.did === 'nothing') await live.current.sendMarks()
    } catch (error: unknown) {
      explain(error)
    } finally {
      pointed.current = null
      setSpoken(null)
      setTalk('idle')
    }
  }
  const say = (text: string): void => {
    if (!speakingRef.current || typeof speechSynthesis === 'undefined' || text.trim() === '') return
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 300))
    utterance.lang = document.documentElement.lang || navigator.language
    speechSynthesis.speak(utterance)
  }
  sayRef.current = say
  return {
    talk, heard, spoken, handsFree, speaking,
    setHandsFree: (on) => { save('handsFree', on); setHandsFreeState(on) },
    setSpeaking: (on) => {
      save('speak', on)
      setSpeakingState(on)
      if (!on && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    },
    start,
    stop: () => { void finish(false) },
    recording: () => recorder.current !== null,
    point: (mark) => { pointed.current = mark; setSpoken(mark) },
    around: async (during) => {
      start()
      let marksWait = false
      try { marksWait = await during() } catch (error: unknown) { explain(error) }
      if (marksWait || recorder.current === null) await finish(marksWait)
      else {
        // Nothing was marked for the words to go with: the recording is dropped unheard.
        const active = recorder.current
        recorder.current = null
        setTalk('idle')
        await active.stop().catch(() => undefined)
      }
    },
    say,
  }
}
