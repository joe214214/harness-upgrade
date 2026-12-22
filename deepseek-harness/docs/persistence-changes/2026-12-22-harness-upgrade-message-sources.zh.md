---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-22-harness-upgrade-message-sources

[English](2026-12-22-harness-upgrade-message-sources.md) | 中文

## 概述

新增四种消息来源类型：dsh-memory-reflect 与 dsh-vision-bridge 供 memory 与 vision-bridge 插件的辅助模型请求使用；仅用于归属的 dsh-co-canvas 与 dsh-agent-bridge 标记携带协同画布标注或转发其他编程 Agent 会话的用户消息。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-22-harness-upgrade-message-sources
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "95355a3f482ff36374a3b8c43529ec5cf5b56608a0abc9b7ccb77b2894b9c8b4"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "e4117b06133a44b04c290a8fd2ebd7decc0c8c94693ab194980b7a840f8d9206"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "e5afa2aac7bdd0ca4bc81efa5dc194fcd4bc6be364ddc4e7b8f1807e7382e5ba"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "96b9ff45e5719eccc42f39f9597bd65fcd2b05ee1fb79620f24a70c4fb8421bd"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

现有变体均未改变，当前读取方仍接受所有已有记录。dsh-memory-reflect 与 dsh-vision-bridge 只标记为辅助请求构造的用户消息（memory 的 reflect 与 ask_image）；两个插件都不会把它们追加到 Session，因此没有任何持久化记录携带它们。dsh-co-canvas 与 dsh-agent-bridge 以 @persistenceAttribution 声明：消息是带文字与图片块的普通用户消息，没有对应插件的读取方原样保留它，任何读取方（包括写入方）都不会为回放、校验或权限读取这个类型。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/multimodal packages/memory/memory packages/experimental/co-canvas packages/experimental/agent-bridge：在 0.3.0-rc.4 上 92 个测试通过，包括经真实工具注册表随下一次工具结果送达已定位的标注，以及转发的外部会话在下一个步骤边界到达。

<a id="dev-note"></a>
## 开发备注

无。
