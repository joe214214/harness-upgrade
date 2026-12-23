---
description: "Experimental co-canvas: a shared browser and desktop the user watches live, marks, asks about, rewinds, and takes over while the agent works, with marks grounded to page elements or desktop windows, side questions answered by a light model, and a step history of the agent's actions, for users and maintainers composing human-in-the-loop browser and computer use."
kind: "package-reference"
---

# @deepseek-ai/dsh-co-canvas

English | [中文](README.zh.md)

## Summary

`dsh-co-canvas` lets the user work beside the agent in a shared browser and, with `desktop`, on the desktop: watch both live, mark them, pause the agent, or take over. Marks resolve to the element or window underneath; sent marks reach the agent with its next tool result. **Ask** sends a question about them to a light model that answers within seconds from a task brief recorded while the agent works, which keeps working. A step history keeps the screen after each action, so the user can send the agent back to any step.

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

Mount it with the co-canvas tab and a browser-use provider in attach mode that points at `debugPort`. Mount the co-canvas entry before the browser provider so the browser is running when a Session attaches.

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

| Field | Default | Meaning |
|---|---|---|
| `debugPort` | `9333` | CDP port the agent's browser tools attach to |
| `headless` | `true` | Run without a window; the tab shows the page either way |
| `executablePath` | — | Chromium executable; wins over `channel` |
| `channel` | — | Installed browser channel, such as `chrome` or `msedge` |
| `userDataDir` | `<tmpdir>/dsh-co-canvas-profile` | Browser profile directory |
| `startUrl` | `about:blank` | Page opened at launch |
| `viewportWidth`, `viewportHeight` | `1280`, `800` | Viewport in CSS pixels |
| `frameQuality` | `60` | JPEG quality of live frames |
| `pageToolbar` | `true` | Inject the marking toolbar into every page of the browser window |
| `gatedTools` | `(^\|__)browser_` | Regular expression for the agent's browser tool names, bare or MCP-prefixed; matching calls wait while the user holds control |
| `maxMarksPerMessage` | `10` | Most marks listed in one delivery; older ones are counted |
| `maxCropsPerMessage` | `3` | Most cropped screenshots per delivery on image-capable routes; `0` disables them |
| `cropMargin` | `120` | Context pixels around a cropped mark |
| `askTimeoutMs` | `300000` | How long `ask_user_to_mark` waits |
| `desktop` | `false` | Offer the primary display as a second surface; pair it with a computer-use provider such as [Cua Driver native](../computer-use-cua-driver-native/README.md) |
| `desktopFrameIntervalMs` | `1000` | Pause between live desktop frames |
| `desktopMaxFrameEdge` | `1600` | Longest edge of a live desktop frame in pixels |
| `gatedDesktopTools` | Cua Driver action tools | Regular expression for the agent's desktop action tools; matching calls wait while the user holds control, like `gatedTools` |
| `hiddenTools` | empty | Regular expression for global tools withdrawn from every agent through the tool registry's per-agent restriction, such as computer-use tools that duplicate the shared browser's; empty hides nothing |
| `ignoredWindows` | invisible Windows overlays | Regular expression for windows never named as the target of a mark or action, matched against title or application, such as the NVIDIA overlay that covers the screen; empty ignores none |
| `dataDir` | `~/.dsh-co-canvas` | Step history frames and the tab's settings |
| `askProvider` | empty | Provider of the side-question model; empty uses the first provider with an API key that offers it |
| `askModel` | `deepseek-flash` | Model that answers side questions and summarizes the task brief, until the user picks another in the tab |
| `askMaxTokens` | `600` | Output cap of one side answer |
| `sideTimeoutMs` | `60000` | Deadline of one side answer |
| `historyMaxSteps` | `300` | Most recorded steps kept; older frames are deleted |
| `historySettleMs` | `400` | Wait after an action before its screen is recorded |
| `briefEverySteps` | `4` | Actions between refreshes of the task brief's summary |
| `confirmRisky` | `watched` | Hold an action that may not be undoable until the user decides: `watched` only while someone has the tab open, `always`, or `off` |
| `appAccess` | `ask` | `ask`: a desktop action on an application the user has not allowed waits for them; `allow`: every application is allowed |
| `blockedApps` | terminals and shells | Regular expression of application names the agent may never operate or launch, matched in lower case |

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details — click to expand</summary>

