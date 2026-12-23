---
description: "实验性协同画布：用户实时查看、标注、提问、回溯并接管 agent 正在使用的共享浏览器和桌面；标注定位到页面元素或桌面窗口，提问由轻量模型回答，agent 的每步操作记录在步骤记录上，供组合人机协同浏览器与桌面操作的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-co-canvas

[English](README.md) | 中文

## 概述

`dsh-co-canvas` 让用户在共享浏览器中与 agent 协作；开启 `desktop` 后也可以在桌面上协作：实时查看、标注、暂停 agent 或接管操作。标注定位到下方的元素或窗口；用户发出后，随 agent 的下一个工具结果送达。**问一下**把关于标注的问题交给轻量模型，它根据 agent 工作时记录的任务背景，几秒内作答；agent 继续工作，并以知会的形式收到回答。步骤记录保存每次操作后的画面，用户可以让 agent 回到任意一步。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

与协同画布标签页，以及一个以 attach 模式指向 `debugPort` 的 browser-use 提供方一起挂载。协同画布条目要放在浏览器提供方之前，这样 Session 连接时浏览器已经在运行。

```yaml
- insert:
    - id: co-canvas
      name: '@deepseek-ai/dsh-co-canvas'
      config:
        channel: msedge
    - id: ui-co-canvas
      name: '@deepseek-ai/dsh-client-ui-co-canvas'
    - id: browser-use
      name: '@deepseek-ai/dsh-browser-use'
    - id: browser-use-playwright-mcp
      name: '@deepseek-ai/dsh-experimental-browser-use-playwright-mcp'
      config:
        mode: attach
        endpoint: 'http://127.0.0.1:9333'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `debugPort` | `9333` | agent 的浏览器工具连接的 CDP 端口 |
| `headless` | `true` | 不显示窗口运行；标签页都会显示页面 |
| `executablePath` | — | Chromium 可执行文件；优先于 `channel` |
| `channel` | — | 已安装的浏览器通道，例如 `chrome` 或 `msedge` |
| `userDataDir` | `<tmpdir>/dsh-co-canvas-profile` | 浏览器配置目录 |
| `startUrl` | `about:blank` | 启动时打开的页面 |
| `viewportWidth`、`viewportHeight` | `1280`、`800` | 视口大小（CSS 像素） |
| `frameQuality` | `60` | 实时画面的 JPEG 质量 |
| `pageToolbar` | `true` | 向浏览器窗口的每个页面注入标注工具栏 |
| `gatedTools` | `(^\|__)browser_` | 匹配 agent 浏览器工具名称的正则表达式，带或不带 MCP 前缀均可；用户持有控制权时匹配的调用会等待 |
| `maxMarksPerMessage` | `10` | 一次送达最多列出的标注数；更早的只给出数量 |
| `maxCropsPerMessage` | `3` | 支持图片的路由上每次送达最多附带的截图数；`0` 表示不附带 |
| `cropMargin` | `120` | 截图在标注四周保留的像素 |
| `askTimeoutMs` | `300000` | `ask_user_to_mark` 的等待时限 |
| `desktop` | `false` | 把主显示器作为第二个画面；与 computer use 提供方一起挂载，例如 [Cua Driver native](../computer-use-cua-driver-native/README.zh.md) |
| `desktopFrameIntervalMs` | `1000` | 两帧桌面实时画面之间的间隔 |
| `desktopMaxFrameEdge` | `1600` | 桌面实时画面最长边的像素数 |
| `gatedDesktopTools` | Cua Driver 的操作类工具 | 匹配 agent 桌面操作工具名称的正则表达式；与 `gatedTools` 一样，用户持有控制权时匹配的调用会等待 |
| `hiddenTools` | 空 | 匹配要对每个 agent 隐藏的全局工具的正则表达式，通过工具注册表的按 agent 限制实现，例如与共享浏览器重复的 computer use 工具；为空则不隐藏 |
| `ignoredWindows` | Windows 上不可见的覆盖窗口 | 匹配不会被当作标注或操作目标的窗口的正则表达式，按标题或应用名匹配，例如覆盖整个屏幕的 NVIDIA 覆盖层；为空则不忽略 |
| `dataDir` | `~/.dsh-co-canvas` | 步骤记录画面和标签页设置 |
| `askProvider` | 空 | 回答提问的模型的提供方；为空时使用第一个有 API 密钥且提供该模型的提供方 |
| `askModel` | `deepseek-flash` | 回答提问并整理任务背景的模型，用户在标签页中另选之前使用它 |
| `askMaxTokens` | `600` | 一次回答的输出上限 |
| `sideTimeoutMs` | `60000` | 一次回答的时限 |
| `historyMaxSteps` | `300` | 步骤记录最多保留的步数；更早的画面会被删除 |
| `historySettleMs` | `400` | 操作后等待多久再记录画面 |
| `confirmRisky` | `watched` | 把可能无法撤销的操作挂起，等用户决定：`watched` 仅在有人打开标签页时，`always` 始终，`off` 关闭 |
| `appAccess` | `ask` | `ask`：对用户尚未允许的应用的桌面操作会等待用户；`allow`：允许所有应用 |
| `blockedApps` | 终端与 shell | agent 永远不能操作或启动的应用名正则，按小写匹配 |
| `briefEverySteps` | `4` | 每隔多少次操作刷新一次任务背景摘要 |

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

### 一个浏览器，两个控制方

服务启动一个带远程调试端口的持久 Chromium 上下文。agent 的浏览器工具连接这个端口；服务在同一上下文上保留自己的 Playwright 句柄。活动页是最近打开且仍未关闭的页面，因此实时画面会跟随 agent 打开的标签页。调试端口已被占用时（例如被另一个 DeepSeek Harness 窗口占用），启动会立即失败并说明原因，而不是等到浏览器的启动超时。

### 实时画面

`frames` 从活动页的 CDP screencast 推送 JPEG 画面，活动页变化时重新连接。读取较慢时只收到最新一帧。`follow` 推送 URL、标题、控制方、待回答的问题和未送达的标注。

### 页面内工具栏

开启 `pageToolbar` 时，每个顶层文档都会出现一个小工具栏：附言输入框、“标注”和“暂停/继续”按钮，以及 agent 待回答的问题和发送标注的按钮。它运行在隔离环境中；它上报所用的 binding 只存在于该环境，因此页面自身的脚本无法发送标注，而且它只接受可信（用户产生的）事件。它的宿主元素带有 `aria-hidden`，页面的无障碍快照不包含它。`document.open()` 会清除文档中的所有监听器，因此宿主一旦离开文档，工具栏就会整体重建。

### 标注定位

标注的焦点是框的中心、箭头的末端或点本身。`DOM.getNodeForLocation` 找到该处的节点；在节点上执行的函数返回它的标签、文字、角色、标签名、CSS 选择器，以及它在同标签同文字元素中的位置。期间工具栏会被隐藏。同时截取标注周围 `cropMargin` 像素的 PNG，并在图上画出标注，之后页面跳转也不会改变用户标注的内容。

### 送达与控制权

画出的标注先是草稿：用户用 `send` 发出之前，agent 看不到它；发出时，用户写的文字附在最后一个草稿上；agent 空闲时不会有下一步，所以发给它的标注会开启一个新回合。针对草稿提问会用掉这些草稿而不发出，因此用户还在输入问题时，问题不会变成指令。`tools/post-execute` 监听器把已发出的标注，以及上次送达后的控制权交还，作为一条附加用户消息附在 agent 下一次工具调用的结果上；agent 循环会将它与结果一起记录。`tools/pre-execute` 监听器在控制权回到 agent 之前，挂起名称匹配 `gatedTools` 或 `gatedDesktopTools` 的调用；如果 agent 选定这样的调用之后用户标注了画面或亲自操作过，该调用不会执行，而是带着标注被拒绝，因此过时的操作不会作用到页面上；如果用户只是暂停后继续，调用照常执行，交还说明随其结果送达。如果浏览器启动失败，监听器会带着启动错误拒绝这些调用，该错误同时输出到控制台并显示在协同画布标签页中。用户输入经 Playwright 重放，只有用户持有控制权时才被接受。agent 暂停期间，`frames` 和 `desktopFrames` 停止读取画面来源，画面停在最后一帧，用户在静止的画面上标注；这期间不截取桌面，桌面标注的截图取自这一帧。点“继续”或“接管”后恢复实时画面。

### 桌面画面

开启 `desktop` 后，服务会打开自己的同进程 Cua Driver 运行时，与 computer use 提供方的运行时互不影响。`desktopFrames` 以 `get_desktop_state` 截图生成 JPEG 实时画面，尺寸以屏幕点为单位，并用 sharp 缩放到 `desktopMaxFrameEdge`。桌面标注用 `list_windows` 定位：包含焦点的最前面的可见窗口给出标题、应用、pid 和窗口 id；截图取自标注时所用的那张屏幕截图。**在屏幕上框选**会等几秒、截一张屏，再在全屏浏览器窗口中显示它和一个工具栏；用户画出标注并附上说明，然后选择发送、问一下或取消。即使共享浏览器以无窗口方式运行，这个标注窗口也总会显示出来。网页标签页不能在桌面上重放输入：用户接管时直接使用真实的鼠标和键盘，agent 等待。

### 任务背景

任务背景记录目标、agent 最近一次操作所在的应用、窗口和页面，以及一行进展摘要。目标最初取自用户的请求；位置取自每一步记录（操作指定的窗口，否则是最前面的窗口，通过 `list_windows` 获取；浏览器中则是页面标题和网址）。每 `briefEverySteps` 次操作、每次收到新请求后，以及 agent 一轮结束时（带上它的最终回复），回答提问的模型会在 agent 的执行路径之外，根据最近三条请求和十二次操作重写目标和进展。面板会显示 agent 这一轮是否仍在运行。用户在标签页中修改的目标会一直保留，直到清空。

### 提问

`ask` 取用草稿标注（之后 agent 也不会收到它们），或取用户画在某个步骤记录步骤画面上的标注，向回答提问的模型发一次请求：任务背景、最近八次操作、每个标注的描述，以及在能识图的模型上附带标注的截图（没有标注时，附 agent 最近一次桌面操作所在的窗口，或浏览器页面），推理强度取该模型最低的一档。回答以流式显示在标签页中。除非用户开启了“问的时候暂停 Agent”，agent 会继续工作。回答完成后，这组问答被放进 agent 的收件箱，在它下一个步骤时送达，不会唤醒它；这条用户消息会告诉 agent 不必回答。模型在标签页中从所有有 API 密钥的提供方的全部模型里选择，和暂停选项一起保存在 `dataDir`。

### 步骤记录与回溯

`tools/post-execute` 监听器记录顶层 agent 的每个受控调用：等 `historySettleMs` 后，保存浏览器页面或桌面的 JPEG、工具名、一行参数，以及所在的窗口或页面。记录在模型思考期间进行；下一个受控调用会等它完成，因此每一帧都是该操作留下的画面。参数中提到提交、支付、下单、发送、删除、确认或预订，或按下 Enter 的操作，会被标为可能无法撤销。画面保存在 `dataDir/step history` 下，服务启动时清空。在标签页中选中一步会暂停 agent 并显示那一帧。`rewind` 拒绝 agent 的下一个受控调用一次，并向它的 Session 发出一条消息：那一步、用户的标注和说明、之后做过的操作，以及先回到那个状态再继续的要求；agent 随即继续运行。系统不会自动撤销任何操作。

### 由用户做的决定

在控制权和过期动作检查之后，`tools/pre-execute` 监听器可以把顶层 agent 的一次调用挂起，等用户决定。桌面操作通过参数或它所针对的窗口确定应用。匹配 `blockedApps` 的应用直接拒绝：终端与 shell，因为桌面操作可以借它们在 shell 工具的沙箱之外执行命令。其他尚未允许的应用会询问一次；**允许**持续到 Host 停止，**始终允许**随标签页设置保存，标签页列出已允许的应用并可逐个撤回。结束一个应用的调用总是被挂起，因为可能丢失未保存的内容；同一应用名称的两种写法（如 `libreoffice-calc` 和 `LibreOffice Calc`）算作一个。会合成鼠标键盘输入或重排窗口的 shell 命令（`xdotool`、`ydotool`、`wmctrl -c`、AppleScript 的 System Events、SendKeys、`pyautogui` 等）对所有 agent 一律拒绝，因为它绕开上面的一切直达屏幕；只读取屏幕状态的命令照常执行。工具名或参数读起来不可撤销的操作（与标记步骤相同的词匹配）同样会被挂起；标签页会在它将要落下的位置画框：浏览器操作用选择器或快照引用指明的元素周围，或桌面操作指明的坐标周围。用户可以允许、拒绝，或标出别处并发送标注，后者会像拒绝过期动作一样带着标注拒绝该操作。无人回答的操作在 `askTimeoutMs` 后被拒绝。`confirmRisky: watched` 时，没有客户端跟随状态就不会因不可撤销而挂起，所以无界面运行不会空等；无人可问的应用则直接拒绝。

`share_plan` 把 agent 的步骤显示在标签页里。划掉某一步或在上面批注，会在 agent 的下一步把改动后的计划发给它；agent 再次分享计划时，被划掉的步骤保持划掉。用户看过的计划不构成任何授权：确认仍然生效。`zoom_screen` 返回页面某一区域的两倍放大图，或桌面该区域的截图分辨率图像；在不支持图片输入的路由上，它把 PNG 保存到 `dataDir` 下并返回路径。每个客户端跟随的状态都带有 `attention`，即等待用户、失败、暂停、进行中里最紧急的一个，标签页标题用一个点显示它。

### 说话、示范与被指给看

`voice` 接收标签页里的一句话：一段录音（经 `ctx.speechToText` 转写）或文本。[`src/voice.ts`](src/voice.ts) 不调用模型就完成分流。整句只有控制词（暂停、继续、我来、交还，中英文皆可）时立即生效。有操作在等待决定时，“好”和“不要”就是决定，其他时候它们只是普通词。问句交给旁路模型。其余内容以 `<user_voice>` 送达 agent。说话时在实时画面上画的标记属于这句话：它像任何标记一样被定位到元素，话语成为它的说明，所以“改成点这个”指向一个确定的元素。桌面画面走同一条路径。免按键时，开着的麦克风会听到房间里所有人，所以在默认开启唤醒词的情况下，只有以称呼 agent 开头的话（“agent”“assistant”“助手”）才算指令、问题或流程；控制词谁说都生效，因为它们只会停下或回答，不会启动任何事。“现在做到哪了”这类问题直接用任务摘要回答，不调用模型。用户的语言会作为提示传给识别。agent 做完时，它的回复会去掉标记保留下来用于朗读；电脑说话时用户可以直接打断。没有语音识别服务时，录音以 `co-canvas/no-speech` 失败，文本仍然可用。

用户接管、agent 暂停或 agent 空闲期间，页内脚本上报用户自己的可信点击、填写的字段和回车：角色、可见标签和值。密码框只上报“已填写”，从不上报它的值，页面里如此，Host 的解析器里再过滤一次。下一次 `<user_marks>` 投递会列出这些操作，所以接管结束后 agent 知道用户是怎么做的。在桌面上，只有用户接管期间才观察他们自己的输入，Linux 上通过 X 服务器的原始输入事件（[`src/input-watch.ts`](src/input-watch.ts)）：每次点击都报告落入的窗口、相对窗口左上角的位置，以及该处的截图；快捷键和非文字按键报告名称；打的字只计数、从不读取，因为无法区分密码框和其他输入框。显示本标签页的窗口（通过 `present` 上报标题）里的点击不计入。无法观察输入的系统上，只记录切到前台的窗口。`recordDesktop` 可关闭。

`show_user` 是反方向：agent 在实时画面上框出一个元素或区域并附一行文字，告诉用户某样东西在哪里，或该在哪里亲自操作。它不改变屏幕上的任何东西；标签页保留最近五条，用户可逐条关闭。

### 免按键、悬浮窗与流程

用户伸手进 agent 的浏览器时，agent 会让开。agent 持有控制权期间，页内脚本上报页面上第一次可信的鼠标按下、按键或滚轮；除非 agent 自己的浏览器工具正在运行或在 0.7 秒内刚返回（那是 agent 自己的输入），Host 就暂停 agent（`yieldOnInput`）。用户随后的操作按上文记录，继续时告诉 agent 用户操作过页面。桌面操作以后台方式投递到目标窗口，不移动真实指针，所以用户在桌面上动鼠标不会暂停任何东西。

浏览器工具通常用更早结果里页面快照的引用（如 `e12`）指明目标。[`src/refs.ts`](src/refs.ts) 从 agent 收到的每份快照里读出角色、可访问名称以及它在同名元素中的位置，被挂起的操作或 `show_user` 调用的框就按角色和名称重新找到。页面上同类元素的数量已经变化、元素没有名称、或元素在 frame 内时不画框：确认框上画错位置会误导用户。针对屏幕坐标或整个桌面的桌面操作，归到坐标所在的窗口；没有给坐标时归到最前面的窗口，所以应用许可和终端禁令同样适用。

`saveRoutine` 把用户最近一次接管期间做的事连同起始页面，以一个名字保存在标签页的设置文件里。如果每一步都是在共享浏览器的页面上做的，流程还会保存“如何重新找到每个元素”，由页内脚本在动作发生的那一刻读取：从最近的带 id 的祖先开始的路径、元素上的文字，以及它在同标签同文字元素中的位置。这样的流程由 Host 自己回放，不经过模型（[`src/replay.ts`](src/replay.ts)）：打开录制开始时的页面，先按路径找元素——前提是路径仍然只指向一个文字相同的元素——否则按标签和文字、在数量相同的同类元素中取相同位置，然后按录制的方式点击、填写或按键。回放期间 agent 暂停，实时画面继续跟随页面。可能无法撤销的步骤会像其他同类操作一样等用户决定，并在元素上画框。密码从不保存，所以回放到密码处停下，把页面交给用户，用户点继续后再往下。无法确定地区分的元素会结束回放，剩余步骤连同已完成的部分以 `<user_routine>` 交给 agent。带 `agent` 的 `runRoutine`、含桌面步骤的流程，或回放功能出现之前保存的流程，会描述给 agent，由它按“元素是什么”去找并重做。两种方式都可以用说“运行”加名字来启动。通过实时画面输入的按键逐个依次回放，所以快速打字不会乱序。

`markScreen` 把显示器截图全屏定格。定格画面现在带有标签页里显示的内容：等待中的操作及**允许**、**拒绝**，桌面操作落点处的虚线框，以及 agent 指出的位置。带 `hold` 时，发送的标注保持为草稿；随后 `voice` 把它们和期间说的话一起投递，标签页的**边指边说**就是这样在任何应用上工作的。回车发送，Esc 取消。

### 真实输入与需要它的应用

在 LibreOffice 上的测试暴露了 computer-use 运行时自己不会说的三件事：它向这类窗口打字会报告成功却什么也没输入；读取窗口的辅助功能树要约 25 秒；两者都可能让应用空转、不再响应任何输入。agent 自己找到的出路是 shell 里的 `xdotool`——它确实有效，而本包的任何检查都看不到它。

`desktop_input` 就是把这条路变成看得见的。它通过 X 服务器的测试扩展发送指针和按键事件，和用户自己的设备一样（[`src/screen-input.ts`](src/screen-input.ts)），每次调用都和其他桌面操作一样对待：用户接管时等待，对终端拒绝，首次操作某应用前询问，可能无法撤销时挂起，并记录为一步。它只在能工作的地方注册：桌面画面开启、有 X 显示、有 `xdotool`。输入的文字可以带制表符和换行，所以一张表是一次调用；换行会按下回车，因此会询问。在桌面上，同一个应用里的回车每次请求只问一次，因为表格每行都有一个。输入的内容只是内容：单元格里写着 “Book” 或 “order” 不会挂起任何东西。

按键发给当前拥有键盘的窗口，而用户在标签页里回答确认时，键盘就到了标签页。所以打字和按键发出前，会先把键盘交还给 agent 上一次用本工具点击的窗口，并按该窗口所属的应用判断。任何指向“显示本标签页的窗口”的桌面操作，不论是真实输入还是经运行时，一律拒绝：那是用户允许和拒绝的地方。

逐步计时这三个测试任务后可以看到桌面任务的时间花在哪：几乎不在工具上，几乎全在模型的每一步上，每步两到三秒。所以这个工具的设计目标是少走步。它的结果里带有最前面窗口的画面，不必在每个动作后再调一次截图。`then` 让一次调用在动作之后连着执行一串键盘操作：一个快捷键、它打开的对话框里要填的文字、Tab、回车。输入文字里的换行和制表符按实际的键按下，因为当作字符输入时很多应用会丢掉它们，agent 因此不得不逐行重打。默认的 `inputTools: real` 下，在提供真实输入的地方，运行时自己的指针和键盘工具会从所有 agent 中收起，没有 agent 会走上一条输入落不了地的路；`both` 保留它们，用于向后台窗口投递，那样不占用用户的指针。同样的计时还显示 agent 为聊天里一个没人看到的权限询问等了五分钟：现在会观察 `approval/request`，标签页、标题和悬浮窗都会说明对话在等用户。

在提供 `desktop_input` 的地方，运行时对匹配 `realInputApps` 的应用（默认 LibreOffice）的打字、按键、菜单和辅助功能树调用会被拒绝，并指向本工具，agent 就不必花头几分钟自己摸索。不带树的窗口状态只是截图，照常放行。

### 子 agent

标注、提问的回答、回溯和步骤记录都属于用户看到的那段对话：最近一次运行工具或收到用户消息的顶层 agent；如果没有，则是最近加载的顶层对话。子 agent 的浏览器和桌面操作在用户掌控时同样等待，但它的工具结果不携带标注，也不会记录到步骤记录上。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务、配置、Remote 方法、工具钩子、`ask_user_to_mark` |
| [`src/browser.ts`](src/browser.ts) | 浏览器启动、活动页、screencast、工具栏接线、命中测试、截图、输入 |
| [`src/overlay.ts`](src/overlay.ts) | 页面内工具栏及其消息 |
| [`src/marks.ts`](src/marks.ts) | 面向模型的标注文字 |
| [`src/desktop.ts`](src/desktop.ts) | 桌面截图、实时画面、窗口定位、截图裁剪 |
| [`src/screen-marker.ts`](src/screen-marker.ts) | 在冻结的屏幕截图上全屏标注 |
| [`src/brief.ts`](src/brief.ts) | 任务背景及其摘要请求 |
| [`src/sidecar.ts`](src/sidecar.ts) | 回答提问的模型选择与请求 |
| [`src/history.ts`](src/history.ts) | 步骤记录步骤、画面、截图，以及不可撤销操作的判断 |
| [`src/voice.ts`](src/voice.ts) | 话语分流、`<user_voice>` 文本、用户亲自操作的清单，以及流程 |
| [`src/screen-input.ts`](src/screen-input.ts) | 通过 `xdotool` 发送真实指针和按键事件，以及把键盘交给某个窗口 |
| [`src/input-watch.ts`](src/input-watch.ts) | 用户自己的桌面输入：把 X 原始事件变成点击、按键名称和打字数量 |
| [`src/replay.ts`](src/replay.ts) | 重新找到录制的元素、执行一个录制的动作，以及交接文本 |
| [`src/refs.ts`](src/refs.ts) | 快照引用：每个被引用元素的角色、名称和位置 |
| [`src/oversight.ts`](src/oversight.ts) | 应用名、被禁止的应用、计划改动、标签页的一眼状态，以及拒绝文本 |
| [`src/types.ts`](src/types.ts) | 与网页标签页共享的类型 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [client-ui-co-canvas](../client-ui-co-canvas/README.zh.md) — 显示浏览器并发送标注的网页标签页。
- [browser-use-playwright-mcp](../browser-use-playwright-mcp/README.zh.md) — agent 的浏览器工具，以 attach 模式运行。
- [tools](../../core/tools/README.zh.md) — 用于控制权与送达的 `tools/pre-execute` 和 `tools/post-execute` 事件。

-----

<a id="model-experience"></a>
## 模型体验

### 系统提示指引

#### 模型看到什么

系统提示中的一段话，仅在 `ask_user_to_mark` 对调用作用域可见时出现。

##### 指引原文

```markdown
The user watches your browser and desktop live and can mark things on them. Their marks arrive in <user_marks> after a tool result or as a message; they take priority over your plan. While the user holds control, your browser and desktop actions wait until it is handed back; an action chosen before the user's latest input is not run. The user may go back to an earlier step and mark what went wrong (<user_rewind>). Questions the user asks a separate assistant about the screen arrive as <user_side_question> for your information; do not answer them. Before a browser or desktop task of several steps, show the user your plan with share_plan; their changes arrive as <user_plan_edit> and are instructions. An action that may not be undoable, and the first action on a desktop application, may wait for the user's decision; when they decline, do not look for another way to do the same thing. To read small text or a dense part of the screen, look closer with zoom_screen. To show the user something on the screen instead of describing where it is, point it out with show_user. What the user says aloud arrives as <user_voice>, and what they did on the screen themselves is listed in <user_marks>; learn from it how they want it done.
```

#### Token 影响

固定且很小，出现在工具可见的每次请求中。

#### KV Cache 影响

工具可见性不变时前缀稳定；它位于被缓存的系统提示中。

### 工具 schema

#### 模型看到什么

模型看到生成的 [`ask_user_to_mark`、`share_plan`、`zoom_screen`、`show_user` 与 `desktop_input` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-co-canvas)：一个必填的 `question` 字符串；一个必填的 `steps` 数组和可选的 `current` 数字；一个必填的 `region` 数组和可选的 `surface`；一个必填的 `text` 字符串和可选的 `target`、`region`、`surface`；一个必填的 `action` 及其所需的坐标、文字、按键或数量，以及可选的 `then` 键盘步骤列表。

#### Token 影响

工具可见的每次请求都有固定的 schema 成本。

#### KV Cache 影响

定义与可见性不变时前缀稳定。

### 工具结果

#### 模型看到什么

`ask_user_to_mark` 返回问题待回答期间画下的标注，格式如下，在支持图片的路由上其后附最多 `maxCropsPerMessage` 张画有标注的截图；用户没有标注时返回一句说明。

#### Token 影响

每个标注约一行，最多 `maxMarksPerMessage` 行，另加每张截图的图片成本。

#### KV Cache 影响

只追加；结果位于可复用的请求前缀之后。

### 被挂起与被拒绝的操作

#### 模型看到什么

被挂起的调用在用户决定之前不返回；被允许后返回它平常的结果。被拒绝的调用、对被禁止应用的桌面操作，以及对无人可问的应用的操作，都以固定文本失败；最后一种会指出应用名。计划改动在下一步作为用户角色消息到达。

##### 拒绝操作原文

```markdown
This action was not run: the user was shown what it would do and declined it. Do not repeat it; ask what they want instead.
```

##### 被禁止应用原文

```markdown
This action was not run: the user does not let you operate or launch terminals and shells through the desktop. Run commands with your shell tool; if it refuses, tell the user instead of looking for another way to run them.
```

##### 无人可问应用原文

```markdown
This action was not run: the user has not allowed you to operate this application, and nobody is watching the screen to ask. Tell the user which application you need; they can allow it in the co-canvas tab. Application: Numbers.
```

##### Shell 拒绝原文

```markdown
This command was not run: it would move the pointer, press keys or rearrange windows on the user's screen from the shell, where they can neither see what it is aimed at nor stop it. Operate the desktop with the desktop tools, which the user watches; where one of them reports success and the screen does not change, use desktop_input if you have it; if the desktop tools cannot reach the target at all, tell the user what is blocked instead of looking for another way in.
```

##### 自身窗口拒绝原文

```markdown
This action was not run: it is aimed at the window through which the user watches and answers you, which you may not operate. If you meant to type into an application, click inside that application first.
```

##### 真实输入拒绝示例

```markdown
This call was not made: libreoffice-calc ignores this kind of input while the tool reports success, and can stop responding while its accessibility tree is read. Look at it with a screenshot or zoom_screen, and click, type and press keys in it with desktop_input.
```

##### 计划改动示例

```markdown
<user_plan_edit>
The user struck step 3 out of your plan: "Email the customer". Do not carry it out. The user says: "no email yet"
The plan as it stands:
1. Open the orders page
2. Cancel order 48213
3. (struck out) Email the customer — user: "no email yet"
Treat this as an instruction. A plan the user has seen does not approve actions that cannot be undone; those are still confirmed one by one.
</user_plan_edit>
```

#### Token 影响

一次拒绝是一条很短的工具结果。一次计划改动的成本是整份计划一次，最多 30 步、每步 300 个字符。

#### KV Cache 影响

仅追加：每条都落在已缓存的前缀之后，不改变之前的内容。

### 被拒绝的浏览器操作

#### 模型看到什么

在用户最新标注之前、或在用户亲自操作页面之前选定的浏览器调用不会执行而直接失败，原因是下面这句话，后面跟着下文格式的标注。在支持图片的路由上，这些标注的截图会随下一个工具结果送达，并附一行 `<user_marks>` 说明。

##### 原因原文

```markdown
This action was not run: the user acted on the screen after you chose it. Re-plan from their input below.
```

#### Token 影响

只在用户于 agent 选定与调用之间操作时出现：一句话，另加每个标注约一行。

#### KV Cache 影响

只追加；该失败就是这次调用的工具结果。

### 浏览器未启动

#### 模型看到什么

共享浏览器未能启动时，每个受控的浏览器调用都不会执行而直接失败，原因是下面这句话，后面跟着启动错误。

##### 原因原文

```markdown
The shared browser failed to start, so browser tools cannot run. Do not start a browser yourself; tell the user it failed to start and show this error:
```

#### Token 影响

只在启动失败后出现：每次浏览器调用一句话加错误信息。

#### KV Cache 影响

只追加；该失败就是这次调用的工具结果。

### 提问

#### 模型看到什么

回答提问的模型答完后，一条用户消息在收件箱中等待，在 agent 的下一个步骤边界送达；agent 空闲时，排在用户的下一条提问之前，不会开启新回合。

##### 示例消息

```markdown
<user_side_question>
The user asked a separate assistant about the screen while you worked. This is for your information; do not answer it, and change your plan only if it shows you misunderstood the task.
Question: 这班几点到北京？是在哪个网站上？
Mark 1: box at (838, 362), 712×52 on the desktop (screen points): window "飞行网 · 机票查询" of Chromium-browser (pid 17432, window_id 4194307), at (18, 282) inside it
Answer (deepseek-official/deepseek-flash): 标记的 HU7604 航班 21:55 到达北京，价格 ¥640，是在"飞行网"的机票查询页面上看到的。
</user_side_question>
```

#### Token 影响

只在用户提问时出现：问题、每个标注一行，以及回答，均为文字。提问本身是 Session 之外的一次单独模型调用，计入回答提问的模型。

#### KV Cache 影响

只追加；这条消息像普通用户消息一样进入 Session 历史。

### 回到某一步

#### 模型看到什么

一条开启或加入回合的用户消息，在支持图片的路由上附带最多 `maxCropsPerMessage` 张标注截图；agent 已经选定的那个受控调用会被拒绝。

##### 示例消息

```markdown
<user_rewind step="2">
The user went back to step 2 of your work, after you ran click pid=17432 window_id=4194307 element_index=14, and marked where it went wrong.
The screen then: Chromium-browser · 飞行网 · 机票查询.
The user says: "日期错了，我要的是 11月21日，不是 20 日。请从这里重新查。"
What you did after that step, oldest first:
3. scroll direction="down" pid=17432
Return to the state of step 2 before continuing: undo or navigate back where you can. Actions such as submitting, paying, or sending cannot be undone; if you took one, tell the user instead of repeating it.
</user_rewind>
```

##### 被拒绝操作的原文

```markdown
This action was not run: the user went back to an earlier step of your work and marked what went wrong. Their message follows; re-plan from it.
```

#### Token 影响

只在用户回溯时出现：几行说明，之后每个操作一行，以及每张截图的图片开销。

#### KV Cache 影响

只追加。

### 送达的标注

#### 模型看到什么

用户标注页面或交还控制权后，在一个工具结果之后附加一条用户消息。支持图片的路由还会收到最多 `maxCropsPerMessage` 张标注截图。

##### 示例

```markdown
<user_marks>
The user marked the shared browser (coordinates in page CSS pixels). Treat these marks as instructions:
1. box at (508, 233), 59×31 on "Orders" (http://127.0.0.1:8765/orders.html): button "Submit" (2nd of 2 button elements with this text), selector `div:nth-of-type(2) > button` — note: "This one — Plan B"
</user_marks>
```

#### Token 影响

只在用户操作时出现：每个标注约一行，另加每张截图的图片成本。

#### KV Cache 影响

只追加；消息跟在它所附着的工具结果之后。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **每个 Host 一个共享浏览器** — 连接的所有 Session 使用同一个浏览器，同一时间只能有一个待回答的问题。
- **标注不在 Session 之外保存** — Host 重启时未送达的标注会丢失，步骤记录从空开始。
- **回溯不会撤销操作** — agent 会被告知之前的状态，需要自己回到那里；已提交的表单、付款和发出的消息不会撤回。不可撤销的标记靠工具参数中的词语匹配，可能漏掉没有写明目标的点击。
- **每个 Host 一条步骤记录** — 所有顶层对话的步骤共用一条步骤记录。
- **不可撤销靠词匹配判断** — 工具名或参数里出现提交、支付、发送、删除等词（中英文）时操作被挂起；浏览器操作所指的元素自己在页面上写着这样的词时也会挂起，不管 agent 怎么称呼它。换一种说法的不可撤销操作不会被挂起，无害的操作也可能被挂起。
- **画框需要能找到的目标** — 浏览器工具用 CSS 选择器指明目标，或用快照引用且该元素有名称、在页面上仍可区分时，才画出目标。否则挂起但不画框。
- **“碰了页面”靠时间判断** — agent 自己的工具调用之外，页面上的输入会暂停 agent。工具返回 0.7 秒以后页面仍在响应 agent 的操作并不会产生可信输入，所以不会误暂停；用户恰好在这段时间内按键则要到下一次按键才被察觉。
- **桌面输入只在带 X 的 Linux 上观察** — 需要 `xinput` 和 X 显示。在 Wayland、macOS 和 Windows 上只记录窗口变化。点击靠位置和截图识别，不知道被点的东西叫什么。
- **Shell 规则是模式匹配** — 它按名字认识常见的输入程序和脚本调用。换了名字的输入合成程序，或 agent 自己写的程序，认不出来。
- **真实输入只在带 X 的 Linux 上有** — `desktop_input` 需要 `xdotool` 和 X 显示。在其他系统上，忽略运行时输入的应用无法操作，也没有东西把 agent 引开。
- **复杂应用要一分钟左右** — 在虚拟显示器上用 flash 模型各跑一次，所有询问都及时回答：LibreOffice Calc 里带公式的表格 76 秒、18 步；Writer 里写两行并通过文件对话框保存 60 秒、14 步；gedit 里写三行、查找替换并保存 69 秒、17 步。上述改动之前，gedit 的工作部分是 127 秒、60 步。agent 的 shell 在沙箱里，看不到桌面应用把文件存在哪，所以核对文件要多一次权限询问。
- **真实输入会占用指针** — `inputTools: real` 下 agent 移动的是真实指针、用的是真实键盘，用户不能同时在同一个桌面上工作。
- **中文语音只用合成音测过** — 四句机器合成的普通话，识别对了两句；真人说话是否更准没有测。“助手”会被写成同音的“住手”，这个写法也被当作称呼接受。
- **回放照的是录制，不是意图** — 回放的流程以相同顺序、相同的值做相同的点击和填写。它不会等超过六秒才加载出来的内容，不会适应流程已经改变的页面，遇到第一个无法确定区分的元素就放弃，把其余部分交给 agent。在桌面上做的步骤因为不记录输入的文字，无法回放，交给 agent。
- **免按键会听到所有人** — 麦克风一直开着时，识别到的任何语音都会被执行。可能无法撤销的操作仍然等待决定。
- **应用按名字识别** — 应用是调用所指名称的最后一段路径，或操作落入的窗口所属的应用：它指明的窗口、屏幕坐标下的窗口，或最前面的窗口。落在没有窗口的位置不会询问，改了名的 shell 也认不出来。
- **一次只处理一个决定** — 已有一个决定未处理时，第二个需要决定的调用会被拒绝。
- **浏览器只运行在 Host 上** — 浏览器运行在 Host 机器上，不支持远程执行环境。
- **只处理顶层文档** — 工具栏与命中测试只覆盖主文档，不进入 iframe。
- **截图中可见** — agent 自己的页面截图会在视口角落包含工具栏。

- **桌面：只覆盖主显示器** — 实时画面、标注和全屏标注窗口都只针对主显示器；其他显示器上的窗口不会被定位。
- **桌面：已在 Linux（X11）上验证** — Cua Driver 运行时自带 Windows 和 macOS 二进制，但桌面画面和全屏标注只在 Linux 上做过端到端验证；窗口定位取决于各平台 `list_windows` 的返回。
- **桌面：每个画面一个运行时** — 桌面画面通过自己的 Cua Driver 运行时读取屏幕，与 computer use 提供方的运行时并存。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
