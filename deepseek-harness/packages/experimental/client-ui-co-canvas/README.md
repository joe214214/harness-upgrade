---
description: "The co-canvas Web tab: a live view of the shared browser and desktop in the right Sidebar, with marks, a task brief, side questions answered by a light model, a step history to go back to, and pause, take-over and hand-back controls, for users and maintainers enabling co-canvas in the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-co-canvas

English | [中文](README.zh.md)

## Summary

This optional browser plugin adds a Co-canvas tab to the right Sidebar: the live shared browser of [co-canvas](../co-canvas/README.md), and the desktop when the Host enables it, under a Task card. Marks stay drafts until **Ask** sends a question about them to a light model chosen under Questions, or **Send to agent** gives them to the agent as instructions. The Step history lists the agent's actions; picking one pauses the agent and shows that screen to mark, ask about, or send the agent back to with **Went wrong here**. Pause freezes the view; Take over hands over control until Hand back.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount it next to the co-canvas Host service, as shown in the [co-canvas configuration](../co-canvas/README.md#use-this-package), then open the right Sidebar in a Session and choose Co-canvas. The plugin has no configuration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details — click to expand</summary>

The browser entry mounts the generated `coCanvas` Remote and registers the tab type, body and title. The state and frame streams open when a tab subscribes and close after the last tab unmounts, so a closed tab costs no frames. Pointer positions are scaled from the displayed frame to page CSS pixels, or to screen points on the desktop, before they are sent; each surface streams frames only while it is shown. Marks drawn on a recorded step stay in the tab until they are asked about or sent back with the step; the step's frame is fetched once when it is selected. The model list loads when the model menu is first opened. Talk records one utterance from the microphone as 16 kHz mono WAV and sends it with the mark drawn meanwhile; holding the space bar in the tab does the same and leaves the mouse free. Enter and Escape decide an action that waits. **Hands-free** holds the microphone open and cuts speech into utterances by loudness against the room's noise; **Speak** reads confirmations, questions, side answers and pointers aloud with the browser's speech synthesis, and listening ignores input while it speaks. With **Wake word** on, hands-free shows what it ignored and why; a status answer and the agent's reply are read aloud, and speech over the computer's voice stops it. A permission question waiting in the chat is shown in the tab and the floating window. A routine that can be replayed exactly says so; **Run** replays it and shows how far it is, with Stop and, at a password, Continue, and **Ask agent** has the agent repeat it instead. **Float** opens a Document Picture-in-Picture window, which the browser keeps above every other window, with the state, the waiting action, Talk, Pause and Take over; it exists only in browsers that offer that API. **Point & talk** records while the Host shows the frozen screen, then sends the marks with the words. Source: [`src/client/useVoice.ts`](src/client/useVoice.ts), [`src/client/Hud.tsx`](src/client/Hud.tsx). Source: [`src/client/index.ts`](src/client/index.ts), [`src/client/CanvasBody.tsx`](src/client/CanvasBody.tsx), [`src/client/Brief.tsx`](src/client/Brief.tsx), [`src/client/StepStrip.tsx`](src/client/StepStrip.tsx), [`src/client/Answers.tsx`](src/client/Answers.tsx).

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [co-canvas](../co-canvas/README.md) — the Host service, mark grounding, and what the agent receives.
- [ui-sidebar-right](../../client/ui-sidebar-right/README.md) — the Sidebar that hosts the tab.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the [co-canvas service](../co-canvas/README.md#model-experience), which owns what the agent receives from the marks sent here.

#### KV Cache effect

No direct effect.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Web only** — the Desktop client does not load this tab.
- **Pointer and keyboard subset** — taking over forwards clicks, wheel scrolling, printable keys and common navigation keys; drag, hover and modifier shortcuts are not forwarded.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
