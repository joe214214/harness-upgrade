/**
 * The floating window: a small always-on-top window with the controls, so the user can watch,
 * answer and talk to the agent while they work in any other application. It is a Document
 * Picture-in-Picture window of the tab, which the browser keeps above every other window.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CanvasControl, CanvasDecision, CanvasState } from '@deepseek-ai/dsh-co-canvas/types'
import type { Voice } from './useVoice.ts'
import css from './CanvasBody.module.css'
import type {} from './locales.ts'

type T = PropsLocale<'coCanvas'>['t']

interface PictureInPicture { requestWindow: (options: { width: number; height: number }) => Promise<Window> }

const api = (): PictureInPicture | undefined => (globalThis as { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture

/** Size of the floating window in CSS pixels. */
const HUD_SIZE = { width: 400, height: 250 }

/** Give the floating window the tab's styles, theme and language. */
function dress(target: Document): void {
  for (const sheet of document.styleSheets) {
    try {
      const style = target.createElement('style')
      style.textContent = [...sheet.cssRules].map(rule => rule.cssText).join('\n')
      target.head.append(style)
    } catch (error) {
      // A sheet from another origin cannot be read; it is linked instead.
      void error
      if (sheet.href === null) continue
      const link = target.createElement('link')
      link.rel = 'stylesheet'
      link.href = sheet.href
      target.head.append(link)
    }
  }
  for (const [from, to] of [[document.documentElement, target.documentElement], [document.body, target.body]] as const) {
    for (const attribute of from.attributes) if (attribute.name !== 'style') to.setAttribute(attribute.name, attribute.value)
  }
  target.title = document.title
  target.body.style.margin = '0'
}

/**
 * Open and close the floating window.
 * @returns whether the browser offers one, the open window's body, and the two actions.
 */
export function useFloat(): { readonly supported: boolean; readonly host: HTMLElement | null; readonly open: () => Promise<void>; readonly close: () => void } {
  const [floating, setFloating] = useState<Window | null>(null)
  const close = useCallback(() => { setFloating((current) => { current?.close(); return null }) }, [])
  useEffect(() => () => { floating?.close() }, [floating])
  return {
    supported: api() !== undefined,
    host: floating?.document.body ?? null,
    open: async () => {
      const opened = await api()?.requestWindow(HUD_SIZE)
      if (opened === undefined) return
      dress(opened.document)
      // The user closing the window docks the controls back into the tab.
      opened.addEventListener('pagehide', () => { setFloating(current => (current === opened ? null : current)) })
      setFloating(opened)
    },
    close,
  }
}

/**
 * Render the floating window's content into its document.
 * @param props - where to render, the live state, the actions, the voice, and localized copy.
 * @returns the portal, or nothing while the window is closed.
 */
