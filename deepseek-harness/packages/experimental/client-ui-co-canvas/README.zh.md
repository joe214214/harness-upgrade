---
description: "协同画布网页标签页：在右侧边栏实时显示共享浏览器和桌面，提供标注、任务背景、由轻量模型回答的提问、可回溯的步骤记录，以及暂停、接管和交还控制，供在网页客户端启用协同画布的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-co-canvas

[English](README.md) | 中文

## 概述

这个可选的浏览器插件在右侧边栏添加一个“协同画布”标签页：实时显示 [co-canvas](../co-canvas/README.zh.md) 的共享浏览器，Host 开启后也显示桌面，上方是“任务背景”卡片。画框、箭头或点来标注；标注先是草稿，直到**问一下**把关于它们的问题交给在“问答”区选择的轻量模型，或**发给 Agent** 连同输入框里的文字作为指令发给 agent。“步骤记录”列出 agent 的每步操作；选中一步会暂停 agent 并显示当时的画面，可以在上面标注、提问，或用**从这里错了**让 agent 回到这一步。“暂停”会定格画面；“接管”把控制交给用户，直到点击“交还给 agent”。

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

按 [co-canvas 配置](../co-canvas/README.zh.md#use-this-package)与 co-canvas Host 服务一起挂载，然后在 Session 中打开右侧边栏并选择“协同画布”。本插件没有配置项。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

浏览器入口挂载生成的 `coCanvas` Remote，并注册标签页类型、主体和标题。状态流和画面流在有标签页订阅时打开，最后一个标签页卸载后关闭，因此关闭的标签页不消耗画面。指针位置在发送前从显示的画面换算为页面 CSS 像素，桌面上换算为屏幕点；每个画面只在显示时传输帧。画在步骤记录某一步上的标注留在标签页中，直到随提问或回溯一起发出；选中一步时只获取一次它的画面。模型列表在第一次打开模型菜单时加载。“说话”把麦克风里的一句话录成 16 kHz 单声道 WAV，连同期间画的标记一起发出；在标签页里按住空格键效果相同，鼠标可以同时指。回车和 Esc 用来决定等待中的操作。**免按键**让麦克风一直开着，按相对环境噪声的响度把语音切成一句一句；**播报**用浏览器的语音合成读出确认、提问、旁路回答和 agent 指出的内容，播报期间不收听。开着**唤醒词**时，免按键会显示它忽略了什么以及原因；进度回答和 agent 的回复会被朗读，用户开口说话会打断电脑的声音。聊天里等待中的权限询问会显示在标签页和悬浮窗里。能原样回放的流程会标明；**运行**回放它并显示进度，带“停止”，遇到密码时带“继续”；**让 agent 做**则改由 agent 重做。**悬浮**打开一个 Document Picture-in-Picture 窗口，浏览器让它保持在所有窗口之上，里面有状态、等待中的操作、说话、暂停和接管；只有提供该 API 的浏览器才有。**边指边说**在 Host 显示定格画面期间录音，然后把标注和话一起发出。源码：[`src/client/useVoice.ts`](src/client/useVoice.ts)、[`src/client/Hud.tsx`](src/client/Hud.tsx)。源码：[`src/client/index.ts`](src/client/index.ts)、[`src/client/CanvasBody.tsx`](src/client/CanvasBody.tsx)、[`src/client/Brief.tsx`](src/client/Brief.tsx)、[`src/client/StepStrip.tsx`](src/client/StepStrip.tsx)、[`src/client/Answers.tsx`](src/client/Answers.tsx)。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [co-canvas](../co-canvas/README.zh.md) — Host 服务、标注定位，以及 agent 收到的内容。
- [ui-sidebar-right](../../client/ui-sidebar-right/README.zh.md) — 承载标签页的侧边栏。

-----

<a id="model-experience"></a>
## 模型体验

间接经由 [co-canvas 服务](../co-canvas/README.zh.md#model-experience)，它负责这里发送的标注最终送达 agent 的内容。

#### KV Cache 影响

没有直接影响。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅限网页端** — 桌面客户端不加载此标签页。
- **只转发部分指针与键盘操作** — 接管时转发点击、滚轮、可打印按键和常用导航键；拖拽、悬停和修饰键快捷键不转发。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
