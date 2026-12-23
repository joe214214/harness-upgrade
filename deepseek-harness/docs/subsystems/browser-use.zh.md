# 浏览器操作

[English](browser-use.md) | 中文

浏览器操作让模型通过配置的后端检查与操作网页。DSH 拥有任务循环；提供方提供浏览器操作，并在一个实时 Session 的多个轮次之间保留浏览器状态。

## 选择提供方

在同一组合中挂载 [`dsh-browser-use`](../../packages/browser-use/browser-use/README.zh.md) 和一个提供方。这些提供方是实验性公共 npm 包，需要显式激活。它们最初支持的浏览器引擎是 Chromium。

| 提供方 | 集成方式 |
|---|---|
| [Playwright MCP](../../packages/experimental/browser-use-playwright-mcp/README.zh.md) | Playwright 的浏览器控制 MCP 工具 |
| [Chrome DevTools MCP](../../packages/experimental/browser-use-chrome-devtools-mcp/README.zh.md) | 通过 MCP 进行 Chrome DevTools 检查与控制 |
| [Stagehand](../../packages/experimental/browser-use-stagehand-native/README.zh.md) | 原生浏览器操作，支持 AI（人工智能）辅助的动作、观测与提取 |

共享服务只注册名称，并拒绝任何第二次提供方注册，包括同名实例。它不包含通用浏览器操作方法、浏览器资源或模型控制的选择器。Profile 或 preset 中的提供方配置为此次激活选择启动或附加模式。

## Session 所有权

启动的浏览器属于使用它的确切实时 Agent 与 Session。跨轮次的调用复用该浏览器。Session 运行时释放时关闭其启动的资源；重新加载或 fork Session 时创建全新浏览器状态。浏览器 profile 和登录状态不会从 Session 日志恢复。

附加的浏览器仍归外部所有。提供方在该提供方实例内将浏览器保留给一个 Session，保留现有浏览器状态，并拒绝另一个 Session 同时附加。清理会断开连接并保持外部浏览器运行。独立 DSH 进程与其他客户端不受此保留约束。

提供方关闭时先停止接收工具调用，并等待自有工作与资源清理完成，再释放共享提供方注册。取消无法撤销已交付的浏览器操作。

## MCP 初始化

MCP 提供方为其加载后创建的每个活动 Agent 初始化一个客户端。现有的串行 `agent/created` 事件等待连接和发现结束后，创建或恢复才完成，排队输入才开始运行。客户端跨轮次归 Session 所有。启动失败或取消会拒绝创建或恢复，并触发客户端清理。

如果附加连接已被占用，本次激活不使用浏览器，但继续运行，后续轮次不会重试。连接释放后，新创建或恢复的激活可以获取它。加载或重新加载提供方不会接管已经活动的 Session；[共享运行时](../../packages/experimental/browser-use-runtime/README.zh.md)拥有这些初始化规则。

## 工具与记录结果

提供方工具使用常规 DSH 执行管线与 Session 日志。提供方拥有自己的工具 schema、结果渲染、图像支持、配置和上游限制；共享服务不添加模型可见内容。Stagehand 的 AI 辅助操作使用其显式配置的原生模型，DSH 保留任务循环。DSH 模型路由、凭据复用、底层推理请求/响应捕获，以及与 Session 用量计量的集成均属暂缓工作；返回的 SDK 数据和元数据仍作为普通工具结果记录。

浏览器 MCP 连接还提供[资源和服务器指令](mcp.zh.md)。发往浏览器服务器的资源调用使用其 Session 队列，并拒绝其他 Session 的请求；服务器指令只会组装到所属 Session 的提示词中。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxbrowseruse--browseruseregistry"></a>

### `ctx.browserUse` — `BrowserUseRegistry`

Owns one optional provider registration in the shared browser-use service.

```ts cordis-catalog
/**
 * Reserve the sole provider slot until the contribution is disposed.
 * A second registration fails even when it repeats the current name. Providers
 * must stop their tools and await owned work before releasing this registration.
 * @param name - provider-owned name used in registration diagnostics.
 * @returns the effect disposer for this exact registration.
 */
register(name: BrowserUseProviderName): () => Promise<void>
```

