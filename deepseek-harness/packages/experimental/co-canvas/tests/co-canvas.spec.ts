/**
 * co-canvas against a real Chromium and the real tool executor: marks are
 * grounded to elements and delivered with the next tool result, browser tools
 * wait while the user holds control, ask_user_to_mark returns the user's marks,
 * and user input is refused unless the user holds control.
 */
import { scopeTarget } from '@deepseek-ai/dsh-scope'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { ToolCallId, createUserMessage } from '@deepseek-ai/dsh-llm'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeToolExecutor from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { emitAgentEvent } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { chromium } from 'playwright-core'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import sharp from 'sharp'
import CoCanvas, {
  APP_BLOCKED, APP_UNASKED, DECLINED, OWN_WINDOW, REWOUND, SHELL_INPUT, desktopInputTool, realInputOnly, screenInputsOf, screenInputArgs, SIDE_SYSTEM, SharedBrowser, SharedDesktop, actionApp, appKey, desktopAim, drivesScreen, attentionOf, demonstrationLines, describeTarget, marksMessage,
  InputDigest, Xi2Reader, actionSummary, addressed, findPlace, replayHandover, mergePlan, newPlan, parseKeymap, parseSnapshot, routineMessage, routineNamed, voiceIntent,
} from '../src/index.ts'
import type { ScreenInput } from '../src/index.ts'
import type { CanvasFrame, CanvasMark, CanvasState, MarkInput } from '../src/types.ts'
import type { Page } from 'playwright-core'

/** Playwright's own Chromium, or any build under PLAYWRIGHT_BROWSERS_PATH. */
function findChromium(): string | undefined {
  const own = chromium.executablePath()
  if (existsSync(own)) return own
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (root === undefined || !existsSync(root)) return undefined
  for (const dir of readdirSync(root).filter(d => d.startsWith('chromium-')).sort().reverse()) {
    for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) if (existsSync(join(root, dir, sub))) return join(root, dir, sub)
  }
  return undefined
}
const executablePath = findChromium()

const mark = (over: Partial<CanvasMark> = {}): CanvasMark => ({
  id: 'm1', surface: 'browser', shape: 'box', rect: { x: 10, y: 20, width: 100, height: 30 }, url: 'https://shop.test/', title: 'Shop', at: 0, ...over,
})

describe('model-facing text', () => {
  it('describes a desktop mark by the window under it, in window and screen coordinates', () => {
    const window = { app: 'Notepad', title: 'notes.txt - Notepad', pid: 42, windowId: '7', bounds: { x: 100, y: 50, width: 800, height: 600 } }
    const text = marksMessage([mark({ surface: 'desktop', url: '', title: window.title, window, note: 'this line' })], undefined, 10)
    expect(text).toContain('The user marked the desktop (coordinates in screen points)')
    expect(text).toContain('1. box at (10, 20), 100×30 on the desktop (screen points): window "notes.txt - Notepad" of Notepad (pid 42, window_id 7), at (-40, -15) inside it — note: "this line"')
  })


  it('describes the element, its position among look-alikes, and the note', () => {
    const target = { tag: 'button', role: 'button', text: 'Submit', selector: 'div:nth-of-type(3) > button', nth: 2, sameCount: 2 }
    expect(describeTarget(target)).toBe('button "Submit" (2nd of 2 button elements with this text), selector `div:nth-of-type(3) > button`')
    const text = marksMessage([mark({ target, note: 'this one' })], undefined, 10)
    expect(text).toContain('1. box at (10, 20), 100×30 on "Shop" (https://shop.test/): button "Submit" (2nd of 2')
    expect(text).toContain('note: "this one"')
  })

  it('reports handbacks and omits marks beyond the limit', () => {
    const marks = [mark({ id: 'a' }), mark({ id: 'b' }), mark({ id: 'c', shape: 'point' })]
    const text = marksMessage(marks, 'human', 2)
    expect(text).toContain('operated the browser or desktop themselves')
    expect(text).toContain('(1 older marks omitted)')
    expect(text).toContain('2. point at (10, 20)')
  })
})

describe('oversight', () => {
  it('names the application of a desktop action from the call or from the window it is aimed at', () => {
    expect(actionApp('launch_app', { app: '/Applications/Numbers.app/' }, undefined)).toBe('Numbers')
    expect(actionApp('launch_app', { path: 'C:\\Program Files\\Paint\\mspaint.exe' }, undefined)).toBe('mspaint')
    expect(actionApp('click', { pid: 42 }, 'Notepad')).toBe('Notepad')
    expect(actionApp('click', {}, undefined)).toBeUndefined()
  })

  it('keeps what the user struck out when the agent shares its plan again, and shows the most urgent state', () => {
    const first = newPlan(['a', ' ', 'b'], 1)
    expect(first.steps.map(s => s.text)).toEqual(['a', 'b'])
    const edited = { ...first, steps: [first.steps[0]!, { text: 'b', removed: true, note: 'skip' }] }
    expect(mergePlan(edited, newPlan(['a', 'b', 'c'])).steps).toEqual([{ text: 'a', removed: false }, { text: 'b', removed: true, note: 'skip' }, { text: 'c', removed: false }])
    expect(attentionOf({ failed: true, waiting: true, held: true, busy: true })).toBe('needs-you')
    expect(attentionOf({ failed: true, waiting: false, held: true, busy: true })).toBe('failed')
    expect(attentionOf({ failed: false, waiting: false, held: true, busy: true })).toBe('paused')
    expect(attentionOf({ failed: false, waiting: false, held: false, busy: true })).toBe('working')
    expect(attentionOf({ failed: false, waiting: false, held: false, busy: false })).toBe('idle')
  })
})

describe('voice', () => {
  it('sorts an utterance into a control word, an answer to a held action, a question, or an instruction', () => {
    expect(voiceIntent('Pause.', false)).toBe('pause')
    expect(voiceIntent('等一下', false)).toBe('pause')
    expect(voiceIntent('Go on, please', false)).toBe('resume')
    expect(voiceIntent('我来', false)).toBe('take')
    expect(voiceIntent('your turn', false)).toBe('handBack')
    // "yes" and "no" answer a held action and are ordinary words otherwise.
    expect(voiceIntent('Yes.', true)).toBe('allow')
    expect(voiceIntent('不要', true)).toBe('decline')
    expect(voiceIntent('yes', false)).toBe('tell')
    expect(voiceIntent('Which of these is the cheapest?', false)).toBe('ask')
    expect(voiceIntent('这个是什么', false)).toBe('ask')
    expect(voiceIntent('Use the second address instead', false)).toBe('tell')
    expect(voiceIntent('pause the video on that page', false)).toBe('tell')
  })

  it('knows when an utterance addresses the agent, and when it asks how far the work is', () => {
    expect(addressed('Agent, press this one.')).toEqual({ addressed: true, rest: 'press this one.' })
    expect(addressed('hey assistant pause')).toEqual({ addressed: true, rest: 'pause' })
    expect(addressed('助手，暂停')).toEqual({ addressed: true, rest: '暂停' })
    expect(addressed('嘿 小助手 现在做到哪了')).toEqual({ addressed: true, rest: '现在做到哪了' })
    expect(addressed('the agent said so')).toEqual({ addressed: false, rest: 'the agent said so' })
    // Recognition may write 助手 as its homophone 住手: with more words it is the address, alone it means stop.
    expect(addressed('住手！现在做到哪了？')).toEqual({ addressed: true, rest: '现在做到哪了？' })
    expect(addressed('住手！')).toEqual({ addressed: false, rest: '住手！' })
    expect(voiceIntent('住手！', false)).toBe('pause')
    expect(addressed('Agent.')).toEqual({ addressed: true, rest: '' })
    expect(voiceIntent('What are you doing?', false)).toBe('status')
    expect(voiceIntent('进度怎么样', false)).toBe('status')
    expect(voiceIntent('做完了吗？', false)).toBe('status')
    expect(voiceIntent('what are you doing with that file', false)).toBe('ask')
  })

  it('lists what the user did themselves and withholds a password', () => {
    expect(demonstrationLines([], 10)).toEqual([])
    const lines = demonstrationLines([
      { action: 'click', what: 'link "Reports"', value: '', secret: false },
      { action: 'fill', what: 'text box "Search"', value: 'Q3', secret: false },
      { action: 'fill', what: 'text box "Password"', value: '', secret: true },
      { action: 'key', what: 'text box "Search"', value: 'Enter', secret: false },
    ], 3)
    expect(lines[0]).toContain('the user did this themselves')
    expect(lines.slice(1)).toEqual([
      '(1 earlier actions omitted)', '1. filled in text box "Search" with "Q3"',
      '2. filled in text box "Password" (a password; its value is withheld)', '3. pressed Enter in text box "Search"',
    ])
  })
})

describe('snapshot references', () => {
  it('reads role, name and position among same-named elements out of a snapshot', () => {
    expect(parseSnapshot('Clicked the button.')).toBeUndefined()
    const elements = parseSnapshot([
      '- generic [ref=e1]:', '  - button "Save" [ref=e2]', '  - button "Submit" [ref=e4] [cursor=pointer]',
      `  - 'link "Terms: \\"all\\"" [ref=e5]':`, '  - button "Submit" [ref=e6]', '  - textbox [ref=e7]',
    ].join('\n'))!
    expect(elements.get('e2')).toEqual({ role: 'button', name: 'Save', index: 0, count: 1 })
    expect(elements.get('e4')).toEqual({ role: 'button', name: 'Submit', index: 0, count: 2 })
    expect(elements.get('e6')).toEqual({ role: 'button', name: 'Submit', index: 1, count: 2 })
    expect(elements.get('e5')).toMatchObject({ role: 'link', name: 'Terms: "all"' })
    expect(elements.get('e7')).toEqual({ role: 'textbox', name: '', index: 0, count: 1 })
  })

  it('says what a tool call does in words a person can read or hear', () => {
    expect(actionSummary('browser_click', { element: 'Submit order button under Plan A', target: 'e5' })).toEqual({ verb: 'click', object: 'Submit order button under Plan A' })
    expect(actionSummary('browser_click', { element: 'Submit order button under Plan A', target: 'e5' }, 'Submit order')).toEqual({ verb: 'click', object: 'Submit order button under Plan A' })
    expect(actionSummary('browser_click', { element: 'Plan A card', target: 'e5' }, 'Submit order')).toEqual({ verb: 'click', object: 'Submit order (Plan A card)' })
    expect(actionSummary('browser_click', { target: 'e5' }, 'Delete account')).toEqual({ verb: 'click', object: 'Delete account' })
    expect(actionSummary('browser_type', { element: 'Card number', text: '4242', target: 'e9' })).toEqual({ verb: 'type', object: 'Card number' })
    expect(actionSummary('browser_press_key', { key: 'Enter' })).toEqual({ verb: 'press', object: 'Enter' })
    expect(actionSummary('desktop_type', { action: 'type', text: 'the cat sat\na cat ran' })).toEqual({ verb: 'write', object: 'the cat sat a cat ran' })
    expect(actionSummary('browser_select_option', { element: 'Country', values: ['Canada'] })).toEqual({ verb: 'choose', object: 'Canada' })
    expect(actionSummary('launch_app', { app: 'Mail' })).toEqual({ verb: 'launch', object: 'Mail' })
    expect(actionSummary('click', { pid: 12, x: 4, y: 5 })).toEqual({ verb: 'other', object: 'click' })
  })

  it('finds the routine an utterance names and words the request to run it', () => {
    const routines = [{ id: '1', name: 'Export report', steps: ['clicked link "Reports"', 'filled in text box "Password" (a password; its value is withheld)'], url: 'https://x.test/', at: 1 }]
    expect(routineNamed('Run export report.', routines)?.id).toBe('1')
    expect(routineNamed('执行 export', routines)?.id).toBe('1')
    expect(routineNamed('export report', routines)).toBeUndefined()
    expect(routineNamed('run the tests', routines)).toBeUndefined()
    const text = routineMessage(routines[0]!)
    expect(text).toContain('run "Export report"')
    expect(text).toContain('starting at https://x.test/')
    expect(text).toContain('1. clicked link "Reports"')
    expect(text).toContain('let the user fill it in')
  })
})