### One browser, two controllers

The service launches a persistent Chromium context with a remote-debugging port. The agent's browser tools connect to that port; the service keeps its own Playwright handle on the same context. The active page is the most recently opened page that is still open, so the live view follows the tabs the agent opens. When the debugging port is already taken, for example by another DeepSeek Harness window, the launch fails at once with that reason instead of waiting for the browser's launch timeout.

### Live view

`frames` streams JPEG frames from the CDP screencast of the active page and reattaches when the active page changes. A slow reader receives only the newest frame. `follow` streams the URL, title, control holder, open question, and undelivered marks.

### In-page toolbar

With `pageToolbar`, every top-level document gets a small toolbar: a note field, Mark, and Pause or Resume, plus the agent's open question with a button that sends the marks. It runs in an isolated world; the binding it reports through exists only in that world, so the page's own scripts cannot send marks, and it accepts only trusted (user-generated) events. Its host is `aria-hidden`, so accessibility snapshots of the page omit it. `document.open()` erases every listener in a document, so the toolbar is rebuilt whenever its host leaves the document.

### Grounding a mark

The focus point of a mark is the centre of a box, the head of an arrow, or the point itself. `DOM.getNodeForLocation` finds the node there; a function evaluated on that node returns its tag, text, role, label, a CSS selector, and its position among elements with the same tag and text. The toolbar is hidden meanwhile. A PNG crop of `cropMargin` pixels around the mark is taken at the same time with the mark drawn on it, so a later navigation does not change what the user marked.

### Delivery and control

A drawn mark is a draft: the agent never sees it until the user sends it with `send`, which attaches the user's text to the last draft; an idle agent takes no next step, so marks sent to it start a turn. Asking about drafts consumes them without sending them, so a question never becomes an instruction while the user is still typing it. A `tools/post-execute` listener attaches sent marks, and any handback since the last delivery, to the result of the agent's next tool call as one additional user message; the agent loop logs it with the result. A `tools/pre-execute` listener holds calls whose name matches `gatedTools` or `gatedDesktopTools` until control returns to the agent; if the user marked the screen or operated it after the agent chose such a call, the call is refused with the marks instead of run, so a stale action never reaches the page; after a bare pause the call runs and the handback follows its result. If the browser failed to start, the listener refuses these calls with the launch error, which is also logged to the console and shown in the co-canvas tab. User input is replayed through Playwright and refused unless the user holds control. While the agent is paused, `frames` and `desktopFrames` stop reading their source, so the view holds the last frame and the user marks a still picture; no desktop screenshot is taken meanwhile, and desktop marks are cropped from that frame. Resume or Take over streams live frames again.

### Desktop surface

With `desktop`, the service opens its own same-process Cua Driver runtime, separate from the computer-use provider's. `desktopFrames` streams JPEG frames of `get_desktop_state` screenshots, sized in screen points and scaled with sharp to `desktopMaxFrameEdge`. A desktop mark is grounded with `list_windows`: the frontmost visible window containing the focus point gives the title, application, pid, and window id, and the crop is cut from the screenshot the mark was drawn on. **Mark on screen** waits a few seconds, takes a screenshot, and shows it in a full-screen browser window with its own toolbar; the user draws marks with notes and chooses to send them, ask about them, or cancel. The marker window always opens visibly, even beside a headless shared browser. The Web tab cannot replay input on the desktop: there the user takes over with the real mouse and keyboard, and the agent waits.

### Task brief

The brief holds the goal, the application, window and page of the agent's last action, and a one-line progress summary. The goal starts as the user's request; location comes from each recorded action (the window the action named, or the frontmost one, through `list_windows`; the page title and URL in the browser). Every `briefEverySteps` actions, after each new request, and when the agent's turn ends (with its final reply), the side-question model rewrites goal and progress from the last three requests and twelve actions, off the agent's path. The panel shows whether the agent's turn is running. A goal the user edits in the tab is kept until cleared.

