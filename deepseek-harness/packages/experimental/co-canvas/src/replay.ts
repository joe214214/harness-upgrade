/**
 * Replaying a routine on the shared browser exactly as the user did it: each recorded action names
 * its element by a selector, its text, and its place among elements with the same tag and text, and
 * is carried out by the Host without a model. An element that cannot be found again with certainty
 * stops the replay, so what remains can be handed to the agent.
 * @module @deepseek-ai/dsh-co-canvas/replay
 */

import type { Locator, Page } from 'playwright-core'
import type { ElementPlace, RoutineAction } from './types.ts'

/** How long an element may take to appear before a step counts as not found. */
export const REPLAY_FIND_MS = 6000

/** Pause after an action, for the page to react before the next element is looked for. */
const REPLAY_SETTLE_MS = 300

/**
 * Text of elements as the recording read it: collapsed, trimmed, at most 80 characters. Runs in the page.
 * @param elements - the elements to read.
 * @returns one text per element.
 */
function shortTexts(elements: readonly Element[]): string[] {
  return elements.map((el) => {
    const input = el as HTMLInputElement
    return ((el as HTMLElement).innerText || (input.type === 'password' ? '' : input.value) || '').replace(/\s+/gu, ' ').trim().slice(0, 80)
  })
}

/**
 * Find the element a recorded action was done to, on the page as it is now.
 * @param page - the shared browser's page.
 * @param place - how the recording named the element.
 * @returns the element, or undefined when it cannot be told apart with certainty.
 */
export async function findPlace(page: Page, place: ElementPlace): Promise<Locator | undefined> {
  // The recorded path, when it still leads to one element that says the same thing.
  if (place.selector !== '') {
    try {
      const byPath = page.locator(place.selector)
      if (await byPath.count() === 1) {
        const [text] = await byPath.evaluateAll(shortTexts)
        if (place.text === '' || text === place.text) return byPath
      }
    } catch (error: unknown) {
      // Not a selector this page can resolve: the element is looked for by what it says.
      void error
    }
  }
  if (!/^[a-z][a-z0-9-]*$/u.test(place.tag) || place.text === '') return undefined
  // The page moved things: the same tag with the same text, at the same place among its peers,
  // as long as there are as many peers as there were.
  const all = page.locator(place.tag)
  const texts = await all.evaluateAll(shortTexts)
  const peers = texts.flatMap((text, index) => (text === place.text ? [index] : []))
  if (peers.length !== place.count || place.nth < 1 || place.nth > peers.length) return undefined
  return all.nth(peers[place.nth - 1] as number)
}

/**
 * Wait for a recorded action's element to be on the page.
 * @param page - the shared browser's page.
 * @param place - how the recording named the element.
 * @param withinMs - how long to keep looking.
 * @returns the element, or undefined when it did not appear in time.
 */
export async function awaitPlace(page: Page, place: ElementPlace, withinMs = REPLAY_FIND_MS): Promise<Locator | undefined> {
  const until = Date.now() + withinMs
  for (;;) {
    const found = await findPlace(page, place).catch(() => undefined)
    if (found !== undefined || Date.now() >= until) return found
    await new Promise(resolve => setTimeout(resolve, 250))
  }
}

/**
 * Carry out one recorded action on its element.
 * @param page - the shared browser's page.
 * @param target - the element, found again.
 * @param action - what the user did to it.
 */
export async function replayAction(page: Page, target: Locator, action: RoutineAction): Promise<void> {
  if (action.action === 'click') await target.click({ timeout: REPLAY_FIND_MS })
  else if (action.action === 'key') await target.press(action.value === '' ? 'Enter' : action.value, { timeout: REPLAY_FIND_MS })
  else if (action.place.tag === 'select') await target.selectOption(action.value, { timeout: REPLAY_FIND_MS })
  else await target.fill(action.value, { timeout: REPLAY_FIND_MS })
  // A click may navigate: the next element is looked for once the new document is there.
  await page.waitForLoadState('domcontentloaded').catch(() => undefined)
  await new Promise(resolve => setTimeout(resolve, REPLAY_SETTLE_MS))
}

/**
 * Text that hands the rest of a routine to the agent after its replay stopped.
 * @param name - the routine's name.
 * @param steps - every step of the routine, as text.
 * @param done - how many steps were replayed.
 * @param why - why the replay stopped at the next one.
 * @returns the message body.
 */
export function replayHandover(name: string, steps: readonly string[], done: number, why: string): string {
  return [
    '<user_routine>',
    `The user ran "${name}", a routine they taught you by doing it once. Its first ${done === 1 ? 'step was' : `${done} steps were`} replayed on the page exactly as recorded${done === 0 ? ' (none could be)' : ''}.`,
    `Step ${done + 1} was not replayed: ${why}`,
    'Look at the page as it is now and finish the routine from that step. The remaining steps as the user did them:',
    ...steps.slice(done).map((step, i) => `${done + i + 1}. ${step}`),
    'Find each element by what it is, not by where it was. Where a step filled in a password, stop and let the user fill it in.',
    '</user_routine>',
  ].join('\n')
}
