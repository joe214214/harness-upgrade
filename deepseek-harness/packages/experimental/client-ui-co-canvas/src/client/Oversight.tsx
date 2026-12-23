/** What waits for the user's decision, the agent's plan, and the applications the user allowed. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CanvasConfirmation, CanvasDecision, CanvasPlan, CanvasPointer, CanvasReplay, CanvasRoutine } from '@deepseek-ai/dsh-co-canvas/types'
import css from './CanvasBody.module.css'

type T = PropsLocale<'coCanvas'>['t']

/**
 * Render a held action with the user's choices; an application can also be allowed for good.
 * @param props - the confirmation, the decision action, and localized copy.
 * @returns the banner.
 */
export function ConfirmBanner({ confirmation, decide, t }: {
  readonly confirmation: CanvasConfirmation
  readonly decide: (decision: CanvasDecision) => void
  readonly t: T
}): ReactNode {
  const app = confirmation.kind === 'app'
  const banner = useRef<HTMLDivElement>(null)
  // The decision is one key away: the banner takes the keyboard when it appears.
  useEffect(() => { banner.current?.focus() }, [confirmation.id])
  return <div ref={banner} className={css.confirm} role="alertdialog" aria-label={t(app ? 'confirm.appTitle' : 'confirm.riskTitle')} tabIndex={-1}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); decide('allow') }
      if (event.key === 'Escape') { event.preventDefault(); decide('deny') }
    }}>
    <div className={css.confirmText}>
      <strong>{app ? t('confirm.app', { app: confirmation.app ?? '' }) : t(confirmation.tool === 'routine' ? 'confirm.routine' : 'confirm.wants', { what: t(`verb.${confirmation.verb}`, { object: confirmation.object }) })}</strong>
      {!app && <span>{t('confirm.undo')}</span>}
      {!app && <span className={css.confirmHint}>{t(confirmation.rect === undefined ? 'confirm.noBox' : 'confirm.box')}</span>}
      <span className={css.confirmHint}>{t('confirm.keys')}</span>
      <code className={css.confirmAction}>{confirmation.tool} {confirmation.action}</code>
    </div>
    <div className={css.group}>
      <Button size="sm" variant="ghost" onClick={() => { decide('deny') }}>{t('confirm.deny')}</Button>
      {app && <Button size="sm" variant="outline" onClick={() => { decide('always') }}>{t('confirm.always')}</Button>}
      <Button size="sm" variant="primary" onClick={() => { decide('allow') }}>{t('confirm.allow')}</Button>
    </div>
  </div>
}

/**
 * Render the agent's plan; each step can be struck out, restored, or written on.
 * @param props - the plan, the edit action, and localized copy.
 * @returns the card, or nothing before the agent shares a plan.
 */
export function PlanCard({ plan, editPlan, t }: {
  readonly plan: CanvasPlan | null
  readonly editPlan: (index: number, removed: boolean, note: string) => void
  readonly t: T
}): ReactNode {
  const [editing, setEditing] = useState<{ index: number; note: string } | null>(null)
  if (plan === null || plan.steps.length === 0) return null
  return <section className={css.card} aria-label={t('plan.title')}>
    <div className={css.cardHead}><span className={css.cardTitle}>{t('plan.title')}</span></div>
    <ol className={css.list}>
      {plan.steps.map((step, index) => <li key={`${index}:${step.text}`} className={css.item} data-current={plan.current === index + 1}>
        <span className={step.removed ? css.struck : css.itemText}>{step.text}</span>
        {step.note !== undefined && <span className={css.planNote}>{step.note}</span>}
        {editing?.index === index
          ? <input className={css.note} value={editing.note} aria-label={t('plan.note')} placeholder={t('plan.note')} autoFocus
            onChange={(event) => { setEditing({ index, note: event.target.value }) }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { editPlan(index, step.removed, editing.note); setEditing(null) }
              if (event.key === 'Escape') setEditing(null)
            }} />
          : <>
              <Button size="sm" variant="ghost" onClick={() => { editPlan(index, !step.removed, step.note ?? '') }}>{t(step.removed ? 'plan.restore' : 'plan.strike')}</Button>
              <Button size="sm" variant="ghost" onClick={() => { setEditing({ index, note: step.note ?? '' }) }}>{t('plan.write')}</Button>
            </>}
      </li>)}
    </ol>
  </section>
}

/**
 * Render the applications the agent may operate, each with a way to withdraw it.
 * @param props - the applications, the withdraw action, and localized copy.
 * @returns the row, or nothing while none is allowed.
 */
export function AppsRow({ apps, revokeApp, t }: {
  readonly apps: readonly string[]
  readonly revokeApp: (app: string) => void
  readonly t: T
}): ReactNode {
  if (apps.length === 0) return null
  return <div className={css.apps} aria-label={t('apps.title')}>
    <span className={css.cardTitle}>{t('apps.title')}</span>
    {apps.map(app => <span key={app} className={css.app}>
      {app}
      <Button size="sm" variant="ghost" onClick={() => { revokeApp(app) }}>{t('apps.revoke')}</Button>
    </span>)}
  </div>
}