### Side questions

`ask` takes the draft marks, which the agent then never receives, or takes marks drawn on a recorded step's frame, and sends one request to the side-question model: the brief, the last eight actions, a description of each mark, and the marks' crops on image-capable models (when nothing is marked, the window of the agent's latest desktop action, or the browser page), with the model's least reasoning effort. The answer streams into the tab. The agent keeps working unless the user turned on pausing for questions. When the answer is complete, the question and answer are queued in the agent's inbox for its next step, without waking it, as a user message the agent is told not to answer. The model is chosen in the tab from every model of every provider with an API key and is kept in `dataDir` with the pause choice.

### Step history and going back

A `tools/post-execute` listener records each gated call of the top-level agent: after `historySettleMs`, a JPEG of the browser page or the desktop, the tool, its arguments in one line, and the window or page. Recording runs while the model thinks; the next gated call waits for it, so each frame shows the screen its action left. Actions whose arguments name submitting, paying, ordering, sending, deleting, confirming or booking, or a key press of Enter, are flagged as possibly irreversible. Frames live under `dataDir/step history`, which is emptied when the service starts. Selecting a step in the tab pauses the agent and shows that frame. `rewind` refuses the agent's next gated call once and steers its Session with the step, the user's marks and note, the actions taken since, and the request to return to that state before continuing; the agent resumes. Nothing is undone automatically.

### Decisions the user makes

After the control and stale-action checks, the `tools/pre-execute` listener can hold a call of the top-level agent for the user. A desktop action names an application through its arguments or through the window it is aimed at. An application matching `blockedApps` is refused outright: terminals and shells, through which a desktop action would run commands outside the shell tool's sandbox. Any other application the user has not allowed is asked about once; **Allow** lasts until the Host stops, **Always allow** is saved with the tab's settings, and the tab lists allowed applications with a way to withdraw each. A call that ends an application is always held, since it can lose unsaved work; two spellings of one application's name, such as `libreoffice-calc` and `LibreOffice Calc`, count as one. A shell command that would synthesize mouse or keyboard input or rearrange windows (`xdotool`, `ydotool`, `wmctrl -c`, AppleScript's System Events, SendKeys, `pyautogui` and the like) is refused for every agent, because it reaches the screen around everything above; commands that only read the screen's state run. An action whose tool or arguments read as irreversible, by the same word match that flags steps, is held as well, and the tab draws a box where the action will land: around the element a browser action names by selector or by snapshot reference, or around the point a desktop action names. The user allows it, declines it, or marks another place and sends the mark, which refuses the action with the mark as a stale action is refused. An unanswered action is declined after `askTimeoutMs`. With `confirmRisky: watched`, nothing is held for irreversibility while no client follows the state, so a headless run never waits for nobody; an application that nobody could be asked about is refused instead.

`share_plan` shows the agent's steps in the tab. Striking a step out or writing on it sends the agent the changed plan at its next step, and a step keeps its strike-through when the agent shares the plan again. A plan the user has seen authorizes nothing: confirmations still apply. `zoom_screen` returns one area of the page at twice its size, or of the desktop at screenshot resolution; on a route without image input it saves the PNG under `dataDir` and returns the path. The state every client follows carries `attention`, the most urgent of waiting for the user, failed, paused and working, which the tab's title shows as a dot.

### Speaking, showing and being shown

`voice` takes one utterance from the tab: a recording, transcribed through `ctx.speechToText`, or text. [`src/voice.ts`](src/voice.ts) sorts it without a model call. A control phrase that is the whole utterance (pause, continue, take over, hand back, in English or Chinese) takes effect at once. While an action waits for a decision, "yes" and "no" decide it, and they are ordinary words at any other time. A question goes to the side model. Anything else reaches the agent as `<user_voice>`. A mark drawn on the live view while speaking belongs to the utterance: it is grounded like any mark and the words become its note, so "press this one instead" names an element. The same path serves the desktop view. In hands-free listening the open microphone hears everyone in the room, so with the wake word on, the default, only an utterance that begins by addressing the agent ("agent", "assistant", 助手) is an instruction, a question or a routine; control words act from anyone, since they stop or answer something and start nothing. "What are you doing?" and its like are answered at once from the task brief, without a model. The user's language goes to recognition as a hint. When the agent finishes, its reply is kept without markup for reading aloud, and while the computer speaks the user can talk over it. Without a speech provider, a recording fails with `co-canvas/no-speech` and text still works.

