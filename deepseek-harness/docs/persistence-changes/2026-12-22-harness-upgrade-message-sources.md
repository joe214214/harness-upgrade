---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-22-harness-upgrade-message-sources

English | [中文](2026-12-22-harness-upgrade-message-sources.zh.md)

## Summary

Adds four message source kinds: dsh-memory-reflect and dsh-vision-bridge for the auxiliary model requests of the memory and vision-bridge plugins, and the attribution-only dsh-co-canvas and dsh-agent-bridge for user messages that carry co-canvas marks or relay another coding agent's session.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

No existing variant changed, so current readers accept every existing record. dsh-memory-reflect and dsh-vision-bridge mark user messages built only for auxiliary requests (the memory reflect pass and ask_image); neither plugin appends them to a Session, so no persisted record carries them. dsh-co-canvas and dsh-agent-bridge are declared with @persistenceAttribution: each marks an ordinary user message with text and image blocks, readers without the producing plugin preserve it unchanged, and no reader, including the producer, reads the kind for replay, validation, or authority.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/multimodal packages/memory/memory packages/experimental/co-canvas packages/experimental/agent-bridge: 92 tests passed on 0.3.0-rc.4, including delivery of a grounded mark with the next tool result through the real tool registry and a relayed external session arriving at the next step boundary.

<a id="dev-note"></a>
## Dev Note

None.