/**
 * Render what the agent pointed out; each note can be dismissed.
 * @param props - the pointers, the dismiss action, and localized copy.
 * @returns the list, or nothing while the agent points nothing out.
 */
export function PointerList({ pointers, dismiss, t }: {
  readonly pointers: readonly CanvasPointer[]
  readonly dismiss: (id: string) => void
  readonly t: T
}): ReactNode {
  if (pointers.length === 0) return null
  return <section className={css.card} aria-label={t('pointers.title')}>
    <div className={css.cardHead}><span className={css.cardTitle}>{t('pointers.title')}</span></div>
    <ol className={css.list}>
      {pointers.map(pointer => <li key={pointer.id} className={css.item}>
        <span className={css.itemText}>{pointer.text}</span>
        <Button size="sm" variant="ghost" onClick={() => { dismiss(pointer.id) }}>{t('pointers.dismiss')}</Button>
      </li>)}
    </ol>
  </section>
}

/**
 * Render what the user just did themselves, with a way to keep it, and the routines kept so far.
 * @param props - the latest demonstration, the saved routines, their actions, and localized copy.
 * @returns the card, or nothing while there is neither a demonstration nor a routine.
 */
export function RoutineCard({ demonstration, routines, save, run, remove, t }: {
  readonly demonstration: readonly string[]
  readonly routines: readonly CanvasRoutine[]
  readonly save: (name: string) => void
  readonly run: (id: string, mode?: 'replay' | 'agent') => void
  readonly remove: (id: string) => void
  readonly t: T
}): ReactNode {
  const [name, setName] = useState('')
  if (demonstration.length === 0 && routines.length === 0) return null
  const keep = (): void => { save(name); setName('') }
  return <section className={css.card} aria-label={t('routine.title')}>
    <div className={css.cardHead}><span className={css.cardTitle}>{t('routine.title')}</span></div>
    {demonstration.length > 0 && <>
      <span>{t('routine.did', { n: String(demonstration.length) })}</span>
      <ol className={css.list}>{demonstration.map((line, i) => <li key={i} className={css.item}><span className={css.itemText}>{line}</span></li>)}</ol>
      <div className={css.askRow}>
        <input className={css.note} value={name} placeholder={t('routine.name')} aria-label={t('routine.name')}
          onChange={(event) => { setName(event.target.value) }}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) keep() }} />
        <Button size="sm" variant="primary" onClick={keep}>{t('routine.save')}</Button>
      </div>
    </>}
    {routines.length > 0 && <ul className={css.list}>
      {routines.map(routine => <li key={routine.id} className={css.item} title={routine.steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}>
        <span className={css.itemText}>{routine.name} <span className={css.status}>· {t('routine.steps', { n: String(routine.steps.length) })} · {t(routine.actions === undefined ? 'routine.byAgent' : 'routine.exact')}</span></span>
        <Button size="sm" variant="outline" title={t(routine.actions === undefined ? 'routine.byAgent.hint' : 'routine.exact.hint')} onClick={() => { run(routine.id) }}>{t('routine.run')}</Button>
        {routine.actions !== undefined && <Button size="sm" variant="ghost" title={t('routine.byAgent.hint')} onClick={() => { run(routine.id, 'agent') }}>{t('routine.askAgent')}</Button>}
        <Button size="sm" variant="ghost" onClick={() => { remove(routine.id) }}>{t('routine.delete')}</Button>
      </li>)}
    </ul>}
    {routines.length > 0 && <span className={css.confirmHint}>{t('routine.hint', { name: routines[0]?.name ?? '' })}</span>}
  </section>
}

/**
 * Render the routine being replayed: how far it is, a way to stop it, and a way to go on after a password.
 * @param props - the replay, its two actions, and localized copy.
 * @returns the banner, or nothing while no routine is replayed.
 */
export function ReplayBanner({ replay, stop, goOn, t }: {
  readonly replay: CanvasReplay | null
  readonly stop: () => void
  readonly goOn: () => void
  readonly t: T
}): ReactNode {
  if (replay === null) return null
  return <div className={css.yield} role="status">
    <span className={css.confirmText}>
      <strong>{t('replay.title', { name: replay.name, done: String(replay.done), total: String(replay.total) })}</strong>
      <span className={css.confirmHint}>{t(replay.waiting === 'password' ? 'replay.password' : 'replay.hint')}</span>
    </span>
    <span className={css.group}>
      <Button size="sm" variant="ghost" onClick={stop}>{t('replay.stop')}</Button>
      {replay.waiting === 'password' && <Button size="sm" variant="primary" onClick={goOn}>{t('replay.continue')}</Button>}
    </span>
  </div>
}