While the user holds control, the agent is paused, or the agent is idle, the in-page script reports their own trusted clicks, filled fields and Enter presses: role, visible label, and the value. A password field reports that it was filled and never its value, on the page and again in the Host's parser. The next `<user_marks>` delivery lists these actions, so after a takeover the agent knows how the user did it. On the desktop the user's own input is observed only while they hold control, through the X server's raw input events on Linux ([`src/input-watch.ts`](src/input-watch.ts)): each click is reported with the window it landed in, its position from the window's corner, and a screenshot of the place; shortcuts and keys that are not text are named; typed characters are counted and never read, because nothing tells a password field from any other. Clicks in the window that shows this tab, which reports its title through `present`, are left out. Where input cannot be observed, only the window that comes to the front is noted. `recordDesktop` turns this off.

`show_user` is the opposite direction: the agent boxes an element or region on the live view with one line of text, to show where something is or where the user should act. It changes nothing on the screen; the tab keeps the last five and the user dismisses each.

### Hands-free, the floating window and routines

The agent steps aside when the user reaches into its browser. The in-page script reports the first trusted mouse press, key or wheel event on a page while the agent holds control; the Host pauses the agent unless one of its own browser tools is running or returned within the last 0.7 s, since those are the agent's own input (`yieldOnInput`). What the user then does is recorded as described above, and resuming tells the agent they operated the page. Desktop actions are delivered to their window in the background and do not move the real pointer, so the user's own mouse on the desktop pauses nothing.

A browser tool usually names its target by a reference such as `e12` from the page snapshot in an earlier result. [`src/refs.ts`](src/refs.ts) reads role, accessible name and position among same-named elements out of each snapshot the agent receives, and the box for a held action or a `show_user` call is found again by role and name. No box is drawn when the page no longer holds the same number of such elements, for an element without a name, or inside a frame: a wrong box on a confirmation would mislead. A desktop action aimed at screen coordinates, or at the desktop as a whole, is attributed to the window under its point, or to the frontmost window when it names none, so application access and the terminal block apply to it too.

`saveRoutine` keeps what the user did during the latest takeover under a name, with the page it started on, in the tab's settings file. When every step was done on a page of the shared browser, the routine also keeps how to find each element again, read by the in-page script at the moment of the action: a path from the nearest ancestor with an id, what the element says, and its place among elements of the same tag that say the same. Such a routine is replayed by the Host itself, without a model ([`src/replay.ts`](src/replay.ts)): it opens the page the recording started on, finds each element by its path if that still leads to one element that says the same thing, otherwise by tag and text at the same place among as many peers as there were, and clicks, fills or presses as recorded. The agent is paused meanwhile and the live view keeps following the page. A step that may not be undoable waits for the user with a box on its element, like any such action. A password is never kept, so the replay stops there, gives the page to the user, and goes on when they continue. An element that cannot be told apart with certainty ends the replay, and the remaining steps go to the agent as `<user_routine>` with what was already done. `runRoutine` with `agent`, a routine with a desktop step, or one saved before replay existed, is described to the agent, which repeats it by finding each element by what it is. Either way, saying "run" and the name starts it. Keys typed through the live view are replayed one after another, so fast typing keeps its order.

`markScreen` freezes a screenshot of the display full screen. The frozen screen now carries what the tab shows: the action that waits with **Allow** and **Decline**, a dashed box where a desktop action will land, and the places the agent pointed out. With `hold`, sent marks stay drafts; `voice` then delivers them with the words spoken meanwhile, which is how the tab's **Point & talk** works on any application. Enter sends, Escape cancels.

### Real input and applications that need it

