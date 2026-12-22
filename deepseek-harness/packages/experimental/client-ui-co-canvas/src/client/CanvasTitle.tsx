/** Co-canvas tab title. */
import type { ReactNode } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CanvasState } from '@deepseek-ai/dsh-co-canvas/types'
import css from './CanvasBody.module.css'
import type {} from './locales.ts'

/** The live state the title reads its dot from. */
export interface CanvasTitleInjected {
  readonly hooks: { readonly canvas: HostObservable<CanvasState | null> }
}

/**
 * Render the tab name behind a dot that tells, without the tab being open, whether the agent is
 * working, paused, has failed, or waits for the user.
 * @param props - live state and localized copy.
 * @returns the title.
 */
export function CanvasTitle({ t, useCanvas }: PropsRuntime<'sidebar.right.pane.tab.title'> & PropsLocale<'coCanvas'> & InjectFace<CanvasTitleInjected>): ReactNode {
  const attention = useCanvas(state => state?.attention ?? 'idle')
  return <>
    {attention !== 'idle' && <span className={css.attention} data-attention={attention} role="status" aria-label={t(`attention.${attention}`)} title={t(`attention.${attention}`)} />}
    {t('title')}
  </>
}