Source: [`packages/browser-use/browser-use/src/index.ts`](../../packages/browser-use/browser-use/src/index.ts)

<a id="ctxcocanvas--cocanvas"></a>

### `ctx.coCanvas` — `CoCanvas`

Owner of the shared browser and of the user's marks and control.

```ts cordis-catalog
/**
 * Follow the browser and collaboration state.
 * @param signal - Client observation lifetime.
 * @returns the current state, then each change.
 */
@Remote({ mode: 'stream' }) async* follow(signal: AbortSignal): AsyncIterable<CanvasState>

/**
 * Take one utterance of the user: a control word takes effect at once, a question goes to the side
 * model, and anything else goes to the agent as an instruction. A mark made while speaking is
 * recorded first, so "this one" has something to refer to.
 * @param input - the recording or its text, and the mark made while speaking.
 * @param signal - Client cancellation.
 * @returns what was heard and what was done.
 * @throws RemoteError when a recording is sent and no speech recognition service is mounted.
 */
@Remote async voice(input: VoiceInput, signal: AbortSignal): Promise<VoiceOutcome>

/**
 * Tell the Host the title of the window that shows this tab, so the user's clicks in it are not taken for a demonstration.
 * @param title - the document's title.
 */
@Remote present(title: string): void

/**
 * Keep what the user did during the latest takeover as a routine that can be run again.
 * @param name - what the user calls it.
 * @returns the saved routine.
 * @throws RemoteError when the user did nothing that was recorded.
 */
@Remote async saveRoutine(name: string): Promise<CanvasRoutine>

/**
 * Forget a saved routine.
 * @param id - the routine.
 */
@Remote async deleteRoutine(id: string): Promise<void>

/**
 * Run a saved routine. One whose every step was done on a page is replayed there exactly, without a
 * model; any other, or with `agent`, is given to the agent to repeat.
 * @param id - the routine.
 * @param mode - `agent` to have the agent repeat it even when it could be replayed.
 * @throws RemoteError when the routine is not saved, one is already being replayed, or no conversation exists for the agent to run it in.
 */
@Remote runRoutine(id: string, mode?: 'replay' | 'agent'): void

/** Stop the routine being replayed; what it did so far stays done. */
@Remote stopRoutine(): void

/** Go on with a replay that stopped for the user to fill in a password. */
@Remote continueRoutine(): void

/**
 * Choose whether hands-free listening needs the agent to be addressed.
 * @param on - true to act only on utterances that begin with a word such as "agent".
 */
@Remote async setWakeWord(on: boolean): Promise<void>

/**
 * Remove something the agent pointed out.
 * @param id - the pointer.
 */
@Remote dismissPointer(id: string): void

/**
 * Decide a held action: run it, run it and remember the application, or decline it.
 * @param id - the confirmation being answered.
 * @param decision - the user's decision.
 */
@Remote decide(id: string, decision: CanvasDecision): void

/**
 * Withdraw an application the user allowed; the agent's next action on it asks again.
 * @param app - the application's name as listed.
 */
@Remote async revokeApp(app: string): Promise<void>

/**
 * Strike a step out of the agent's plan, restore it, or write on it. The agent is told at its next step.
 * @param index - 0-based step.
 * @param removed - whether the step is struck out.
 * @param note - what the user writes on the step; empty clears it.
 * @throws RemoteError when the plan has no such step.
 */
@Remote editPlan(index: number, removed: boolean, note: string): void

/**
 * Stream JPEG frames of the active page.
 * @param signal - Client observation lifetime.
 * @returns frames; slow readers receive only the newest. While the agent is paused the stream
 * holds its last frame, so the user marks a still view.
 */
@Remote({ mode: 'stream' }) frames(signal: AbortSignal): AsyncIterable<CanvasFrame>

/**
 * Stream JPEG frames of the primary display.
 * @param signal - Client observation lifetime.
 * @returns frames sized in screen points, one per configured interval. While the agent is paused
 * no screenshot is taken, so the last frame stays on screen and desktop marks are cropped from it.
 * @throws RemoteError when the desktop surface is disabled.
 */
@Remote({ mode: 'stream' }) desktopFrames(signal: AbortSignal): AsyncIterable<CanvasFrame>

/**
 * Ask a light model about the screen without stopping the agent. On the live view the draft marks
 * are the subject, and the agent never receives them as instructions; on a recorded step, the marks
 * drawn on that step's frame are. The question and answer are then left for the agent at its next
 * step, without waking it or asking it to reply.
 * @param question - the user's question.
 * @param step - recorded step the marks were drawn on; omitted for the live view.
 * @param marks - marks on that step's frame, in its coordinates.
 * @returns the answer's id; its text arrives through `follow`.
 */
@Remote async ask(question: string, step?: string, marks?: readonly MarkInput[]): Promise<string>

/**
 * List the models that can answer side questions: every model of every provider with credentials.
 * @returns models, image-capable ones first.
 */
@Remote async askModels(): Promise<ModelChoice[]>

/**
 * Choose the model that answers side questions and summarizes the task brief.
 * @param choice - the model, as listed by `askModels`.
 */
@Remote async setAskModel(choice: ModelChoice): Promise<void>

/**
 * Pause the agent while a side question is answered, or let it keep working.
 * @param on - pause while answering.
 */
@Remote async setPauseOnAsk(on: boolean): Promise<void>

/**
 * Correct the task brief's goal; an empty goal returns to following the user's requests.
 * @param goal - the goal as the user wants it understood.
 */
@Remote editGoal(goal: string): void

/**
 * The screen after one recorded step.
 * @param step - step id.
 * @returns the frame.
 * @throws RemoteError when the step is no longer kept.
 */
@Remote async stepFrame(step: string): Promise<CanvasFrame>

/**
 * Send the agent back to an earlier step: its next browser or desktop action is refused, and it
 * receives the step's screen with the user's marks, the actions it took since, and the request to
 * return to that state before continuing. The agent resumes if it was paused.
 * @param step - step id.
 * @param marks - marks on that step's frame, in its coordinates.
 * @param note - what went wrong, in the user's words.
 * @throws RemoteError when the step is gone or no agent has acted yet.
 */
@Remote async rewind(step: string, marks: readonly MarkInput[], note: string): Promise<void>

/**
 * Mark the real screen: after a delay, show a frozen screenshot full screen and collect marks on it.
 * @param delayMs - time to bring the screen to mark to the front.
 * @param locale - language of the marker's toolbar, the panel's own.
 * @param defaultQuestion - question asked when the user asks without writing a note, in that language.
 * @param hold - keep sent marks as drafts instead of delivering them: the user's spoken words follow through `voice` and take them along.
 * @returns what the user chose and how many marks were recorded.
 * @throws RemoteError when the desktop surface is disabled.
 */
@Remote async markScreen(delayMs: number, locale?: string, defaultQuestion?: string, hold?: boolean): Promise<ScreenMarkOutcome>

/**
 * Record one mark as a draft, grounded to the element or window under its focus point. A draft
 * reaches the agent only once the user sends it; asking about it never does.
 * @param input - shape, rectangle in page CSS pixels or screen points, optional note.
 * @returns the recorded mark.
 */
@Remote mark(input: MarkInput): Promise<CanvasMark>

/**
 * Withdraw a draft or an undelivered mark.
 * @param id - mark id.
 */
@Remote removeMark(id: string): void

/**
 * Send the draft marks to the agent as instructions. A working agent receives them with its next
 * tool result, and an action it chose before them is refused; an idle agent takes no next step, so
 * the marks start a turn instead.
 * @param note - the user's instruction, attached to the last draft.
 */
@Remote async send(note?: string): Promise<void>

/**
 * Give the browser to the agent, pause it, or take it.
 * @param control - new holder.
 */
@Remote setControl(control: CanvasControl): void

/**
 * Replay the user's input on the shared browser.
 * @param input - click, scroll, text, or key press.
 * @throws RemoteError unless the user holds control.
 */
@Remote async input(input: CanvasInput): Promise<void>

/**
 * Answer the open question with the marks drawn so far.
 * @param questionId - the question being answered.
 */
@Remote answer(questionId: string): void
```

Source: [`packages/experimental/co-canvas/src/index.ts`](../../packages/experimental/co-canvas/src/index.ts)
<!-- END GENERATED cordis-surface -->