Tests on LibreOffice showed three things the computer-use runtime does not say about itself: its typing into such a window reports success and types nothing, reading the window's accessibility tree takes about 25 seconds, and either can leave the application spinning without reacting to anything. The agent's own way out was the shell: `xdotool`, which works, and which none of the checks in this package could see.

`desktop_input` is that way made visible. It sends pointer and key events through the X server's test extension, as the user's own devices do ([`src/screen-input.ts`](src/screen-input.ts)), and every call is a desktop action like any other: it waits while the user holds control, is refused on a terminal, asks before the first action on an application, is held when it may not be undoable, and is recorded as a step. It is registered only where it can work: the desktop surface on, an X display, and `xdotool`. Typed text may hold tabs and line breaks, so a table is one call; a line break presses Enter and is asked about. On the desktop, Enter in one application is asked about once per request, since a table has one per row. What is typed is content: a cell that says "Book" or "order" holds nothing up.

Keys go to whichever window has the keyboard, and a user who answers a confirmation in the tab has moved the keyboard to the tab. So typing and keys are given back to the window the agent last clicked with this tool before they are sent, and are attributed to that window's application. Any desktop action aimed at the window that shows this tab, real or through the runtime, is refused: that window is where the user allows and declines.

Timing the three test tasks step by step showed where a desktop task's time goes: almost none of it is in the tools, and nearly all in the model's steps, at two to three seconds each. So the tool is built to need few. Its result carries a picture of the window in front, so no screenshot call follows each action. `then` lets one call run a keyboard sequence after its action: a shortcut, the text for the dialog it opens, Tab, Return. Line breaks and tabs in typed text are pressed as the keys they are, because typed as characters many applications drop them, which had the agent retyping every line. And with `inputTools: real`, the default, the runtime's own pointer and keyboard tools are withdrawn from every agent where real input is on offer, so none starts down a path whose input does not land; `both` keeps them for delivery to a window in the background, which does not take the user's pointer. The same timing showed the agent waiting five minutes for a permission question in the chat that nobody saw: `approval/request` is now observed, and the tab, its title and the floating window say that the conversation waits for the user.

Where `desktop_input` is on offer, the runtime's typing, key, menu and accessibility-tree calls on an application matching `realInputApps` (LibreOffice by default) are refused with a pointer to it, so the agent does not spend its first minutes finding out. A window state without the tree, which is a screenshot, is let through.

### Subagents

Marks, side answers, rewinds and the step history belong to the conversation the user sees: the top-level agent that most recently ran a tool or received a user message, or else the most recently loaded top-level conversation. A subagent's browser and desktop actions still wait while the user holds control, but its tool results carry no marks and are not recorded on the step history.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service, config, Remote methods, tool hooks, `ask_user_to_mark` |
| [`src/browser.ts`](src/browser.ts) | Browser launch, active page, screencast, toolbar wiring, hit testing, crops, input |
| [`src/overlay.ts`](src/overlay.ts) | The in-page toolbar and its messages |
| [`src/marks.ts`](src/marks.ts) | Model-facing mark text |
| [`src/desktop.ts`](src/desktop.ts) | Desktop screenshots, live frames, window grounding, crops |
| [`src/screen-marker.ts`](src/screen-marker.ts) | Full-screen marking on a frozen screenshot |
| [`src/brief.ts`](src/brief.ts) | Task brief and its summary request |
| [`src/sidecar.ts`](src/sidecar.ts) | Side-question model choice and request |
| [`src/history.ts`](src/history.ts) | Step history steps, frames, crops, irreversible-action check |
| [`src/voice.ts`](src/voice.ts) | Sorting an utterance, the `<user_voice>` text, the list of what the user did themselves, and routines |
| [`src/screen-input.ts`](src/screen-input.ts) | Real pointer and key events through `xdotool`, and giving a window the keyboard |
| [`src/input-watch.ts`](src/input-watch.ts) | The user's own desktop input: raw X events turned into clicks, named keys and counts of typed characters |
| [`src/replay.ts`](src/replay.ts) | Finding a recorded element again, carrying out one recorded action, and the handover text |
| [`src/refs.ts`](src/refs.ts) | Snapshot references: role, name and position of each referenced element |
| [`src/oversight.ts`](src/oversight.ts) | Application names, blocked applications, plan changes, the tab's one-glance state, and the refusal texts |
| [`src/types.ts`](src/types.ts) | Types shared with the Web tab |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [client-ui-co-canvas](../client-ui-co-canvas/README.md) — the Web tab that shows the browser and sends marks.
- [browser-use-playwright-mcp](../browser-use-playwright-mcp/README.md) — the agent's browser tools, in attach mode.
- [tools](../../core/tools/README.md) — the `tools/pre-execute` and `tools/post-execute` events used for control and delivery.