describe('the user\'s own desktop input', () => {
  const keymap = parseKeymap(['keycode  37 = Control_L NoSymbol Control_L', 'keycode  38 = a A a A', 'keycode  39 = s S s S', 'keycode  50 = Shift_L NoSymbol Shift_L',
    'keycode  36 = Return NoSymbol Return', 'keycode  22 = BackSpace BackSpace', 'keycode  64 = Alt_L Meta_L', 'keycode  67 = F1 F1'].join('\n'))

  it('reads raw presses out of the X input listing, whatever the pieces it arrives in', () => {
    const reader = new Xi2Reader()
    const listing = ['EVENT type 15 (RawButtonPress)', '    device: 2 (4)', '    detail: 1', '    flags: ', '', 'EVENT type 16 (RawButtonRelease)', '    detail: 1', '',
      'EVENT type 13 (RawKeyPress)', '    device: 3 (5)', '    detail: 38', '', 'EVENT type 2 (KeyPress)', '    detail: 38', '    root: 700.00/400.00', '',
      'EVENT type 14 (RawKeyRelease)', '    detail: 38', ''].join('\n')
    const events = [...reader.feed(listing.slice(0, 41)), ...reader.feed(listing.slice(41, 160)), ...reader.feed(listing.slice(160))]
    expect(events).toEqual([{ kind: 'button', button: 1 }, { kind: 'key', code: 38, down: true }, { kind: 'key', code: 38, down: false }])
  })

  it('counts typed characters without keeping them, and names clicks, shortcuts and keys that are not text', () => {
    const digest = new InputDigest(keymap)
    const key = (code: number, down = true) => digest.feed({ kind: 'key', code, down })
    const press = (code: number) => [...key(code), ...key(code, false)]
    // "aS", one correction, then Enter: two characters were typed, and which ones is not known here.
    expect([...press(38), ...key(50), ...press(39), ...key(50, false), ...press(38), ...press(22)]).toEqual([])
    expect(press(36)).toEqual([{ kind: 'typed', count: 2 }, { kind: 'key', key: 'Return' }])
    // Ctrl+S is a command, so it is named; Shift alone changes nothing.
    expect([...key(37), ...key(50), ...press(39), ...key(50, false), ...key(37, false)]).toEqual([{ kind: 'key', key: 'ctrl+s' }])
    expect([...key(64), ...key(37), ...press(67), ...key(37, false), ...key(64, false)]).toEqual([{ kind: 'key', key: 'alt+ctrl+F1' }])
    press(38)
    expect(digest.feed({ kind: 'button', button: 3 })).toEqual([{ kind: 'typed', count: 1 }, { kind: 'click', button: 3 }])
    // A turn of the wheel is one scroll, however many notches.
    expect([4, 4, 5, 4].flatMap(button => digest.feed({ kind: 'button', button }))).toEqual([{ kind: 'scroll' }])
    expect(digest.flush()).toEqual([])
    // An unknown key is counted as a character.
    digest.feed({ kind: 'key', code: 999, down: true })
    expect(digest.flush()).toEqual([{ kind: 'typed', count: 1 }])
  })
})

/**
 * Centre of an element inside the toolbar's closed shadow root, found through CDP, which pierces shadow roots.
 * Tests then click it with the real mouse, as a user would.
 */
async function toolbarPoint(page: Page, className: string): Promise<{ x: number; y: number }> {
  const cdp = await page.context().newCDPSession(page)
  try {
    interface DomNode { nodeId: number; attributes?: string[]; children?: DomNode[]; shadowRoots?: DomNode[] }
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true }) as { root: DomNode }
    const find = (node: DomNode): DomNode | undefined => {
      const attrs = node.attributes ?? []
      const cls = attrs[attrs.indexOf('class') + 1] ?? ''
      if (attrs.includes('class') && cls.split(' ').includes(className)) return node
      for (const child of [...node.shadowRoots ?? [], ...node.children ?? []]) {
        const hit = find(child)
        if (hit !== undefined) return hit
      }
      return undefined
    }
    const node = find(root)
    if (node === undefined) throw new Error(`toolbar element .${className} not found`)
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId })
    const [x1 = 0, y1 = 0, , , x3 = 0, y3 = 0] = model.content
    return { x: (x1 + x3) / 2, y: (y1 + y3) / 2 }
  } finally {
    await cdp.detach()
  }
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  if (address === null || typeof address === 'string') throw new Error('no port')
  return address.port
}