export function Hud({ host, state, voice, setControl, decide, answer, pointAndTalk, t }: {
  readonly host: HTMLElement | null
  readonly state: CanvasState | null
  readonly voice: Voice
  readonly setControl: (control: CanvasControl) => void
  readonly decide: (id: string, decision: CanvasDecision) => void
  readonly answer: (id: string) => void
  /** Freeze the screen for marking while recording; absent without a desktop surface. */
  readonly pointAndTalk: (() => void) | undefined
  readonly t: T
}): ReactNode {
  if (host === null) return null
  const control = state?.control ?? 'agent'
  const attention = state?.attention ?? 'idle'
  const confirmation = state?.confirmation ?? null
  const question = state?.question ?? null
  const pointer = state?.pointers.at(-1)
  const status = state?.yielded === true ? t('yielded.title')
    : attention === 'idle' ? t(control === 'agent' ? 'control.idle' : `control.${control}`) : t(`hud.${attention}`)
  return createPortal(<div className={css.hud}
    onKeyDown={(event) => {
      if (confirmation === null) return
      if (event.key === 'Enter') { event.preventDefault(); decide(confirmation.id, 'allow') }
      if (event.key === 'Escape') { event.preventDefault(); decide(confirmation.id, 'deny') }
    }}>
    <div className={css.hudHead}>
      <span className={css.attention} data-attention={attention === 'idle' ? 'none' : attention} />
      <span className={css.hudStatus}>{status}</span>
    </div>
    {state?.brief != null && state.brief.goal !== '' && <div className={css.hudGoal} title={state.brief.goal}>{state.brief.goal}</div>}
    {confirmation !== null && <div className={css.hudAsk} role="alertdialog" aria-label={t(confirmation.kind === 'app' ? 'confirm.appTitle' : 'confirm.riskTitle')}>
      <strong>{confirmation.kind === 'app' ? t('confirm.app', { app: confirmation.app ?? '' }) : t(confirmation.tool === 'routine' ? 'confirm.routine' : 'confirm.wants', { what: t(`verb.${confirmation.verb}`, { object: confirmation.object }) })}</strong>
      {confirmation.kind !== 'app' && <span className={css.confirmHint}>{t('confirm.undo')}</span>}
      <div className={css.group}>
        <Button size="sm" variant="primary" onClick={() => { decide(confirmation.id, 'allow') }}>{t('confirm.allow')}</Button>
        <Button size="sm" variant="outline" onClick={() => { decide(confirmation.id, 'deny') }}>{t('confirm.deny')}</Button>
      </div>
    </div>}
    {confirmation === null && question !== null && <div className={css.hudAsk}>
      <span>{t('ask')} <strong>{question.text}</strong></span>
      <Button size="sm" variant="primary" onClick={() => { answer(question.id) }}>{t('answer')}</Button>
    </div>}
    {confirmation === null && state?.approval != null && <div className={css.hudAsk}>
      <strong>{t('approval.title')}</strong>
      <span className={css.confirmHint}>{state.approval.tool}{state.approval.reason === '' ? '' : ` — ${state.approval.reason}`}</span>
    </div>}
    {state?.replay != null && <div className={css.hudGoal}>{t('replay.title', { name: state.replay.name, done: String(state.replay.done), total: String(state.replay.total) })}{state.replay.waiting === 'password' ? ` — ${t('replay.password')}` : ''}</div>}
    {confirmation === null && question === null && pointer !== undefined && <div className={css.hudGoal}>{t('pointers.title')}: {pointer.text}</div>}
    <div className={css.hudRow}>
      {!voice.handsFree && <Button size="sm" variant={voice.talk === 'listening' ? 'primary' : 'outline'} disabled={voice.talk === 'working'} aria-pressed={voice.talk === 'listening'}
        onClick={() => { if (voice.talk === 'listening') voice.stop(); else voice.start() }}>{t(voice.talk === 'listening' ? 'voice.stop' : 'voice.talk')}</Button>}
      <Button size="sm" variant={voice.handsFree ? 'primary' : 'ghost'} aria-pressed={voice.handsFree} title={t('handsFree.hint')}
        onClick={() => { voice.setHandsFree(!voice.handsFree) }}>{t('handsFree')}</Button>
      {pointAndTalk !== undefined && <Button size="sm" variant="outline" title={t('pointTalk.hint')} disabled={voice.talk !== 'idle' && !voice.handsFree} onClick={pointAndTalk}>{t('pointTalk')}</Button>}
      {control === 'agent' && <Button size="sm" variant="ghost" onClick={() => { setControl('paused') }}>{t('pause')}</Button>}
      {control === 'paused' && <Button size="sm" variant="ghost" onClick={() => { setControl('agent') }}>{t('resume')}</Button>}
      {control === 'human'
        ? <Button size="sm" variant="primary" onClick={() => { setControl('agent') }}>{t('handBack')}</Button>
        : <Button size="sm" variant="ghost" onClick={() => { setControl('human') }}>{t('take')}</Button>}
    </div>
    <div className={css.heard} role="status" {...voice.talk === 'idle' ? {} : { 'data-live': true }}>
      {voice.talk === 'listening' ? t('voice.listening') : voice.talk === 'working' ? t('voice.working') : voice.heard ?? (voice.handsFree ? t('handsFree.on') : '')}
    </div>
  </div>, host)
}