-----

<a id="model-experience"></a>
## Model Experience

### System-prompt guidance

#### What the model sees

One paragraph in the system prompt, present only while `ask_user_to_mark` is visible in the calling scope.

##### Verbatim guidance

```markdown
The user watches your browser and desktop live and can mark things on them. Their marks arrive in <user_marks> after a tool result or as a message; they take priority over your plan. While the user holds control, your browser and desktop actions wait until it is handed back; an action chosen before the user's latest input is not run. The user may go back to an earlier step and mark what went wrong (<user_rewind>). Questions the user asks a separate assistant about the screen arrive as <user_side_question> for your information; do not answer them. Before a browser or desktop task of several steps, show the user your plan with share_plan; their changes arrive as <user_plan_edit> and are instructions. An action that may not be undoable, and the first action on a desktop application, may wait for the user's decision; when they decline, do not look for another way to do the same thing. To read small text or a dense part of the screen, look closer with zoom_screen. To show the user something on the screen instead of describing where it is, point it out with show_user. What the user says aloud arrives as <user_voice>, and what they did on the screen themselves is listed in <user_marks>; learn from it how they want it done.
```

#### Token effect

Fixed and small, on every request where the tool is visible.

#### KV Cache effect

Prefix-stable while the tool's visibility is unchanged; it sits in the cached system prompt.

### Tool schema

#### What the model sees

