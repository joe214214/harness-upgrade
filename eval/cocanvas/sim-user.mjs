// A scripted user for the co-canvas benchmark, loaded as a dsh plugin through a --patch overlay.
// It knows which candidate on the page the user means and does what a person watching the shared
// browser would do, through the same co-canvas calls the Web tab makes:
//   mode "ask"      when the agent calls ask_user_to_mark, box the target and answer. No note: the
//                   mark alone has to identify the element.
//   mode "correct"  after the agent's first browser action on the task page, pause it, box the
//                   target with a "change of plan" note, send the mark and resume.
// What it did is appended to `log` as JSON lines, so the runner can tell an unanswered question
// from an unasked one.
import { appendFileSync } from 'node:fs'

export const name = 'cocanvas-sim-user'
export const inject = ['coCanvas']

export function apply(ctx, config) {
  const { mode, target, log, pageMarker } = config
  const note = (event, extra = {}) => { appendFileSync(log, `${JSON.stringify({ at: Date.now(), event, ...extra })}\n`) }
  const controller = new AbortController()
  ctx.effect(() => () => { controller.abort() })

  /** Box around the target candidate, in viewport CSS pixels, a little larger than the element as a hand-drawn box is. */
  async function targetRect() {
    const page = ctx.coCanvas.browser.page
    if (page === undefined) return undefined
    const box = await page.locator(`[data-cand="${target}"]`).first().boundingBox()
    if (box === null) return undefined
    return { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 }
  }

  async function run() {
    let corrected = false
    const answered = new Set()
    for await (const state of ctx.coCanvas.follow(controller.signal)) {
      if (mode === 'ask' && state.question !== null && !answered.has(state.question.id)) {
        answered.add(state.question.id)
        const rect = await targetRect()
        note('question', { text: state.question.text, marked: rect !== undefined })
        if (rect !== undefined) await ctx.coCanvas.mark({ shape: 'box', rect })
        ctx.coCanvas.answer(state.question.id)
      }
      if (mode === 'correct' && !corrected && state.url.includes(pageMarker) && state.timeline.length > 0) {
        corrected = true
        ctx.coCanvas.setControl('paused')
        const rect = await targetRect()
        if (rect !== undefined) {
          await ctx.coCanvas.mark({ shape: 'box', rect })
          await ctx.coCanvas.send('Change of plan: this one instead.')
        }
        ctx.coCanvas.setControl('agent')
        note('correction', { afterStep: state.timeline.length, marked: rect !== undefined })
      }
    }
  }

  if (mode === 'ask' || mode === 'correct') {
    run().catch((error) => { if (!controller.signal.aborted) note('error', { message: String(error) }) })
  }
}