describe.skipIf(executablePath === undefined)('shared browser', () => {

  async function setup(llm?: object) {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-co-canvas-'))
    const ctx = new Context()
    // One hook, in order: the browser must be gone before its profile directory is removed.
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolExecutor)
    await ctx.plugin(TypertRegistry)
    const clicks: number[] = []
    const plain = (name: string, run: () => void) => defineTool({
      name, description: `test ${name}`, parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: name }] },
      execute: () => { run(); return Promise.resolve({}) },
    })
    ctx.tools.register(plain('browser_click', () => { clicks.push(Date.now()) }))
    ctx.tools.register(plain('mcp__playwright-mcp__browser_navigate', () => { clicks.push(Date.now()) }))
    ctx.tools.register(plain('cua_driver_native__click', () => { clicks.push(Date.now()) }))
    ctx.tools.register(plain('read', () => {}))
    if (llm !== undefined) ctx.provide('llm', llm)
    await ctx.plugin(CoCanvas, {
      executablePath, userDataDir: dir, dataDir: join(dir, 'data'), debugPort: await freePort(), viewportWidth: 600, viewportHeight: 400, historySettleMs: 0,
    })
    const canvas = ctx.get('coCanvas')!
    await canvas.browser.page!.setContent(`<div><button>Save</button></div>
      <div style="margin-top:40px"><button id=a>Submit</button></div><div style="margin-top:40px"><button>Submit</button></div>`)
    let n = 0
    const call = (name: string, args: Record<string, unknown> = {}, agent?: Agent) => executeToolFixture(ctx, {
      signal: new AbortController().signal, callId: ToolCallId(`c${++n}`), name, arguments: args, ...agent === undefined ? {} : { agent },
    })
    return { ctx, canvas, clicks, call }
  }
  /** An agent that records the messages steered to it, registered in a scope of its own. */
  function steeredAgent(ctx: Context, name = 'sess-co-canvas', origin?: 'subagent'): { agent: Agent; steered: UserMessage[]; sent: UserMessage[] } {
    const steered: UserMessage[] = []
    const sent: UserMessage[] = []
    const id = SessionId(name)
    const agent = {
      id, ctx: ctx.plugin(() => {}).ctx, status: 'idle',
      session: {
        header: origin === undefined ? {} : { origin },
        deriveMessages: () => [{ role: 'assistant', content: [{ type: 'text', text: 'Plan B is ordered.' }] }],
      },
      steer: (message: UserMessage) => { steered.push(message) },
      send: (message: UserMessage, _when: string, wake: boolean) => { if (!wake) sent.push(message) },
    } as unknown as Agent
    return { agent, steered, sent }
  }
  /** A model service whose one model answers with a fixed text, streamed in two pieces. */
  function scriptedLlm(reply: (system: string, prompt: string) => string, calls: string[] = []) {
    const info = { provider: 'fast', id: 'deepseek-flash', name: 'Flash', inputModalities: ['text' as const] }
    return {
      calls,
      listProviders: () => [{ id: 'fast', name: 'Fast' }],
      listModels: () => Promise.resolve([info]),
      resolveModelInfo: () => Promise.resolve(info),
      prepareCall: () => Promise.resolve({
        config: { provider: 'fast', model: 'deepseek-flash' },
        async* stream(options: { system?: string; messages: readonly UserMessage[] }) {
          const prompt = options.messages.flatMap(m => m.content).map(b => (b.type === 'text' ? b.text : '')).join('')
          calls.push(prompt)
          const text = reply(options.system ?? '', prompt)
          yield { type: 'text-delta', index: 0, text: text.slice(0, 4) }
          await new Promise(resolve => setTimeout(resolve, 20))
          yield { type: 'text-delta', index: 0, text: text.slice(4) }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }),
    }
  }
  const settled = async (canvas: CoCanvas, done: (state: CanvasState) => boolean): Promise<CanvasState> => {
    const lifetime = new AbortController()
    try {
      for await (const state of canvas.follow(lifetime.signal)) if (done(state)) return state
    } finally {
      lifetime.abort()
    }
    throw new Error('follow ended')
  }
  const reason = (result: ToolExecutionResult): string => result.content.map(b => (b.type === 'text' ? b.text : '')).join('')
  const text = (result: ToolExecutionResult): string =>
    (result.additionalContexts ?? []).flatMap(m => m.content).map(b => (b.type === 'text' ? b.text : '')).join('\n')

  it('grounds a box to the second look-alike button and delivers it once with the next tool result', async () => {
    const { canvas, call } = await setup()
    const box = (await canvas.browser.page!.locator('button').nth(2).boundingBox())!
    const recorded = await canvas.mark({ shape: 'box', rect: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 }, note: 'press this one' })
    expect(recorded.target).toMatchObject({ tag: 'button', text: 'Submit', nth: 2, sameCount: 2 })
    // A drawn mark is a draft: the agent receives nothing until the user sends it.
    expect(text(await call('read'))).toBe('')
    await canvas.send()
    const first = await call('read')
    expect(text(first)).toContain('button "Submit" (2nd of 2 button elements with this text)')
    expect(text(first)).toContain('note: "press this one"')
    expect(text(await call('read'))).toBe('')
  }, 60_000)

  it('holds browser tools while paused, then runs them and reports the pause with the result', async () => {
    const { canvas, clicks, call } = await setup()
    canvas.setControl('paused')
    const bare = call('browser_click')
    const prefixed = call('mcp__playwright-mcp__browser_navigate')
    await new Promise(resolve => setTimeout(resolve, 300))
    expect((await call('read')).isError).toBe(false)
    expect(clicks).toHaveLength(0)
    canvas.setControl('agent')
    const [first, second] = await Promise.all([bare, prefixed])
    expect([first.isError, second.isError]).toEqual([false, false])
    expect(clicks).toHaveLength(2)
    expect([text(first), text(second)].join('\n')).toContain('paused you and resumed')
  }, 60_000)

  it('refuses a browser action chosen before the user operated the page', async () => {
    const { canvas, clicks, call } = await setup()
    canvas.setControl('human')
    const pending = call('browser_click')
    canvas.setControl('agent')
    const refused = await pending
    expect(refused.isError).toBe(true)
    expect(refused.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('operated the browser or desktop themselves')
    expect(clicks).toHaveLength(0)
  }, 60_000)

  it('fails fast with the reason when the debugging port is already taken', async () => {
    const server = createServer()
    const port = await freePort()
    await new Promise<void>((resolve) => { server.listen(port, '127.0.0.1', resolve) })
    onTestFinished(() => new Promise<void>((resolve) => { server.close(() => { resolve() }) }))
    const dir = await mkdtemp(join(tmpdir(), 'dsh-co-canvas-'))
    onTestFinished(() => rm(dir, { recursive: true, force: true }))
    const started = Date.now()
    const browser = new SharedBrowser({
      userDataDir: dir, debugPort: port, headless: true, ...executablePath === undefined ? {} : { executablePath }, viewport: { width: 600, height: 400 }, startUrl: 'about:blank', frameQuality: 60, pageToolbar: false,
    })
    await expect(browser.start()).rejects.toThrow(`port ${port} is already in use`)
    expect(Date.now() - started).toBeLessThan(5000)
  }, 30_000)

  it('refuses browser tools with the launch error when the browser cannot start', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-co-canvas-'))
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolExecutor)
    await ctx.plugin(TypertRegistry)
    ctx.tools.register(defineTool({
      name: 'browser_click', description: 'test browser_click', parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: 'clicked' }] },
      execute: () => Promise.resolve({}),
    }))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => { error.mockRestore() })
    await ctx.plugin(CoCanvas, { executablePath: join(dir, 'missing-browser'), userDataDir: dir, debugPort: await freePort() })
    expect(error).toHaveBeenCalledWith('[co-canvas]', expect.stringContaining('could not start the browser'))
    const refused = await executeToolFixture(ctx, { signal: new AbortController().signal, callId: ToolCallId('c1'), name: 'browser_click', arguments: {} })
    expect(refused.isError).toBe(true)
    const reason = refused.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    expect(reason).toContain('failed to start')
    expect(reason).toContain('missing-browser')
  }, 60_000)

  it('refuses a browser action chosen before a new mark and runs the next one', async () => {
    const { canvas, clicks, call } = await setup()
    await canvas.mark({ shape: 'point', rect: { x: 5, y: 5, width: 0, height: 0 }, note: 'stop' })
    // An unsent draft does not stop the agent.
    expect((await call('browser_click')).isError).toBe(false)
    await canvas.send()
    const refused = await call('browser_click')
    expect(refused.isError).toBe(true)
    expect(refused.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('note: "stop"')
    expect((await call('browser_click')).isError).toBe(false)
    expect(clicks).toHaveLength(2)
  }, 60_000)

  it('refuses user input unless the user holds control, then replays it', async () => {
    const { canvas } = await setup()
    await expect(canvas.input({ type: 'text', text: 'x' })).rejects.toThrow('Take control')
    const page = canvas.browser.page!
    await page.evaluate(() => { document.querySelector('#a')!.addEventListener('click', () => { document.title = 'pressed' }) })
    const box = (await page.locator('#a').boundingBox())!
    canvas.setControl('human')
    await canvas.input({ type: 'click', x: box.x + 5, y: box.y + 5 })
    await expect.poll(() => page.title()).toBe('pressed')
  }, 60_000)

  it('answers ask_user_to_mark with the marks drawn while the question is open', async () => {
    const { canvas, call } = await setup()
    const states = canvas.follow(new AbortController().signal)[Symbol.asyncIterator]()
    const answer = call('ask_user_to_mark', { question: 'Which Submit?' })
    let state: CanvasState
    do state = (await states.next()).value as CanvasState
    while (state.question === null)
    expect(state.question.text).toBe('Which Submit?')
    const box = (await canvas.browser.page!.locator('#a').boundingBox())!
    await canvas.mark({ shape: 'point', rect: { x: box.x + 5, y: box.y + 5, width: 0, height: 0 } })
    canvas.answer(state.question.id)
    const result = await answer
    expect(result.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('1st of 2 button elements')
  }, 60_000)

  it('records a mark drawn on the page itself through the toolbar', async () => {
    const { canvas, call } = await setup()
    const page = canvas.browser.page!
    await expect.poll(() => toolbarPoint(page, 'mark').then(() => true, () => false)).toBe(true)
    const note = await toolbarPoint(page, 'note')
    await page.mouse.click(note.x, note.y)
    await page.keyboard.type('this one')
    const button = await toolbarPoint(page, 'mark')
    await page.mouse.click(button.x, button.y)
    const box = (await page.locator('button').nth(2).boundingBox())!
    await page.mouse.move(box.x - 6, box.y - 6)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width + 6, box.y + box.height + 6, { steps: 5 })
    await page.mouse.up()
    const counts = async (): Promise<string> => {
      const next = await canvas.follow(new AbortController().signal)[Symbol.asyncIterator]().next()
      const state = next.value as CanvasState | undefined
      return `${state?.drafts.length}/${state?.pending.length}`
    }
    await expect.poll(counts).toBe('1/0')
    // The typed text stays for Send, which attaches it to the marks.
    const sendButton = await toolbarPoint(page, 'send')
    await page.mouse.click(sendButton.x, sendButton.y)
    await expect.poll(counts).toBe('0/1')
    const delivered = text(await call('read'))
    expect(delivered).toContain('button "Submit" (2nd of 2 button elements with this text)')
    expect(delivered).toContain('note: "this one"')
    // The preview drawn for the crop is gone and the toolbar is visible again.
    expect(await page.evaluate(() => document.getElementById('__dsh_co_canvas_preview'))).toBeNull()
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('dsh-co-canvas')?.style.visibility)).toBe('visible')
  }, 60_000)

  it('keeps the toolbar away from page scripts and accessibility snapshots', async () => {
    const { canvas } = await setup()
    const page = canvas.browser.page!
    await expect.poll(() => toolbarPoint(page, 'mark').then(() => true, () => false)).toBe(true)
    expect(await page.evaluate(() => typeof (window as unknown as Record<string, unknown>).__dshCoCanvas)).toBe('undefined')
    // A script-dispatched click is not trusted, so it cannot start a mark.
    await page.evaluate(() => { document.querySelector('dsh-co-canvas')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    const snapshot = await page.locator('body').ariaSnapshot()
    expect(snapshot).toContain('Submit')
    expect(snapshot).not.toMatch(/Pause agent|Mark|Send marks/u)
  }, 60_000)

  it('injects the toolbar into pages the agent navigates or opens through its own CDP connection', async () => {
    const { canvas } = await setup()
    const agent = await chromium.connectOverCDP(canvas.browser.endpoint)
    onTestFinished(async () => { await agent.close() })
    const hasToolbar = (page: Page) => page.evaluate(() => document.querySelector('dsh-co-canvas') !== null)
    const navigated = agent.contexts()[0]!.pages()[0]!
    await navigated.goto('data:text/html,<button>Next</button>')
    await expect.poll(() => hasToolbar(navigated)).toBe(true)
    const opened = await agent.contexts()[0]!.newPage()
    await opened.goto('data:text/html,<button>Other</button>')
    await expect.poll(() => hasToolbar(opened)).toBe(true)
  }, 60_000)

  it('streams frames and closes the browser on disposal', async () => {
    const { ctx, canvas } = await setup()
    const lifetime = new AbortController()
    const next = await canvas.frames(lifetime.signal)[Symbol.asyncIterator]().next()
    const frame = next.value as CanvasFrame | undefined
    lifetime.abort()
    expect(frame).toMatchObject({ width: 600, height: 400 })
    expect(Buffer.from(frame!.data, 'base64').subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    const endpoint = canvas.browser.endpoint
    await ctx.fiber.dispose()
    await expect(fetch(`${endpoint}/json/version`)).rejects.toThrow()
  }, 60_000)

  it('holds the last frame while the agent is paused and streams again when it resumes', async () => {
    const { canvas } = await setup()
    const lifetime = new AbortController()
    onTestFinished(() => { lifetime.abort() })
    const stream = canvas.frames(lifetime.signal)[Symbol.asyncIterator]()
    expect((await stream.next()).value).toMatchObject({ width: 600, height: 400 })
    canvas.setControl('paused')
    const next = stream.next()
    let arrived = false
    void next.then(() => { arrived = true })
    await canvas.browser.page!.setContent('<body style="background:#c00"><h1>changed while paused</h1></body>')
    await new Promise(resolve => setTimeout(resolve, 1000))
    expect(arrived).toBe(false)
    canvas.setControl('agent')
    expect((await next).value).toMatchObject({ width: 600, height: 400 })
  }, 60_000)

  it('starts a turn when marks are sent to an idle agent, instead of waiting for its next step', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent, steered } = steeredAgent(ctx)
    await call('read', {}, agent)
    emitAgentEvent(ctx, agent, 'agent/turn-stopping', { turn: 1, signal: new AbortController().signal })
    await canvas.mark({ shape: 'point', rect: { x: 5, y: 5, width: 0, height: 0 } })
    await canvas.send('close this window')
    expect(steered).toHaveLength(1)
    expect(steered[0]!.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('note: "close this window"')
    expect(text(await call('read', {}, agent))).toBe('')
  }, 60_000)

  it('refuses a desktop action chosen before a new mark, like a browser action', async () => {
    const { canvas, clicks, call } = await setup()
    await canvas.mark({ shape: 'point', rect: { x: 5, y: 5, width: 0, height: 0 }, note: 'not that window' })
    await canvas.send()
    const refused = await call('cua_driver_native__click')
    expect(refused.isError).toBe(true)
    expect(reason(refused)).toContain('not that window')
    expect(clicks).toHaveLength(0)
  }, 60_000)

  it('answers a side question from a light model without stopping the agent, then leaves it for the agent', async () => {
    const llm = scriptedLlm(system => (system === SIDE_SYSTEM ? 'That is the Plan B submit button.' : '{"goal":"Submit plan B","progress":"on the form"}'))
    const { ctx, canvas, clicks, call } = await setup(llm)
    const { agent, sent, steered } = steeredAgent(ctx)
    await call('read', {}, agent)
    const box = (await canvas.browser.page!.locator('button').nth(2).boundingBox())!
    await canvas.mark({ shape: 'box', rect: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 } })
    const id = await canvas.ask('What does this button do?')
    const state = await settled(canvas, s => s.answers.some(a => a.id === id && a.status === 'done'))
    expect(state.answers.at(-1)).toMatchObject({ question: 'What does this button do?', answer: 'That is the Plan B submit button.', model: 'fast/deepseek-flash', marks: 1 })
    expect(state.control).toBe('agent')
    expect(state.pending).toHaveLength(0)
    expect(llm.calls.at(-1)).toContain('button "Submit" (2nd of 2 button elements with this text)')
    expect(llm.calls.at(-1)).toContain('Question: What does this button do?')
    // The asked mark is no instruction: the agent's next action runs.
    expect((await call('browser_click', {}, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(1)
    expect(steered).toHaveLength(0)
    expect(sent).toHaveLength(1)
    const shared = sent[0]!.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    expect(shared).toContain('<user_side_question>')
    expect(shared).toContain('do not answer it')
    expect(shared).toContain('Answer (fast/deepseek-flash): That is the Plan B submit button.')
  }, 60_000)

  it('pauses the agent while answering when the user asks for it, and keeps the choice', async () => {
    const llm = scriptedLlm(() => 'ok')
    const { canvas } = await setup(llm)
    await canvas.setPauseOnAsk(true)
    await canvas.ask('Is this right?')
    const state = await settled(canvas, s => s.answers.at(-1)?.status === 'done')
    expect(state).toMatchObject({ control: 'paused', pauseOnAsk: true })
  }, 60_000)

  it('reports a failed side question when no provider offers the model', async () => {
    const { canvas } = await setup()
    await canvas.ask('What is this?')
    const state = await settled(canvas, s => s.answers.at(-1)?.status === 'failed')
    expect(state.answers.at(-1)!.answer).toContain('Settings > Models')
  }, 60_000)

  it('records each browser action with the screen after it, flags actions that cannot be undone, and keeps a task brief', async () => {
    const llm = scriptedLlm(system => (system === SIDE_SYSTEM ? 'ok' : '{"goal":"Order plan B","progress":"plan chosen, about to submit"}'))
    const { ctx, canvas, call } = await setup(llm)
    const { agent } = steeredAgent(ctx)
    emitAgentEvent(ctx, agent, 'agent/inbox/inserted', { message: createUserMessage({ content: [{ type: 'text', text: 'Order plan B for me' }], source: { kind: 'user' } }) })
    await call('mcp__playwright-mcp__browser_navigate', { url: 'https://shop.test/plans' }, agent)
    await call('browser_click', { element: 'Submit order button', ref: 'e12' }, agent)
    await call('read', {}, agent)
    const state = await settled(canvas, s => s.steps.length === 2 && s.brief?.progress !== '')
    expect(state.steps.map(s => [s.index, s.tool, s.irreversible])).toEqual([[1, 'browser_navigate', false], [2, 'browser_click', true]])
    expect(state.steps[1]!.action).toBe('element="Submit order button" ref="e12"')
    expect(state.brief).toMatchObject({ goal: 'Order plan B', progress: 'plan chosen, about to submit', steps: 2 })
    const frame = await canvas.stepFrame(state.steps[0]!.id)
    expect(frame).toMatchObject({ width: 600, height: 400 })
    expect(Buffer.from(frame.data, 'base64').subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    expect(state.busy).toBe(true)
    emitAgentEvent(ctx, agent, 'agent/turn-stopping', { turn: 1, signal: new AbortController().signal })
    expect((await settled(canvas, () => true)).busy).toBe(false)
    // The turn's end refreshes the brief with the agent's reply.
    await expect.poll(() => llm.calls.at(-1)).toContain('Plan B is ordered.')
    canvas.editGoal('Order plan A instead')
    expect((await settled(canvas, () => true)).brief).toMatchObject({ goal: 'Order plan A instead', goalEdited: true })
  }, 60_000)

  it('answers about a past step from its recorded screen', async () => {
    const llm = scriptedLlm(system => (system === SIDE_SYSTEM ? 'That was the plans page.' : '{}'))
    const { ctx, canvas, call } = await setup(llm)
    const { agent } = steeredAgent(ctx)
    await call('browser_click', { element: 'Plans' }, agent)
    await call('read', {}, agent)
    const step = (await settled(canvas, s => s.steps.length === 1)).steps[0]!
    await canvas.ask('What page was this?', step.id, [{ shape: 'box', rect: { x: 10, y: 10, width: 50, height: 20 }, note: 'here' }])
    const state = await settled(canvas, s => s.answers.at(-1)?.status === 'done')
    expect(state.answers.at(-1)).toMatchObject({ step: 1, marks: 1, answer: 'That was the plans page.' })
    expect(llm.calls.at(-1)).toContain('The question is about step 1 of the agent\'s work, after it ran browser_click element="Plans"')
  }, 60_000)

  it('sends the agent back to a past step: its next action is refused and it gets the step, the marks, and what it did since', async () => {
    const { ctx, canvas, clicks, call } = await setup()
    const { agent, steered } = steeredAgent(ctx)
    await call('browser_click', { element: 'Plan A' }, agent)
    await call('browser_click', { element: 'Submit order' }, agent)
    await call('read', {}, agent)
    const steps = (await settled(canvas, s => s.steps.length === 2)).steps
    canvas.setControl('paused')
    await canvas.rewind(steps[0]!.id, [{ shape: 'point', rect: { x: 40, y: 30, width: 0, height: 0 } }], 'I wanted Plan B, not A')
    expect((await settled(canvas, () => true)).control).toBe('agent')
    const refused = await call('browser_click', {}, agent)
    expect(reason(refused)).toContain(REWOUND)
    expect((await call('browser_click', {}, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(3)
    expect(steered).toHaveLength(1)
    const body = steered[0]!.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    expect(body).toContain('<user_rewind step="1">')
    expect(body).toContain('The user says: "I wanted Plan B, not A"')
    expect(body).toContain('2. browser_click element="Submit order" (may not be undoable)')
    expect(steered[0]!.source).toMatchObject({ kind: 'dsh-co-canvas', summary: 'Back to step 1: I wanted Plan B, not A' })
  }, 60_000)

  it('keeps marks, side answers and the step history for the top-level conversation while a subagent works the browser', async () => {
    const llm = scriptedLlm(() => 'ok')
    const { ctx, canvas, clicks, call } = await setup(llm)
    const parent = steeredAgent(ctx, 'sess-parent')
    const child = steeredAgent(ctx, 'sess-child', 'subagent')
    ctx.provide('agents', { list: () => [parent.agent, child.agent] })
    await call('read', {}, parent.agent)
    await canvas.mark({ shape: 'point', rect: { x: 5, y: 5, width: 0, height: 0 }, note: 'use the second form' })
    await canvas.send()
    const childClick = await call('browser_click', {}, child.agent)
    expect(childClick.isError).toBe(false)
    expect(text(childClick)).toBe('')
    expect(text(await call('read', {}, child.agent))).toBe('')
    expect(clicks).toHaveLength(1)
    expect((await settled(canvas, () => true)).steps).toHaveLength(0)
    await canvas.ask('What is this?')
    await settled(canvas, s => s.answers.at(-1)?.status === 'done')
    expect(child.sent).toHaveLength(0)
    // The sent mark is still waiting for the parent's next tool result.
    expect(text(await call('read', {}, parent.agent))).toContain('use the second form')
    expect(parent.sent).toHaveLength(1)
  }, 60_000)

  it('refuses to rewind before any agent has used co-canvas or to a step no longer kept', async () => {
    const { canvas } = await setup()
    await expect(canvas.rewind('gone', [], '')).rejects.toThrow('no longer kept')
  }, 60_000)
  /** Follow the state as an open tab does, until the test ends. */
  function watch(canvas: CoCanvas): () => CanvasState | undefined {
    const controller = new AbortController()
    onTestFinished(() => { controller.abort() })
    let latest: CanvasState | undefined
    void (async () => { for await (const state of canvas.follow(controller.signal)) latest = state })().catch(() => {})
    return () => latest
  }
  const until = async <T>(read: () => T | undefined | null | false): Promise<T> => vi.waitFor(() => {
    const value = read()
    if (value === undefined || value === null || value === false) throw new Error('not yet')
    return value
  }, { timeout: 10_000 })

  it('holds an action that may not be undoable, shows where it lands, and runs it only when the user allows it', async () => {
    const { ctx, canvas, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const state = watch(canvas)
    await until(() => state())
    const running = call('browser_click', { element: 'Submit order button', target: '#a' }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held).toMatchObject({ kind: 'irreversible', surface: 'browser', tool: 'browser_click' })
    const box = (await canvas.browser.page!.locator('#a').boundingBox())!
    expect(held.rect).toMatchObject({ x: box.x, y: box.y, width: box.width, height: box.height })
    expect(state()?.attention).toBe('needs-you')
    expect(clicks).toHaveLength(0)
    canvas.decide(held.id, 'allow')
    expect((await running).isError).toBe(false)
    expect(clicks).toHaveLength(1)
    // An action that reads as reversible is not held, and a snapshot reference shows no box.
    expect((await call('browser_click', { element: 'Next page link', target: 'e7' }, agent)).isError).toBe(false)
    const second = call('browser_click', { element: 'Delete report', target: 'e9' }, agent)
    const noBox = await until(() => state()?.confirmation)
    expect(noBox.rect).toBeUndefined()
    canvas.decide(noBox.id, 'deny')
    const declined = await second
    expect(declined.isError).toBe(true)
    expect(reason(declined)).toBe(`Error: ${DECLINED}`)
    expect(clicks).toHaveLength(2)
  }, 60_000)

  it('refuses a held action with the marks when the user answers by marking another target', async () => {
    const { ctx, canvas, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const state = watch(canvas)
    await until(() => state())
    const running = call('browser_click', { element: 'Submit', target: '#a' }, agent)
    await until(() => state()?.confirmation)
    const other = (await canvas.browser.page!.locator('button').nth(2).boundingBox())!
    await canvas.mark({ shape: 'box', rect: { x: other.x - 4, y: other.y - 4, width: other.width + 8, height: other.height + 8 } })
    await canvas.send('this one')
    const refused = await running
    expect(refused.isError).toBe(true)
    expect(reason(refused)).toContain('button "Submit" (2nd of 2 button elements with this text)')
    expect(clicks).toHaveLength(0)
    await until(() => state()?.confirmation === null)
  }, 60_000)

  it('does not hold anything while nobody has the tab open', async () => {
    const { ctx, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    expect((await call('browser_click', { element: 'Submit order button', target: '#a' }, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(1)
  }, 60_000)

  it('never lets a desktop action reach a terminal or shell, and asks before the first action on any other application', async () => {
    const { ctx, canvas, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    ctx.tools.register(defineTool({
      name: 'cua_driver_native__launch_app', description: 'test launch', parameters: { app: { type: 'string', required: true } },
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: 'launched' }] },
      execute: () => { clicks.push(Date.now()); return Promise.resolve({}) },
    }))
    for (const app of ['bash', '/bin/zsh', 'Terminal.app', 'C:\\Windows\\System32\\cmd.exe', 'PowerShell']) {
      const shell = await call('cua_driver_native__launch_app', { app }, agent)
      expect(shell.isError).toBe(true)
      expect(reason(shell)).toBe(`Error: ${APP_BLOCKED}`)
    }
    // Nobody is watching: an application that was never allowed is refused, and the refusal names it.
    const unasked = await call('cua_driver_native__launch_app', { app: 'Numbers.app' }, agent)
    expect(reason(unasked)).toBe(`Error: ${APP_UNASKED} Application: Numbers.`)
    expect(clicks).toHaveLength(0)
    const state = watch(canvas)
    await until(() => state())
    const running = call('cua_driver_native__launch_app', { app: 'Numbers.app' }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held).toMatchObject({ kind: 'app', surface: 'desktop', app: 'Numbers' })
    canvas.decide(held.id, 'always')
    expect((await running).isError).toBe(false)
    expect(await until(() => state()?.apps.includes('Numbers') && state()?.apps)).toEqual(['Numbers'])
    // Allowed now: the next action on it runs unasked, until the user withdraws it.
    expect((await call('cua_driver_native__launch_app', { app: 'Numbers' }, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(2)
    await canvas.revokeApp('Numbers')
    const again = call('cua_driver_native__launch_app', { app: 'Numbers' }, agent)
    const asked = await until(() => state()?.confirmation)
    canvas.decide(asked.id, 'deny')
    expect(reason(await again)).toBe(`Error: ${DECLINED}`)
  }, 60_000)

  it('refuses shell commands that would operate the screen, lets ones that only read it through, and asks before ending an application', async () => {
    for (const command of [
      "xdotool mousemove 878 190 click 1; sleep 0.3; xdotool type --clearmodifiers --delay 60 'Item'",
      'xdotool key --clearmodifiers alt+f', 'wid=$(xdotool search --name Calc | head -1); xdotool windowactivate "$wid"', 'DISPLAY=:0 ydotool type hello',
      'wmctrl -c "Untitled 1"', `osascript -e 'tell application "System Events" to keystroke "s" using command down'`,
      'powershell -c "[System.Windows.Forms.SendKeys]::SendWait(\'{ENTER}\')"', 'python3 -c "import pyautogui; pyautogui.click(10, 10)"', '/usr/bin/cliclick c:100,200',
    ]) expect(drivesScreen({ command }), command).toBe(true)
    for (const command of [
      "xdotool search --name 'LibreOffice Calc' getwindowname %@ getwindowgeometry %@ getmouselocation", 'xdotool getactivewindow', 'wmctrl -lpGx', 'ps aux | grep soffice',
      'grep -rn "keyboard" src/', 'cat notes/type-checking.md', 'npm run click-test',
    ]) expect(drivesScreen({ command }), command).toBe(false)
    expect(appKey('libreoffice-calc')).toBe(appKey('LibreOffice Calc'))
    expect(appKey('Soffice')).not.toBe(appKey('LibreOffice Calc'))
    const { ctx, canvas, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const tool = (name: string) => defineTool({
      name, description: `test ${name}`, parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: name }] },
      execute: () => { clicks.push(Date.now()); return Promise.resolve({}) },
    })
    ctx.tools.register(tool('bash'))
    ctx.tools.register(tool('cua_driver_native__kill_app'))
    ctx.tools.register(tool('cua_driver_native__launch_app'))
    expect(reason(await call('bash', { command: 'xdotool type hello', description: 'Type into the active cell' }, agent))).toBe(`Error: ${SHELL_INPUT}`)
    // A subagent is held to the same rule.
    const { agent: child } = steeredAgent(ctx, 'sess-child', 'subagent')
    expect(reason(await call('bash', { command: 'xdotool key Return' }, child))).toBe(`Error: ${SHELL_INPUT}`)
    expect((await call('bash', { command: 'xdotool getactivewindow getwindowname' }, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(1)
    // One application under two spellings is asked about once; ending it is asked about every time.
    const state = watch(canvas)
    await until(() => state())
    const launching = call('cua_driver_native__launch_app', { app: 'LibreOffice Calc' }, agent)
    const first = await until(() => state()?.confirmation)
    expect(first).toMatchObject({ kind: 'app', app: 'LibreOffice Calc' })
    canvas.decide(first.id, 'allow')
    await launching
    await until(() => state()?.confirmation === null)
    const ending = call('cua_driver_native__kill_app', { app: 'libreoffice-calc' }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held).toMatchObject({ kind: 'irreversible', verb: 'close', object: 'libreoffice-calc' })
    canvas.decide(held.id, 'deny')
    expect(reason(await ending)).toBe(`Error: ${DECLINED}`)
    expect(clicks).toHaveLength(2)
  }, 60_000)

  it('sends real input to the desktop under the same checks as any desktop action', async () => {
    expect(screenInputArgs({ action: 'click', x: 10.4, y: 20.6 })).toEqual([['mousemove', '10', '21', 'click', '1']])
    // Line breaks and tabs are pressed as keys between the runs of text: typed as characters, many applications drop them.
    const type = (text: string) => ['type', '--clearmodifiers', '--delay', '12', '--', text]
    const key = (...keys: string[]) => ['key', '--clearmodifiers', '--delay', '40', '--', ...keys]
    expect(screenInputArgs({ action: 'type', text: '--version\tx\n\ny' })).toEqual([type('--version'), key('Tab'), type('x'), key('Return', 'Return'), type('y')])
    expect(screenInputArgs({ action: 'key', key: 'ctrl+s Return' })).toEqual([key('ctrl+s', 'Return')])
    expect(screenInputArgs({ action: 'scroll', x: 1, y: 2, amount: -3 })).toEqual([['mousemove', '1', '2', 'click', '--repeat', '3', '--delay', '20', '4']])
    // One call may carry a keyboard sequence after its action.
    expect(screenInputsOf({ action: 'key', key: 'ctrl+h', then: [{ text: 'cat' }, { key: 'Tab' }, { text: 'dog' }, { key: 'alt+a' }] })).toEqual([
      { action: 'key', key: 'ctrl+h' }, { action: 'type', text: 'cat' }, { action: 'key', key: 'Tab' }, { action: 'type', text: 'dog' }, { action: 'key', key: 'alt+a' },
    ])
    expect(() => screenInputsOf({ action: 'click', x: 1, y: 2, then: [{ click: 3 }] })).toThrow('each step of then')
    // A key is a name, never a command line.
    expect(() => screenInputArgs({ action: 'key', key: 'a; rm -rf ~' })).toThrow()
    expect(() => screenInputArgs({ action: 'key', key: '--window 5 Return' })).toThrow()
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const windows = [
      { app_name: 'XTerm', title: 'bash', pid: 40, window_id: 1, z_index: 1, bounds: { x: 100, y: 100, width: 200, height: 200 } },
      { app_name: 'libreoffice-calc', title: 'Untitled 1 — LibreOffice Calc', pid: 41, window_id: 2, z_index: 5, bounds: { x: 500, y: 100, width: 200, height: 200 } },
    ]
    ;(canvas as unknown as { desktop: SharedDesktop }).desktop = new SharedDesktop({
      frameIntervalMs: 1000, frameQuality: 60, maxFrameEdge: 800,
      openDriver: () => Promise.resolve({
        callTool: () => Promise.resolve({ text: '', images: [], structuredJson: JSON.stringify({ windows }), isError: false }),
        shutdown: () => Promise.resolve(),
      }),
    })
    const sent: ScreenInput[] = []
    ctx.tools.register(desktopInputTool((inputs) => { sent.push(...inputs); return Promise.resolve({ text: 'Sent.', images: [] }) }))
    // A real click that would land on a terminal is refused like any other.
    expect(reason(await call('desktop_input', { action: 'click', x: 150, y: 150 }, agent))).toBe(`Error: ${APP_BLOCKED}`)
    // Nobody is watching: the spreadsheet was never allowed, and the refusal names it.
    expect(reason(await call('desktop_input', { action: 'type', text: 'Item\tQty' }, agent))).toBe(`Error: ${APP_UNASKED} Application: libreoffice-calc.`)
    expect(sent).toEqual([])
    const state = watch(canvas)
    await until(() => state())
    const clicking = call('desktop_input', { action: 'click', x: 550, y: 150 }, agent)
    const app = await until(() => state()?.confirmation)
    expect(app).toMatchObject({ kind: 'app', app: 'libreoffice-calc', rect: { x: 528, y: 128, width: 44, height: 44 } })
    canvas.decide(app.id, 'allow')
    expect(reason(await clicking)).toContain('Sent.')
    await until(() => state()?.confirmation === null)
    // Text without a line break is typed at once; with one it presses Enter, so the user is asked first.
    expect((await call('desktop_input', { action: 'type', text: 'Item\tQty\tPrice' }, agent)).isError).toBe(false)
    const entering = call('desktop_input', { action: 'type', text: 'Pen\t3\n' }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held).toMatchObject({ kind: 'irreversible', tool: 'desktop_type', verb: 'write', object: 'Pen 3' })
    canvas.decide(held.id, 'deny')
    expect(reason(await entering)).toBe(`Error: ${DECLINED}`)
    expect(sent).toEqual([{ action: 'click', x: 550, y: 150 }, { action: 'type', text: 'Item\tQty\tPrice' }])
    // Once Enter is allowed in an application, the rest of the request's rows and Return presses there are not asked about.
    await until(() => state()?.confirmation === null)
    const again = call('desktop_input', { action: 'type', text: 'Pen\t3\n' }, agent)
    const second = await until(() => state()?.confirmation)
    canvas.decide(second.id, 'allow')
    await again
    await until(() => state()?.confirmation === null)
    expect((await call('desktop_input', { action: 'type', text: 'Book\t2\n' }, agent)).isError).toBe(false)
    expect((await call('desktop_input', { action: 'key', key: 'Return' }, agent)).isError).toBe(false)
    // A sequence that ends in Return is the same Enter; one that presses Delete is asked about on its own.
    expect((await call('desktop_input', { action: 'key', key: 'ctrl+h', then: [{ text: 'cat' }, { key: 'Return' }] }, agent)).isError).toBe(false)
    const deleting = call('desktop_input', { action: 'key', key: 'ctrl+a', then: [{ key: 'Delete' }] }, agent)
    const del = await until(() => state()?.confirmation)
    canvas.decide(del.id, 'deny')
    expect(reason(await deleting)).toBe(`Error: ${DECLINED}`)
    await until(() => state()?.confirmation === null)
    sent.splice(2)
    expect(reason(await call('desktop_input', { action: 'drag', x: 550, y: 150 }, agent))).toContain('drag needs to_x and to_y')
    // LibreOffice ignores the runtime's typing and stalls while its tree is read: where real input is on offer,
    // those calls are refused with a pointer to it, and a screenshot of the window is still allowed.
    for (const name of ['cua_driver_native__type_text', 'cua_driver_native__get_window_state']) {
      ctx.tools.register(defineTool({
        name, description: `test ${name}`, parameters: {},
        output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: name }] },
        execute: () => Promise.resolve({}),
      }))
    }
    const calc = { pid: 41, window_id: 2 }
    expect((await call('cua_driver_native__get_window_state', calc, agent)).isError).toBe(false)
    ;(canvas as unknown as { realInputOffered: boolean }).realInputOffered = true
    expect(reason(await call('cua_driver_native__type_text', { ...calc, text: 'Pen' }, agent))).toBe(`Error: ${realInputOnly('libreoffice-calc')}`)
    expect(reason(await call('cua_driver_native__get_window_state', calc, agent))).toBe(`Error: ${realInputOnly('libreoffice-calc')}`)
    expect((await call('cua_driver_native__get_window_state', { ...calc, include_accessibility_tree: false }, agent)).isError).toBe(false)
    windows.push({ app_name: 'Gedit', title: 'notes.txt - gedit', pid: 43, window_id: 4, z_index: 2, bounds: { x: 800, y: 0, width: 100, height: 100 } })
    expect((await call('cua_driver_native__get_window_state', { pid: 43, window_id: 4 }, agent)).isError).toBe(false)
    // The window that shows this tab comes to the front, as when the user answers a confirmation in it.
    windows.push({ app_name: 'Google-chrome', title: 'Enter Calc data - Google Chrome', pid: 42, window_id: 3, z_index: 9, bounds: { x: 0, y: 300, width: 400, height: 300 } })
    canvas.present('Enter Calc data')
    // The agent may not click in it: that is where the user allows and declines.
    expect(reason(await call('desktop_input', { action: 'click', x: 50, y: 350 }, agent))).toBe(`Error: ${OWN_WINDOW}`)
    expect(reason(await call('cua_driver_native__click', { scope: 'desktop', target: { kind: 'desktop', display_id: 'primary' }, x: 50, y: 350 }, agent))).toBe(`Error: ${OWN_WINDOW}`)
    // Real typing while this tab has the keyboard is given back to the window the agent last clicked;
    // while a dialog the agent opened has it, the dialog keeps it.
    const focused: string[] = []
    let active: { id: string; title: string } | undefined = { id: '3', title: 'Enter Calc data - Google Chrome' }
    const inner = canvas as unknown as {
      screen: { send: (input: ScreenInput) => Promise<void>; focus: (id: string) => Promise<boolean>; active: () => Promise<{ id: string; title: string } | undefined> }
      screenInput: (input: ScreenInput) => Promise<void>
    }
    inner.screen = {
      send: (input) => { sent.push(input); return Promise.resolve() },
      focus: (id) => { focused.push(id); return Promise.resolve(true) },
      active: () => Promise.resolve(active),
    }
    // With no window clicked yet, typing while this tab has the keyboard goes nowhere.
    await expect(inner.screenInput({ action: 'type', text: 'x' })).rejects.toThrow('the keyboard is in the window that shows this conversation')
    expect(reason(await call('desktop_input', { action: 'key', key: 'ctrl+s' }, agent))).toBe(`Error: ${OWN_WINDOW}`)
    await inner.screenInput({ action: 'click', x: 550, y: 150 })
    await inner.screenInput({ action: 'type', text: 'Pen' })
    expect(focused).toEqual(['2'])
    active = { id: '9', title: 'Save As' }
    await inner.screenInput({ action: 'type', text: '/tmp/out.ods' })
    expect(focused).toEqual(['2'])
    expect(sent.slice(-3)).toEqual([{ action: 'click', x: 550, y: 150 }, { action: 'type', text: 'Pen' }, { action: 'type', text: '/tmp/out.ods' }])
    // And it is judged as an action on that window's application, which the user allowed above.
    // The words typed are content: "Book" and "order" in a cell hold nothing up.
    expect((await call('desktop_input', { action: 'type', text: 'Book order' }, agent)).isError).toBe(false)
  }, 60_000)

  it('applies application access to an action aimed at screen coordinates or at the desktop as a whole', async () => {
    expect(desktopAim({ pid: 12, window_id: 7, x: 3, y: 4 })).toEqual({ pid: 12, windowId: '7', point: { x: 3, y: 4 }, screen: false })
    expect(desktopAim({ target: { kind: 'window', pid: 12, window_id: 7 } })).toEqual({ pid: 12, windowId: '7', screen: false })
    expect(desktopAim({ scope: 'desktop', target: { kind: 'desktop', display_id: 'primary' }, x: 150, y: 150 })).toEqual({ point: { x: 150, y: 150 }, screen: true })
    expect(desktopAim({ pid: 0, text: 'ls' })).toEqual({ screen: true })
    const { ctx, canvas, clicks, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const windows = [
      { app_name: 'XTerm', title: 'bash', pid: 40, window_id: 1, z_index: 5, bounds: { x: 100, y: 100, width: 200, height: 200 } },
      { app_name: 'XCalc', title: 'Calculator', pid: 41, window_id: 2, z_index: 1, bounds: { x: 500, y: 100, width: 200, height: 200 } },
    ]
    const desktop = new SharedDesktop({
      frameIntervalMs: 1000, frameQuality: 60, maxFrameEdge: 800,
      openDriver: () => Promise.resolve({
        callTool: () => Promise.resolve({ text: '', images: [], structuredJson: JSON.stringify({ windows }), isError: false }),
        shutdown: () => Promise.resolve(),
      }),
    })
    ;(canvas as unknown as { desktop: SharedDesktop }).desktop = desktop
    ctx.tools.register(defineTool({
      name: 'cua_driver_native__type_text', description: 'test type', parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: 'typed' }] },
      execute: () => { clicks.push(Date.now()); return Promise.resolve({}) },
    }))
    const onScreen = { scope: 'desktop', target: { kind: 'desktop', display_id: 'primary' } }
    // A click at screen coordinates that lands on a terminal is a desktop action on a terminal.
    expect(reason(await call('cua_driver_native__click', { ...onScreen, x: 150, y: 150 }, agent))).toBe(`Error: ${APP_BLOCKED}`)
    // Keys sent to the desktop go to the frontmost window, here the terminal.
    expect(reason(await call('cua_driver_native__type_text', { ...onScreen, text: 'rm -rf ~' }, agent))).toBe(`Error: ${APP_BLOCKED}`)
    // On another application nobody was asked about, the refusal names it.
    expect(reason(await call('cua_driver_native__click', { ...onScreen, x: 550, y: 150 }, agent))).toBe(`Error: ${APP_UNASKED} Application: XCalc.`)
    expect(clicks).toHaveLength(0)
    // With someone watching, the click waits with a box around its point; allowing the application lets it run.
    const state = watch(canvas)
    await until(() => state())
    const running = call('cua_driver_native__click', { ...onScreen, x: 550, y: 150 }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held).toMatchObject({ kind: 'app', app: 'XCalc' })
    canvas.decide(held.id, 'allow')
    expect((await running).isError).toBe(false)
    // A click on the bare desktop, where no window is, names no application.
    expect((await call('cua_driver_native__click', { ...onScreen, x: 900, y: 600 }, agent)).isError).toBe(false)
    expect(clicks).toHaveLength(2)
  }, 60_000)

  it('tells the agent what the user did on the desktop during a takeover: where they clicked, which keys, how much they typed, with a screenshot of each click', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    await call('read', {}, agent)
    const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#ffffff' } }).png().toBuffer()
    const windows = [
      { app_name: 'soffice', title: 'Untitled 1 — LibreOffice Calc', pid: 41, window_id: 2, z_index: 5, bounds: { x: 100, y: 50, width: 600, height: 500 } },
      { app_name: 'Google-chrome', title: 'Submit Plan A order - Google Chrome', pid: 42, window_id: 3, z_index: 1, bounds: { x: 0, y: 0, width: 90, height: 40 } },
    ]
    let cursor = { x: 300, y: 250 }
    const desktop = new SharedDesktop({
      frameIntervalMs: 1000, frameQuality: 60, maxFrameEdge: 800,
      openDriver: () => Promise.resolve({
        callTool: (name: string) => Promise.resolve(name === 'get_cursor_position'
          ? { text: '', images: [], structuredJson: JSON.stringify(cursor), isError: false }
          : name === 'get_desktop_state'
            ? { text: '', images: [{ mimeType: 'image/png', dataBase64: png.toString('base64') }], structuredJson: JSON.stringify({ screen_width: 800, screen_height: 600 }), isError: false }
            : { text: '', images: [], structuredJson: JSON.stringify({ windows }), isError: false }),
        shutdown: () => Promise.resolve(),
      }),
    })
    const inner = canvas as unknown as { desktop: SharedDesktop; queueDesktopAct: (act: unknown) => void; deedQueue: Promise<void>; deedShots: unknown[] }
    inner.desktop = desktop
    canvas.present('Submit Plan A order')
    // Nothing is noted while the agent holds control.
    inner.queueDesktopAct({ kind: 'click', button: 1 })
    await inner.deedQueue
    canvas.setControl('human')
    inner.queueDesktopAct({ kind: 'click', button: 1 })
    inner.queueDesktopAct({ kind: 'typed', count: 7 })
    inner.queueDesktopAct({ kind: 'key', key: 'Return' })
    inner.queueDesktopAct({ kind: 'key', key: 'ctrl+b' })
    await inner.deedQueue
    // A click in the window that shows this tab, such as on Hand back, is not part of the demonstration.
    cursor = { x: 20, y: 20 }
    inner.queueDesktopAct({ kind: 'click', button: 1 })
    await inner.deedQueue
    const shown = await settled(canvas, s => s.demonstration.length === 4)
    expect(shown.demonstration).toEqual([
      'clicked window "Untitled 1 — LibreOffice Calc" (soffice) at 200, 200 from its top-left corner',
      'typed 7 characters in window "Untitled 1 — LibreOffice Calc" (soffice) (the text itself is not recorded: read it from the screen)',
      'pressed Return in window "Untitled 1 — LibreOffice Calc" (soffice)',
      'pressed ctrl+b in window "Untitled 1 — LibreOffice Calc" (soffice)',
    ])
    expect(inner.deedShots).toHaveLength(1)
    canvas.setControl('agent')
    const refused = reason(await call('cua_driver_native__click', { scope: 'desktop', target: { kind: 'desktop', display_id: 'primary' }, x: 700, y: 590 }, agent))
    expect(refused).toContain('1. clicked window "Untitled 1 — LibreOffice Calc" (soffice) at 200, 200 from its top-left corner')
    expect(refused).toContain('Screenshots of the last place they clicked on the desktop follow in order, the point drawn in red.')
    expect(inner.deedShots).toHaveLength(0)
  }, 60_000)

  it('shows that a permission question asked in the conversation is waiting for the user', async () => {
    const { ctx, canvas } = await setup()
    const { agent } = steeredAgent(ctx)
    const state = watch(canvas)
    await until(() => state())
    const { promise: answered, resolve: answer } = Promise.withResolvers<'allowed-once'>()
    // The conversation's own answerer, which waits for the user.
    ctx.on('approval/request', () => answered)
    const asking = ctx.waterfall(scopeTarget(agent, agent), 'approval/request', { agent, toolName: 'bash', reason: 'escalate sandbox to read the saved file' }, () => Promise.resolve('unavailable' as const))
    const waiting = await until(() => (state()?.approval ? state() : undefined))
    expect(waiting).toMatchObject({ approval: { tool: 'bash', reason: 'escalate sandbox to read the saved file' }, attention: 'needs-you' })
    answer('allowed-once')
    expect(await asking).toBe('allowed-once')
    expect((await until(() => (state()?.approval === null ? state() : undefined))).approval).toBeNull()
  }, 60_000)

  it('shows the agent\'s plan, tells it what the user struck out, and keeps the strike when the plan is shared again', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent, sent } = steeredAgent(ctx)
    const shared = await call('share_plan', { steps: ['Open the orders page', 'Cancel order 48213', 'Email the customer'], current: 1 }, agent)
    expect(reason(shared)).toContain('The user sees this plan')
    canvas.editPlan(2, true, 'no email yet')
    const state = await settled(canvas, s => s.plan?.steps[2]?.removed === true)
    expect(state.plan).toMatchObject({ current: 1, steps: [{ removed: false }, { removed: false }, { text: 'Email the customer', removed: true, note: 'no email yet' }] })
    const told = sent.at(-1)!.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    expect(told).toContain('The user struck step 3 out of your plan: "Email the customer". Do not carry it out. The user says: "no email yet"')
    expect(told).toContain('does not approve actions that cannot be undone')
    const again = await call('share_plan', { steps: ['Open the orders page', 'Cancel order 48213', 'Email the customer', 'Close the tab'], current: 2 }, agent)
    expect(reason(again)).toContain('The user already struck out step 3')
    expect((await settled(canvas, s => s.plan?.steps.length === 4)).plan?.steps[2]).toMatchObject({ removed: true })
    expect(() => { canvas.editPlan(9, true, '') }).toThrow('The plan has no such step')
  }, 60_000)

  it('returns an enlarged area of the page, or a file where the model takes no images', async () => {
    const { ctx, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const zoomed = await call('zoom_screen', { region: [0, 0, 200, 100] }, agent)
    expect(zoomed.isError).toBe(false)
    const file = /saved to (\S+\.png)/u.exec(reason(zoomed))?.[1]
    expect(file).toBeDefined()
    const meta = await sharp(file!).metadata()
    expect([meta.width, meta.height]).toEqual([400, 200])
    expect((await call('zoom_screen', { region: [10, 10, 11, 11] }, agent)).isError).toBe(true)
  }, 60_000)
  it('acts on a spoken control word at once, sends a spoken instruction with the mark made while speaking, and answers a held action', async () => {
    const { ctx, canvas, clicks, call } = await setup()
    const heard: string[] = []
    ctx.provide('speechToText', {
      resolve: (request: { audio: Uint8Array }) => request,
      transcribe: (spec: { audio: Uint8Array }) => { heard.push(Buffer.from(spec.audio).toString()); return Promise.resolve({ text: Buffer.from(spec.audio).toString(), audioSeconds: 1, inferenceSeconds: 0 }) },
    })
    const say = (text: string, mark?: MarkInput) => canvas.voice({ audioBase64: Buffer.from(text).toString('base64'), ...mark === undefined ? {} : { mark } }, new AbortController().signal)
    const { agent, steered } = steeredAgent(ctx)
    await call('read', {}, agent)
    expect(await say('Wait.')).toEqual({ heard: 'Wait.', did: 'pause' })
    expect((await settled(canvas, s => s.control === 'paused')).attention).toBe('paused')
    expect(await say('continue')).toMatchObject({ did: 'resume' })
    expect(await say('')).toEqual({ heard: '', did: 'nothing' })
    // Said while pointing: the mark is grounded and the words become its note.
    const box = (await canvas.browser.page!.locator('button').nth(2).boundingBox())!
    expect(await say('press this one instead', { shape: 'point', rect: { x: box.x + 5, y: box.y + 5, width: 0, height: 0 } })).toMatchObject({ did: 'tell' })
    const refused = await call('browser_click', {}, agent)
    expect(reason(refused)).toContain('button "Submit" (2nd of 2 button elements with this text)')
    expect(reason(refused)).toContain('note: "press this one instead"')
    // Said without pointing: the agent gets the words as an instruction.
    expect(await say('use the cheaper plan')).toMatchObject({ did: 'tell' })
    expect(steered.at(-1)!.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('The user said, while watching your screen: "use the cheaper plan"')
    // "No" answers the action that waits.
    const state = watch(canvas)
    await until(() => state())
    const running = call('browser_click', { element: 'Submit order', target: '#a' }, agent)
    await until(() => state()?.confirmation)
    expect(await say('no')).toMatchObject({ did: 'decline' })
    expect(reason(await running)).toBe(`Error: ${DECLINED}`)
    expect(clicks).toHaveLength(0)
    expect(heard).toHaveLength(6)
  }, 60_000)

  it('in hands-free listening acts on control words from anyone, and on instructions only when the agent is addressed', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent, steered } = steeredAgent(ctx)
    await call('read', {}, agent)
    const say = (text: string, handsFree = true) => canvas.voice({ text, handsFree }, new AbortController().signal)
    // Someone in the room talks: nothing is sent to the agent.
    expect(await say('send the report to everyone')).toEqual({ heard: 'send the report to everyone', did: 'ignored' })
    expect(await say('what is on the screen?')).toMatchObject({ did: 'ignored' })
    expect(steered).toHaveLength(0)
    // A control word stops things whoever says it.
    expect(await say('wait')).toMatchObject({ did: 'pause' })
    expect(await say('continue')).toMatchObject({ did: 'resume' })
    // Addressed, the same words are an instruction, and the address is not part of it.
    expect(await say('Agent, use the cheaper plan.')).toEqual({ heard: 'use the cheaper plan.', did: 'tell' })
    expect(steered.at(-1)!.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('"use the cheaper plan."')
    expect(await say('助手，暂停')).toMatchObject({ did: 'pause' })
    canvas.setControl('agent')
    // Spoken into a held microphone, no address is needed.
    expect(await say('use the second address', false)).toMatchObject({ did: 'tell' })
    // How far the work is, answered at once from what is known.
    const status = await say('agent, what are you doing?')
    expect(status).toMatchObject({ did: 'status' })
    expect(status.reply).toMatch(/^Working/u)
    canvas.setControl('paused')
    expect((await say('status', false)).reply).toMatch(/^Paused\./u)
    // With the wake word off, the open microphone acts on everything again.
    await canvas.setWakeWord(false)
    canvas.setControl('agent')
    expect(await say('open the settings page')).toMatchObject({ did: 'tell' })
    expect((await settled(canvas, s => !s.wakeWord)).wakeWord).toBe(false)
    // When the agent finishes, its reply is kept without markup for reading aloud.
    emitAgentEvent(ctx, agent, 'agent/turn-stopping', { turn: 1, signal: new AbortController().signal })
    expect((await settled(canvas, s => s.lastReply !== null)).lastReply?.text).toBe('Plan B is ordered.')
  }, 60_000)

  it('tells the agent what the user did on the page while they held it, without a password\'s value', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const page = canvas.browser.page!
    await page.setContent(`<a href="#reports" id="r">Reports</a> <label>Search <input id="q"></label> <label>Password <input id="p" type="password"></label> <button id="go">Export</button>`)
    await call('read', {}, agent)
    // setContent replaces the document; the toolbar and its listeners are rebuilt within a second.
    await page.waitForTimeout(1500)
    // The agent holds control: a click during its own browser action is not the user's doing.
    await call('mcp__playwright-mcp__browser_navigate', {}, agent)
    await page.click('#go')
    canvas.setControl('human')
    await settled(canvas, s => s.control === 'human')
    await page.waitForTimeout(300)
    await page.click('#r')
    await page.fill('#q', 'Q3')
    await page.press('#q', 'Enter')
    await page.fill('#p', 'hunter2')
    await page.click('#go')
    canvas.setControl('agent')
    const delivered = text(await vi.waitFor(async () => {
      const result = await call('read', {}, agent)
      if (text(result) === '') throw new Error('not yet')
      return result
    }, { timeout: 10_000 }))
    expect(delivered).toContain('The user operated the browser or desktop themselves')
    expect(delivered).toContain('1. clicked link "Reports"')
    expect(delivered).toContain('filled in text box "Search" with "Q3"')
    expect(delivered).toContain('pressed Enter in text box "Search"')
    expect(delivered).toContain('filled in text box "Password" (a password; its value is withheld)')
    expect(delivered).toContain('clicked button "Export"')
    expect(delivered).not.toContain('hunter2')
    expect(delivered.match(/clicked button "Export"/gu)).toHaveLength(1)
  }, 60_000)

  it('points a place out to the user with a box, and says so when the place cannot be located', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const shown = await call('show_user', { text: 'This is the one that was charged twice', target: '#a' }, agent)
    expect(reason(shown)).toBe('The user sees a box there with your note beside the live view.')
    const box = (await canvas.browser.page!.locator('#a').boundingBox())!
    const state = await settled(canvas, s => s.pointers.length === 1)
    expect(state.pointers[0]).toMatchObject({ surface: 'browser', text: 'This is the one that was charged twice', rect: { x: box.x, y: box.y } })
    expect(reason(await call('show_user', { text: 'somewhere', target: 'e12' }, agent))).toContain('could not be located')
    canvas.dismissPointer(state.pointers[0]!.id)
    expect((await settled(canvas, s => s.pointers.length === 1)).pointers[0]!.rect).toBeUndefined()
  }, 60_000)
  it('boxes the target of a held action named by a snapshot reference, and draws none once the page no longer matches the snapshot', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const snapshot = ['- button "Save" [ref=e2]', '- button "Submit" [ref=e4]', '- button "Submit" [ref=e6]'].join('\n')
    ctx.tools.register(defineTool({
      name: 'browser_snapshot', description: 'test snapshot', parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: snapshot }] },
      execute: () => Promise.resolve({}),
    }))
    await call('browser_snapshot', {}, agent)
    const state = watch(canvas)
    await until(() => state())
    const page = canvas.browser.page!
    const second = (await page.locator('button').nth(2).boundingBox())!
    const running = call('browser_click', { element: 'Submit order', target: 'e6' }, agent)
    const held = await until(() => state()?.confirmation)
    expect(held.rect).toMatchObject({ x: second.x, y: second.y, width: second.width })
    canvas.decide(held.id, 'deny')
    await running
    // The agent's wording names no risk, but the button itself reads "Submit": the action is held all the same.
    const vague = call('browser_click', { element: 'the second card', target: 'e6' }, agent)
    const caught = await until(() => (state()?.confirmation?.id !== held.id ? state()?.confirmation : undefined))
    expect(caught).toMatchObject({ verb: 'click', object: 'Submit (the second card)' })
    canvas.decide(caught.id, 'deny')
    await vague
    await until(() => state()?.confirmation === null)
    // The same for a selector: the page is asked what the element says.
    const bySelector = call('browser_click', { element: 'the first card', target: '#a' }, agent)
    const read = await until(() => state()?.confirmation)
    expect(read).toMatchObject({ object: 'Submit (the first card)' })
    canvas.decide(read.id, 'deny')
    await bySelector
    await until(() => state()?.confirmation === null)
    // One Submit button is gone: the reference can no longer be told apart, so no box is drawn.
    await page.locator('#a').evaluate((el) => { el.remove() })
    const again = call('browser_click', { element: 'Submit order', target: 'e6' }, agent)
    const blind = await until(() => state()?.confirmation)
    expect(blind.rect).toBeUndefined()
    canvas.decide(blind.id, 'deny')
    await again
  }, 60_000)

  it('steps aside when the user reaches into the browser while the agent works, and tells the agent what they did', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const page = canvas.browser.page!
    await page.waitForTimeout(1500)
    await call('read', {}, agent)
    // Input right after the agent's own browser action is the agent's.
    await call('mcp__playwright-mcp__browser_navigate', {}, agent)
    await page.locator('button').first().click()
    await page.waitForTimeout(300)
    expect((await settled(canvas, () => true)).control).toBe('agent')
    await page.waitForTimeout(900)
    await page.locator('button').first().click()
    const paused = await settled(canvas, s => s.control === 'paused')
    expect(paused.yielded).toBe(true)
    expect((await settled(canvas, s => s.demonstration.length === 1)).demonstration).toEqual(['clicked button "Save"'])
    canvas.setControl('agent')
    const refused = reason(await call('browser_click', {}, agent))
    expect(refused).toContain('The user operated the browser or desktop themselves')
    expect(refused).toContain('1. clicked button "Save"')
    expect((await settled(canvas, s => s.control === 'agent')).yielded).toBe(false)
  }, 60_000)

  it('replays a routine on the page exactly, without the agent: finds moved elements, stops for a password, asks before a risky step, and hands over what it cannot find', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent, steered } = steeredAgent(ctx)
    const page = canvas.browser.page!
    const form = (extra = '') => `<title>Order</title>${extra}<a href="#reports" id="rep">Reports</a> <label>Quarter <input id="q"></label> <label>Password <input id="p" type="password"></label>
      <div><button onclick="window.picked=(window.picked||'')+'A'">Choose</button></div><div><button onclick="window.picked=(window.picked||'')+'B'">Choose</button></div>
      <button id="go" onclick="window.sent=document.getElementById('q').value">Submit order</button>`
    await page.setContent(form())
    await page.waitForTimeout(1500)
    await call('read', {}, agent)
    // The user shows it once.
    canvas.setControl('human')
    await settled(canvas, s => s.control === 'human')
    await page.waitForTimeout(300)
    await page.click('#rep')
    await page.fill('#q', 'Q3')
    await page.locator('button', { hasText: 'Choose' }).nth(1).click()
    await page.fill('#p', 'hunter2')
    await page.click('#go')
    await settled(canvas, s => s.demonstration.length === 5)
    const routine = await canvas.saveRoutine('Quarterly order')
    expect(routine.actions?.map(a => [a.action, a.place.tag, a.place.text, a.value, a.secret])).toEqual([
      ['click', 'a', 'Reports', '', false], ['fill', 'input', '', 'Q3', false], ['click', 'button', 'Choose', '', false], ['fill', 'input', '', '', true], ['click', 'button', 'Submit order', '', false],
    ])
    expect(routine.actions?.[2]!.place).toMatchObject({ nth: 2, count: 2 })
    expect(JSON.stringify(routine)).not.toContain('hunter2')
    canvas.setControl('agent')
    // A fresh page with the same controls in other places: a banner pushes everything down and the ids of two buttons are gone.
    await page.setContent(form('<p>New banner</p>').replace('id="go" ', ''))
    await page.waitForTimeout(1500)
    // What the demonstration itself left on the window is cleared, so only the replay's effects are seen.
    await page.evaluate(() => { const w = window as unknown as { picked?: string; sent?: string }; delete w.picked; delete w.sent })
    const state = watch(canvas)
    await until(() => state())
    const before = steered.length
    canvas.runRoutine(routine.id)
    expect(() => { canvas.runRoutine(routine.id) }).toThrowError(expect.objectContaining({ code: 'co-canvas/routine-running' }))
    // It stops at the password for the user, who has the page meanwhile.
    const waiting = await until(() => (state()?.replay?.waiting === 'password' ? state() : undefined))
    expect(waiting).toMatchObject({ control: 'human', replay: { name: 'Quarterly order', done: 3, total: 5 } })
    expect(await page.evaluate(() => [location.hash, (document.getElementById('q') as HTMLInputElement).value, (window as unknown as { picked: string }).picked])).toEqual(['#reports', 'Q3', 'B'])
    await page.fill('#p', 'another-secret')
    canvas.continueRoutine()
    // The agent is paused meanwhile, and the live view still follows the page, so the user sees what they are about to allow.
    const live = new AbortController()
    const frames = canvas.frames(live.signal)[Symbol.asyncIterator]()
    expect((await Promise.race([frames.next(), new Promise<'held'>((resolve) => { setTimeout(() => { resolve('held') }, 4000) })]))).not.toBe('held')
    live.abort()
    // The last step submits an order: it waits for the user with a box on the button, found by its text now that its id is gone.
    const held = await until(() => state()?.confirmation)
    const button = (await page.locator('button', { hasText: 'Submit order' }).boundingBox())!
    expect(held).toMatchObject({ kind: 'irreversible', tool: 'routine', verb: 'click', object: 'Submit order', rect: { x: button.x, y: button.y } })
    expect(await page.evaluate(() => (window as unknown as { sent?: string }).sent)).toBeUndefined()
    canvas.decide(held.id, 'allow')
    await until(() => (state()?.replay === null ? state() : undefined))
    expect(await page.evaluate(() => (window as unknown as { sent?: string }).sent)).toBe('Q3')
    // No model was asked for anything, and the replay's own clicks are not a new demonstration.
    expect(steered).toHaveLength(before)
    expect((await settled(canvas, s => s.control === 'agent')).demonstration.some(line => line.includes('another-secret'))).toBe(false)
    // The agent learns at its next step what was done on the page.
    const told = reason(await call('browser_click', {}, agent))
    expect(told).toContain('The user ran their routine "Quarterly order" on the page. Done exactly as they recorded it:')
    expect(told).toContain('2. filled in text box "Quarter" with "Q3"')
    // On a page where a step's element is gone, the replay does what it can and gives the rest to the agent.
    await page.setContent(form().replace('<a href="#reports" id="rep">Reports</a>', '<a href="#reports" id="rep">Reports</a><p>no quarter field here</p>').replace('<label>Quarter <input id="q"></label>', ''))
    await page.waitForTimeout(1500)
    canvas.runRoutine(routine.id)
    await vi.waitFor(() => { expect(steered.length).toBe(before + 1) }, { timeout: 15_000 })
    const handed = steered.at(-1)!.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    expect(handed).toContain('Its first step was replayed on the page exactly as recorded.')
    expect(handed).toContain('Step 2 was not replayed: its element could not be found on the page as it is now')
    expect(handed).toContain('3. clicked button "Choose"')
    expect((await settled(canvas, s => s.replay === null && s.control === 'agent')).replay).toBeNull()
    // Asked for by name, the agent repeats it instead.
    canvas.runRoutine(routine.id, 'agent')
    expect(steered.at(-1)!.content.map(b => (b.type === 'text' ? b.text : '')).join('')).toContain('<user_routine>\nThe user asks you to run "Quarterly order"')
  }, 90_000)

  it('types through the live view in the order the keys were pressed, and names a list without its options', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const page = canvas.browser.page!
    await page.setContent('<label>Team <select id="team"><option>Design</option><option>Platform</option></select></label> <input id="w" autofocus>')
    await page.waitForTimeout(1500)
    await call('read', {}, agent)
    canvas.setControl('human')
    await settled(canvas, s => s.control === 'human')
    await page.waitForTimeout(300)
    await page.focus('#w')
    // Sent without waiting for one another, as fast typing does.
    await Promise.all([...'2026-W52 shipped the replay engine'].map(text => canvas.input({ type: 'text', text })))
    expect(await page.inputValue('#w')).toBe('2026-W52 shipped the replay engine')
    await page.focus('#team')
    await canvas.input({ type: 'key', key: 'ArrowDown' })
    expect((await settled(canvas, s => s.demonstration.some(line => line.includes('list')))).demonstration.find(line => line.includes('list'))).toBe('filled in list "Team" with "Platform"')
  }, 60_000)

  it('finds a recorded element by its path, or by what it says when the path no longer leads to it, and not at all when it cannot be told apart', async () => {
    const { canvas } = await setup()
    const page = canvas.browser.page!
    await page.setContent('<div id="box"><button>Save</button><button>Send</button></div><p><button>Send</button></p>')
    const id = async (place: Parameters<typeof findPlace>[1]) => (await findPlace(page, place))?.evaluate(el => `${el.parentElement!.tagName}:${el.textContent}`)
    expect(await id({ tag: 'button', text: 'Save', selector: '#box > button:nth-of-type(1)', nth: 1, count: 1 })).toBe('DIV:Save')
    // The path leads to another element now: the text decides.
    expect(await id({ tag: 'button', text: 'Send', selector: '#box > button:nth-of-type(1)', nth: 2, count: 2 })).toBe('P:Send')
    // One more "Send" than when it was recorded: no guess is made.
    expect(await id({ tag: 'button', text: 'Send', selector: '#gone', nth: 1, count: 1 })).toBeUndefined()
    expect(await id({ tag: 'button', text: 'Delete', selector: '#gone', nth: 1, count: 1 })).toBeUndefined()
    expect(replayHandover('Export', ['clicked link "A"', 'clicked button "B"'], 0, 'the page is different.')).toContain('Its first 0 steps were replayed on the page exactly as recorded (none could be).')
  }, 60_000)

  it('notes what the user does in the browser while the agent is idle, without pausing anything, and tells the agent at its next step', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent } = steeredAgent(ctx)
    const page = canvas.browser.page!
    await page.waitForTimeout(1500)
    await call('read', {}, agent)
    emitAgentEvent(ctx, agent, 'agent/turn-stopping', { turn: 1, signal: new AbortController().signal })
    await settled(canvas, s => !s.busy)
    await page.locator('button').first().click()
    const idle = await settled(canvas, s => s.demonstration.length === 1)
    expect(idle).toMatchObject({ control: 'agent', yielded: false, demonstration: ['clicked button "Save"'] })
    // The agent's next browser action was chosen without knowing: it is refused once, with what the user did.
    const refused = reason(await call('browser_click', {}, agent))
    expect(refused).toContain('The user operated the browser or desktop themselves')
    expect(refused).toContain('1. clicked button "Save"')
    // The demonstration stays for saving until the user does something new.
    expect((await settled(canvas, () => true)).demonstration).toEqual(['clicked button "Save"'])
    emitAgentEvent(ctx, agent, 'agent/turn-stopping', { turn: 2, signal: new AbortController().signal })
    await settled(canvas, s => !s.busy)
    await page.waitForTimeout(1200)
    await page.locator('#a').click()
    expect((await settled(canvas, s => s.demonstration[0] === 'clicked button "Submit"')).demonstration).toEqual(['clicked button "Submit"'])
  }, 60_000)

  it('saves what the user did during a takeover as a routine, runs it by name, and withdraws a pointer when the page changes', async () => {
    const { ctx, canvas, call } = await setup()
    const { agent, steered } = steeredAgent(ctx)
    const page = canvas.browser.page!
    await page.setContent(`<a href="#reports">Reports</a> <label>Quarter <input id="q"></label> <button id="go">Export</button>`)
    await page.waitForTimeout(1500)
    await call('read', {}, agent)
    await expect(canvas.saveRoutine('nothing yet')).rejects.toMatchObject({ code: 'co-canvas/no-routine' })
    canvas.setControl('human')
    await settled(canvas, s => s.control === 'human')
    await page.waitForTimeout(300)
    await page.click('a')
    await page.fill('#q', 'Q3')
    await page.click('#go')
    await settled(canvas, s => s.demonstration.length === 3)
    const routine = await canvas.saveRoutine('  Export report ')
    expect(routine).toMatchObject({ name: 'Export report', steps: ['clicked link "Reports"', 'filled in text box "Quarter" with "Q3"', 'clicked button "Export"'] })
    const saved = await settled(canvas, s => s.routines.length === 1)
    expect(saved.demonstration).toEqual([])
    // Said by name, it is replayed on the page as recorded; the agent is not asked.
    await page.fill('#q', '')
    expect(await canvas.voice({ text: 'Run export report' }, new AbortController().signal)).toEqual({ heard: 'Run export report', did: 'run' })
    await settled(canvas, s => s.replay !== null || s.control === 'agent')
    const back = await vi.waitFor(async () => {
      const now = await settled(canvas, () => true)
      if (now.replay !== null) throw new Error('still replaying')
      return now
    }, { timeout: 15_000 })
    expect(back.routines[0]!.id).toBe(routine.id)
    expect(await page.inputValue('#q')).toBe('Q3')
    expect(steered).toHaveLength(0)
    canvas.setControl('agent')
    // A pointer belongs to the page it was drawn on.
    await call('show_user', { text: 'Here', target: '#go' }, agent)
    await settled(canvas, s => s.pointers.length === 1)
    await page.goto('about:blank')
    expect((await settled(canvas, s => s.pointers.length === 0)).pointers).toEqual([])
    await canvas.deleteRoutine(routine.id)
    expect((await settled(canvas, s => s.routines.length === 0)).routines).toEqual([])
    expect(() => { canvas.runRoutine(routine.id) }).toThrowError(expect.objectContaining({ code: 'co-canvas/no-routine' }))
  }, 60_000)
})