The model sees the generated [`ask_user_to_mark`, `share_plan`, `zoom_screen`, `show_user` and `desktop_input` schemas](../../../docs/tool-catalog.md#deepseek-aidsh-co-canvas): one required `question` string; a required `steps` array with an optional `current` number; a required `region` array with an optional `surface`; a required `text` string with an optional `target`, `region` and `surface`; a required `action` with the point, text, key or amount it needs, and an optional `then` list of keyboard steps.

#### Token effect

Fixed schema cost on every request where the tool is visible.

#### KV Cache effect

Prefix-stable while the definition and visibility are unchanged.

### Tool result

#### What the model sees

`ask_user_to_mark` returns the marks drawn while the question was open, in the format below, followed on image-capable routes by up to `maxCropsPerMessage` crops with the marks drawn on them, or a sentence saying that the user marked nothing.

#### Token effect

About one line per mark, at most `maxMarksPerMessage` lines, plus each crop's image cost.

#### KV Cache effect

Append-only; the result follows the reusable request prefix.

### Held and declined actions

#### What the model sees

A held call returns nothing until the user decides; an allowed one then returns its ordinary result. A declined one, a desktop action on a blocked application, and one on an application nobody could be asked about fail with fixed texts; the last names the application. A plan change arrives as a user-role message at the next step.

##### Verbatim declined action

```markdown
This action was not run: the user was shown what it would do and declined it. Do not repeat it; ask what they want instead.
```

##### Verbatim blocked application

```markdown
This action was not run: the user does not let you operate or launch terminals and shells through the desktop. Run commands with your shell tool; if it refuses, tell the user instead of looking for another way to run them.
```

##### Verbatim unasked application

```markdown
This action was not run: the user has not allowed you to operate this application, and nobody is watching the screen to ask. Tell the user which application you need; they can allow it in the co-canvas tab. Application: Numbers.
```

##### Verbatim shell refusal

```markdown
This command was not run: it would move the pointer, press keys or rearrange windows on the user's screen from the shell, where they can neither see what it is aimed at nor stop it. Operate the desktop with the desktop tools, which the user watches; where one of them reports success and the screen does not change, use desktop_input if you have it; if the desktop tools cannot reach the target at all, tell the user what is blocked instead of looking for another way in.
```

##### Verbatim own-window refusal

```markdown
This action was not run: it is aimed at the window through which the user watches and answers you, which you may not operate. If you meant to type into an application, click inside that application first.
```

##### Example real-input refusal

```markdown
This call was not made: libreoffice-calc ignores this kind of input while the tool reports success, and can stop responding while its accessibility tree is read. Look at it with a screenshot or zoom_screen, and click, type and press keys in it with desktop_input.
```

##### Example plan change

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

#### Token effect

A refusal is one short tool result. A plan change costs the whole plan once per change, at most 30 steps of 300 characters.

#### KV Cache effect

Append-only: each lands after the cached prefix and changes nothing before it.

### Refused browser action

#### What the model sees

A browser call chosen before the user's latest marks, or before the user operated the page, fails without running, with this reason followed by the marks in the format below. On image-capable routes their crops follow with the next tool result, under a one-line `<user_marks>` note.

##### Verbatim reason

```markdown
This action was not run: the user acted on the screen after you chose it. Re-plan from their input below.
```

#### Token effect

Only when the user acts between the agent's choice and the call: one sentence plus about one line per mark.

#### KV Cache effect

Append-only; the failure is the call's tool result.

### Browser not started

#### What the model sees

While the shared browser could not start, every gated browser call fails without running, with this reason followed by the launch error.

##### Verbatim reason

```markdown
The shared browser failed to start, so browser tools cannot run. Do not start a browser yourself; tell the user it failed to start and show this error:
```

#### Token effect

Only after a failed launch: one sentence plus the error per browser call.

#### KV Cache effect

Append-only; the failure is the call's tool result.

### Side questions

#### What the model sees

After the side-question model answers, one user message waits in the inbox and arrives at the agent's next step boundary, or before the user's next prompt when the agent is idle; it does not start a turn.

##### Example message

```markdown
<user_side_question>
The user asked a separate assistant about the screen while you worked. This is for your information; do not answer it, and change your plan only if it shows you misunderstood the task.
Question: 这班几点到北京？是在哪个网站上？
Mark 1: box at (838, 362), 712×52 on the desktop (screen points): window "飞行网 · 机票查询" of Chromium-browser (pid 17432, window_id 4194307), at (18, 282) inside it
Answer (deepseek-official/deepseek-flash): 标记的 HU7604 航班 21:55 到达北京，价格 ¥640，是在"飞行网"的机票查询页面上看到的。
</user_side_question>
```

#### Token effect

Only when the user asks: the question, one line per mark, and the answer, as text. The side request itself is a separate model call outside the Session, billed to the side-question model.

#### KV Cache effect

Append-only; the message enters the Session history like any user message.

### Going back to a step

#### What the model sees

One user message that starts or joins a turn, with up to `maxCropsPerMessage` crops of the marks on image-capable routes, and a refusal of the gated call the agent had already chosen.

##### Example message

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

##### Verbatim reason for the refused action

```markdown
This action was not run: the user went back to an earlier step of your work and marked what went wrong. Their message follows; re-plan from it.
```

#### Token effect

Only when the user goes back: a few lines plus one line per later action, and each crop's image cost.

#### KV Cache effect

Append-only.

### Delivered marks

#### What the model sees

After a tool result, one additional user message when the user marked the page or handed control back. Image-capable routes also receive up to `maxCropsPerMessage` cropped screenshots of the marks.

##### Example

```markdown
<user_marks>
The user marked the shared browser (coordinates in page CSS pixels). Treat these marks as instructions:
1. box at (508, 233), 59×31 on "Orders" (http://127.0.0.1:8765/orders.html): button "Submit" (2nd of 2 button elements with this text), selector `div:nth-of-type(2) > button` — note: "This one — Plan B"
</user_marks>
```

#### Token effect

Only when the user acts: about one line per mark plus each crop's image cost.

#### KV Cache effect

Append-only; the message follows the tool result it is attached to.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **One shared browser per Host** — every Session that attaches uses the same browser, and one question can be open at a time.
- **Marks are not stored outside the Session** — undelivered marks are lost when the Host restarts, and the step history starts empty.
- **Going back does not undo** — the agent is told the earlier state and must return to it itself; submitted forms, payments, and sent messages stay done. The irreversible-action flag is a word match on tool arguments and can miss clicks that name no target.
- **One step history per Host** — steps of every top-level conversation share one step history.
- **Irreversibility is a word match** — an action is held when its tool or arguments contain a word such as submit, pay, send or delete, in English or Chinese, or when the element a browser action targets says such a word on the page, whatever the agent calls it. An irreversible action worded otherwise is not held, and a harmless one may be.
- **The box needs a findable target** — the target is drawn when the browser tool names it by a CSS selector, or by a snapshot reference whose element has a name and is still told apart on the page. Otherwise the action is held without a box.
- **Touching the page is told from timing** — input on a page outside the agent's own tool calls pauses the agent. A page that keeps reacting to an agent's action for longer than 0.7 s after the tool returned cannot produce trusted input, so it does not pause it; a user who presses a key in that window is not noticed until the next press.
- **Desktop input is observed on Linux with X only** — it needs `xinput` and an X display. On Wayland, macOS and Windows only window changes are noted. A click is known by its place and a screenshot, not by the name of what was clicked.
- **The shell rule is a pattern match** — it knows the common input programs and scripting calls by name. A program that synthesizes input under another name, or one the agent writes itself, is not recognized.
- **Real input exists on Linux with X only** — `desktop_input` needs `xdotool` and an X display. Elsewhere an application that ignores the runtime's input cannot be operated, and nothing points the agent away from it.
- **Complex applications take a minute or so** — in one run each on a virtual display with the flash model, with every prompt answered: a table with a formula in LibreOffice Calc took 76 s and 18 steps; two lines saved through the file dialog in Writer, 60 s and 14 steps; three lines with find-and-replace saved in gedit, 69 s and 17 steps. Before the changes above gedit took 127 s and 60 steps of work. The agent's shell runs in a sandbox that cannot see where a desktop application saved a file, so checking the file costs a permission question.
- **Real input takes the pointer** — with `inputTools: real` the agent moves the real pointer and types with the real keyboard, so the user cannot work on the same desktop at the same moment.
- **Chinese speech is tested with a synthesizer only** — of four Mandarin phrases from a robotic voice, recognition got two right; whether a person is heard better was not tested. 助手 comes back as its homophone 住手, which is accepted as the address.
- **Replay follows the recording, not the intent** — a replayed routine does the same clicks and fills in the same order with the same values. It does not wait for content that loads later than six seconds, does not adapt to a page whose flow changed, and gives up on the first element it cannot tell apart, handing the rest to the agent. Steps done on the desktop, where typed text is not recorded, cannot be replayed and go to the agent.
- **Hands-free hears everyone** — with the microphone held open, any speech the recognizer picks up is acted on. Actions that may not be undoable still wait for a decision.
- **Applications are told by name** — an application is the last path segment of what the call names, or the application of the window the action lands in: the one it names, the one under its screen point, or the frontmost one. A point on no window is not asked about, and a renamed shell is not recognized as one.
- **One decision at a time** — a second call that needs a decision while one is open is declined.
- **Host-only browser** — the browser runs on the Host machine; remote execution environments are not supported.
- **Top frame only** — the toolbar and hit testing cover the main document, not iframes.
- **Visible to screenshots** — the agent's own page screenshots include the toolbar in a corner of the viewport.

- **Desktop: primary display only** — live frames, marks, and the marker cover the primary display; windows on other displays are not grounded.
- **Desktop: verified on Linux (X11)** — the Cua Driver runtime ships Windows and macOS binaries, but the desktop surface and the full-screen marker were exercised end to end only on Linux; window grounding depends on what `list_windows` reports on each platform.
- **Desktop: one runtime per surface** — the desktop surface reads the screen through its own Cua Driver runtime beside the computer-use provider's.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
