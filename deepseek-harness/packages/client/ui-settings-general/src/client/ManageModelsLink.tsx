/**
 * Entry of the composer's model menu that opens the Models settings section,
 * where API keys and model providers are entered.
 */
import { IconSettingsOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the 'conversation.input.model.options' slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import css from './ManageModelsLink.module.css'

/** Injected face: open the settings panel on one section. */
export interface ManageModelsInjected {
  /** Open the settings panel on the Models section. */
  openModels: () => void
}

/** Composed props of the model menu entry. */
export type ManageModelsLinkProps = PropsRuntime<'conversation.input.model.options'> & PropsLocale<'settings'> & ManageModelsInjected

/**
 * Render the link that closes the model menu and opens Settings > Models.
 * @param props - composed slot props.
 * @returns the action button.
 */
export function ManageModelsLink({ dismiss, openModels, t }: ManageModelsLinkProps) {
  return (
    <button type="button" role="menuitem" className={css.link} onClick={() => { dismiss(); openModels() }}>
      <IconSettingsOutlineMedium size={14} />
      <span>{t('models.manage')}</span>
    </button>
  )
}