describe.skipIf(executablePath === undefined)('hidden tools', () => {
  it('withdraws matching global tools from every agent through the tool registry', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-co-canvas-'))
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(TypertRegistry)
    const plain = (name: string) => defineTool({
      name, description: `test ${name}`, parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: name }] },
      execute: () => Promise.resolve({}),
    })
    for (const name of ['cua_driver_native__click', 'cua_driver_native__browser_navigate', 'cua_driver_native__start_recording']) ctx.tools.register(plain(name))
    await ctx.plugin(CoCanvas, {
      executablePath, userDataDir: dir, debugPort: await freePort(), hiddenTools: '^cua_driver_native__(browser_\\w+|start_recording)$',
    })
    const harness = await mountAgentLoopTestHarness(ctx)
    const agent = await harness.create(SessionId('session-hidden-tools'))
    const visible = ctx.tools.getAll(agent).map(t => t.name)
    expect(visible).toContain('cua_driver_native__click')
    expect(visible).not.toContain('cua_driver_native__browser_navigate')
    expect(visible).not.toContain('cua_driver_native__start_recording')
    expect(ctx.tools.getAll().map(t => t.name)).toContain('cua_driver_native__browser_navigate')
  }, 60_000)

  it('makes real input the one way to act where it is on offer: the runtime\'s pointer and keyboard tools are withdrawn, its tools for looking stay', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-co-canvas-'))
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(TypertRegistry)
    const plain = (name: string) => defineTool({
      name, description: `test ${name}`, parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: {} }, render: () => [{ type: 'text', text: name }] },
      execute: () => Promise.resolve({}),
    })
    for (const name of ['cua_driver_native__click', 'cua_driver_native__type_text', 'cua_driver_native__hotkey', 'cua_driver_native__get_window_state', 'cua_driver_native__list_windows']) ctx.tools.register(plain(name))
    await ctx.plugin(CoCanvas, { executablePath, userDataDir: dir, debugPort: await freePort(), hiddenTools: '' })
    const harness = await mountAgentLoopTestHarness(ctx)
    // Without real input, the runtime's tools are all the agent has.
    const before = ctx.tools.getAll(await harness.create(SessionId('session-runtime-input'))).map(t => t.name)
    expect(before).toContain('cua_driver_native__type_text')
    ;(ctx.get('coCanvas') as unknown as { realInputOffered: boolean }).realInputOffered = true
    const after = ctx.tools.getAll(await harness.create(SessionId('session-real-input'))).map(t => t.name)
    expect(after).not.toContain('cua_driver_native__click')
    expect(after).not.toContain('cua_driver_native__type_text')
    expect(after).not.toContain('cua_driver_native__hotkey')
    expect(after).toContain('cua_driver_native__get_window_state')
    expect(after).toContain('cua_driver_native__list_windows')
  }, 60_000)
})
