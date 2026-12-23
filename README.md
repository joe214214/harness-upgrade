# harness-upgrade

[![CI](https://github.com/joe214214/harness-upgrade/actions/workflows/ci.yml/badge.svg)](https://github.com/joe214214/harness-upgrade/actions/workflows/ci.yml)

**Multimodal input, long-term memory, cross-agent sessions, and browser and computer use that a person can watch, mark and correct — added to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) as ten plugins, without changing its agent loop.**

![The user pauses the agent, boxes the other Submit button, and resumes; the click the agent had already chosen is refused and it submits the marked plan instead](docs/co-canvas-correction.gif)

*A real run on the DeepSeek API (captions in Chinese). The agent was told to submit Plan A. The user pauses it, boxes Plan B's button in the browser window, and resumes. The click the agent had already chosen is refused instead of run, and it submits Plan B.*

DeepSeek Harness (`dsh`) is DeepSeek's open-source, all-plugin agent runtime. Out of the box its agents read text and single images; its own docs list PDF, audio and video as deferred and ship no built-in memory, and its browser and computer-use agents work alone, cut off from the user and from the user's other coding agents. This project adds all of that, built only on dsh's documented extension points and held to dsh's own engineering gates.

- **Measured, not only demonstrated.** On 20 browser tasks whose instruction fits several things on the page, the agent alone gets the user's target in [6 of 60 runs; with `ask_user_to_mark` and a user who boxes it, 59 of 60](#evaluation-what-does-a-user-who-can-point-change). A fact told in one session is [answered correctly in the next in 31 of 32 cases](#evaluation-does-a-fact-survive-to-the-next-session-and-does-chatter-stay-out), 26 of them without a tool call. [Change-ranked video frames](#evaluation-how-should-an-agent-look-at-a-video) find a 2-second alert in 12 of 12 recordings with 4 frames; evenly spaced frames need 24.
- **Tested.** 117 unit tests for the added packages run in [CI](.github/workflows/ci.yml) against a real Chromium, FFmpeg, Poppler and LibreOffice, next to the tests of the memory prototype and of Relay. Upstream's own suite of 71,996 tests runs on the combined tree.
- **Written down.** [Engineering notes](docs/engineering-notes.md) record the decisions and the bugs that shaped them, including a benchmark the agent solved by finding its answer key.

| What an agent can now do | Package | Tool |
|---|---|---|
| Read PDF and Office files, including scanned pages | `dsh-tool-read-document` | `read_document` |
| Listen to recordings, with timestamps | `dsh-tool-read-audio` | `read_audio` |
| Watch videos as a timeline of keyframes and speech | `dsh-tool-read-video` | `read_video` |
| Use images on a text-only model (e.g. `deepseek-v4-pro`) | `dsh-vision-bridge` | `ask_image` |
| Remember facts and past sessions across sessions | `dsh-memory` | `memory_*`, `recall` |
| Work in a browser the user watches live, marks, and can take over | `dsh-co-canvas` + Web tab | `ask_user_to_mark` |
| Operate the desktop (computer use) while the user watches, marks windows, or marks the frozen screen | co-canvas `desktop` + official `dsh-experimental-computer-use-cua-driver-native` | `cua_driver_native__*` |
| Ask about what's on screen without stopping the agent: a light model you choose answers in seconds from a task brief recorded while the agent works | co-canvas **Ask** | — |
| Go back to any earlier step of the agent's work, mark what went wrong, and send it back there | co-canvas **Steps** | — |
| See where an action that cannot be undone will land before it runs, and allow it, decline it, or point somewhere else | co-canvas confirmation | — |
| Allow desktop applications one by one; terminals and shells are never operated | co-canvas application access | — |
| See the agent's plan, strike a step out or write on it | co-canvas **Plan** | `share_plan` |
| Look closer at small text | co-canvas | `zoom_screen` |
| Talk to the agent while pointing: "press this one instead" plus a box on the live view; "pause", "take over", and "yes"/"no" to a waiting action work by voice alone | co-canvas **Talk** + a speech provider | — |
| Show it once: what you click and fill in while you hold control is told to the agent (never a password's value) | co-canvas | — |
| Have the agent point at the screen instead of describing where something is | co-canvas | `show_user` |
| Keep a small always-on-top window with the state, Allow/Decline, Talk and Pause while you work in any other app; freeze the real screen, box something on it and say what you want | co-canvas **Float**, **Point & talk** | — |
| Hands-free: keep the microphone open and say "agent, …"; what others in the room say is ignored, "pause", "yes" and "no" always work; "what are you doing?" is answered at once; confirmations, answers and the agent's reply are read aloud, and you can talk over it | co-canvas **Hands-free**, **Wake word**, **Speak** | — |
| Reach into the agent's browser and it pauses at once; what you did is told to it | co-canvas (`yieldOnInput`) | — |
| Save what you did yourself as a named routine; one done on a web page is replayed exactly, without the model, in about a second, and the agent takes over only where the page no longer matches | co-canvas **Routines** | — |
| Take over the desktop and the agent is told where you clicked, with a screenshot of each place, which shortcuts you pressed, and how much you typed, never what (Linux with X) | co-canvas (`recordDesktop`) | — |
| Operate applications that ignore synthetic input, such as LibreOffice, with real pointer and key events under the same checks (Linux with X) | co-canvas | `desktop_input` |
| Open a Claude Code, Codex, or Gemini CLI session here and follow it live; share this conversation as their native session; share memory both ways | `dsh-agent-bridge` + Web tab | `external_sessions`, `open_external_session`, `share_session`, `external_memory` |
| (shared) command runner, cache, windows, image commits | `dsh-media-core` | — |

[`deepseek-harness/`](deepseek-harness) is the complete upgraded harness: the official `0.3.0-rc.4` release unchanged, with these packages added on top and registered where upstream registers new packages. Upstream's build, its 44 documentation gates and its complete unit-test suite run on the combined tree; the 20 test files that fail in a cloud container fail the same way on the untouched release.

## Try it

The full harness source is in this repository. One script installs its dependencies, builds it (about 5 minutes), and adds a `dsh-mm` command. A [DeepSeek API key](https://platform.deepseek.com/api_keys) is enough; the script asks for it, and it can be left empty to add keys for any provider in the app instead.

Clone into the folder that should hold everything; the script keeps the harness and all its data side by side there (pass `-Root` / `--root` to choose another folder). Only the pnpm package store stays in its usual shared location.

```
<folder>\harness-upgrade\   this repository, including the full harness
<folder>\data\              memory, speech model, co-canvas browser profile, dsh-mm launcher
<folder>\dsh-home\          DSH sessions, settings and logs
```

**Windows** (PowerShell; installs missing Node.js, FFmpeg and Poppler with winget):

```powershell
mkdir D:\dsh; cd D:\dsh; git clone -b main https://github.com/joe214214/harness-upgrade; cd harness-upgrade
powershell -ExecutionPolicy Bypass -File install\setup.ps1          # add -WithOffice for .docx/.pptx/.xlsx
```

**macOS / Linux** (needs Node.js 24.9+; `brew install poppler ffmpeg` or `apt install poppler-utils ffmpeg`):

```bash
mkdir -p ~/dsh && cd ~/dsh && git clone -b main https://github.com/joe214214/harness-upgrade && harness-upgrade/install/setup.sh
```

Then, in any project folder:

```
dsh-mm                                        # DSH Web UI with all new tools
dsh-mm headless "what error is in bug.webm?"  # one task, answer printed
```

![DSH Web UI reading a scanned PDF page with read_document](docs/web-ui-scanned-pdf.png)

### Update

Close any running `dsh-mm` window, then pull and run the setup script again; it rebuilds and keeps sessions, memory, settings and API keys.

```powershell
cd D:\dsh\harness-upgrade; git pull; powershell -ExecutionPolicy Bypass -File install\setup.ps1
```

```bash
cd ~/dsh/harness-upgrade && git pull && install/setup.sh
```

### Turning plugins off

Each feature is a separate plugin. To turn one off, add its id with `disabled: true` to `data/overlay.local.yml` (`C:\dsh\data\overlay.local.yml` on Windows) and restart `dsh-mm`; the file lists every id. Setup creates that file once and never overwrites it, so the change survives updates, unlike edits to `overlay.yml`, which setup rewrites.

```yaml
- id: memory
  disabled: true
```

### Models and API keys

The model menu under the message box picks the model for the conversation. **Manage models and API keys** at its bottom opens Settings → Models: enter a key for DeepSeek, or **Add model provider** for any of about 40 providers (Anthropic, OpenAI, Google Gemini, OpenRouter, …) or a custom OpenAI- or Anthropic-compatible endpoint, whose model list is fetched from the endpoint. Every new tool works on any model: `ask_image` picks an image-capable model that has a key when the conversation's model reads no images.

| Model menu | Settings → Models |
|---|---|
| ![Model menu with Manage models and API keys](docs/models-menu.png) | ![Settings, Models section with DeepSeek and a custom provider](docs/models-settings.png) |

## Demos (real runs on the DeepSeek API)

**Co-canvas · Point instead of explaining.** The agent works in a shared browser whose window carries a small toolbar; the Web UI also shows it live in a side tab. The user boxes or points at something on the real page, with a note; each mark is resolved to the element underneath — `button "Submit" (2nd of 2 button elements with this text)` plus a CSS selector — and reaches the agent with its next tool result. Two real runs on a page with two identical "Submit" buttons — **[watch marking in the real browser window](docs/co-canvas-in-page-demo.mp4)** (72 s) or [in the Web tab](docs/co-canvas-demo.mp4) (77 s), both with Chinese captions:

- *The agent asks.* Told only to "press the Submit button", the agent noticed the ambiguity and called `ask_user_to_mark`; the user boxed Plan B and sent the mark; the agent clicked Plan B.
- *The user corrects mid-task.* Told to "submit Plan A", the agent was paused the moment the page appeared; the user boxed Plan B with "Change of plan" and resumed. The browser action the agent had already chosen was refused instead of run, and it re-planned: "You changed the plan to Plan B… Plan A was never submitted."

**Agent bridge · Claude Code, Codex, and Gemini CLI in one conversation.** Like Codex's import of Claude Code sessions, but live and in both directions. A real run on the DeepSeek API through the Web UI: asked about "a checkout bug I fixed in Claude Code yesterday", the agent searched with `external_sessions`, opened the Claude Code session, and summarised where it stopped. Claude Code then added two messages to that session; they arrived as a relayed update without waking the agent, and "what did Claude Code just do?" was answered from them (a regression test, `tests/cart.test.js`). "Share this with Codex and Gemini CLI" wrote the conversation as a native session of each and returned `codex resume <thread>` and `gemini --resume <id>`: the real Gemini CLI lists it, and the real Codex holds every message, extended after each later turn through Codex's own importer. Memory went both ways: the API base path came from Claude Code's project memory and "use pnpm" from Gemini CLI's, each cited by source, while DeepSeek Harness's "Postgres 16 only" was written into a marked block of `CLAUDE.md`, `AGENTS.md`, and `GEMINI.md`.

| A followed Claude Code session reports its new work | The Agent bridge tab |
|---|---|
| ![Agent answering what Claude Code just did, from a relayed update](docs/agent-bridge-followed.png) | ![Shared with Codex and Gemini CLI with resume commands; followed sessions; other agents' sessions; memory](docs/agent-bridge-tab.png) |

**Co-canvas on the desktop · Ask on the side, go back in time.** With the official Cua Driver computer-use provider, the same tab shows the desktop live. A real run on the DeepSeek API with a flight-search app on the desktop: asked for the cheapest Shanghai→Beijing flight on 20 November, the agent worked the app with computer use while the tab's **Task** card filled itself in: the goal, the window "飞行网 · 机票查询", and a progress line. Mid-task the user boxed a result row and asked "这班几点到北京？是在哪个网站上？"; `deepseek-flash` answered in the tab in **3.1 s** ("HU7604 21:55 到达北京，¥640，在飞行网的机票查询页面上") while the agent kept working, and the question and answer reached the agent as information only. Then the user picked step 2 under **Steps** (the agent paused and the tab showed that step's screen), wrote "日期错了，我要的是 11月21日", and pressed **Went wrong here**: the agent went back, searched the 21st, and reported CA1832 at ¥540. Nothing was booked. **Mark on screen** freezes the real screen full screen for marking.

| Side question answered while the agent works | Back to step 2 in the step history | The agent redid the search for the 21st |
|---|---|---|
| ![Task card, desktop view, and the side answer in the Questions section](docs/desktop-1-side-question.png) | ![Paused on step 2 with its screen and the Went wrong here button](docs/desktop-2-timeline-step.png) | ![Agent reply with CA1832 at 540 after going back](docs/desktop-4-rewound.png) |

| The agent asks; the user marks | The user corrects mid-task |
|---|---|
| ![Agent question and the user's box around Plan B's Submit](docs/co-canvas-1-question-marked.png) | ![Agent re-planned to Plan B after the user's mark](docs/co-canvas-4-correction-done.png) |


**Co-canvas · Say it and point.** Typing "the second Submit button, not the first" is slower than saying "press this one instead" with the mouse on it. The tab's Talk button records one utterance; a box drawn on the live view meanwhile is grounded to the element under it and the words become its note. Control words act at once without a model call, "yes" and "no" decide an action that waits, and questions go to the side model. In the other direction the agent boxes things for you with `show_user`, and whatever you do yourself during a takeover is listed for it afterwards. **[A real run with sound](docs/co-canvas-voice-demo.mp4)** (100 s, Chinese captions; the spoken phrases are synthesized test audio, recognized by DeepSeek's speech recognition): a held click is redirected by speech plus a box, allowed by saying "Yes", then the agent points out the cheaper plan, the user takes over by voice, clicks, hands back, and the agent reports what they did. Chinese control phrases are covered by unit tests on text.

**Co-canvas · On any app, hands off the keyboard.** The controls leave the tab: **Float** opens a small window the browser keeps above every other window, with what the agent is doing, the action that waits for you, Talk and Pause. **Point & talk** freezes the real screen, you box something on it and speak, and the box and the words reach the agent together; the frozen screen also shows the waiting action with Allow and Decline. With **Hands-free** the microphone stays open and each sentence is acted on, and **Speak** reads what needs you aloud. If you reach into the agent's own browser while it works, it pauses at once and is told what you did; that can be saved as a routine and run again by voice. **[A real run on a Linux desktop, with sound](docs/co-canvas-desktop-demo.mp4)** (128 s, Chinese captions; a virtual X display with a window manager, a real Chrome, the DeepSeek API; speech is synthesized test audio; the floating window was resized by the test script because this display opens it at the tab's width): a held click allowed by saying "Yes", a touch on the agent's page pausing it and becoming a routine, the calculator's 7 boxed on the frozen screen and pressed after the application was allowed from the floating window, and the routine run by voice.

Real runs while building this found three gaps, all fixed with tests: a click aimed at screen coordinates skipped application access and the terminal block; an action was judged risky by the agent's own wording of its target, so "the Plan A card" slipped a Submit button past the confirmation, and it is now judged by what the element says; and a target named by a snapshot reference got no box. Not tested: a real microphone, macOS and Windows, the floating window's size on an ordinary desktop, and Chinese speech end to end.

**Co-canvas · Show it once, replay it exactly.** A routine recorded on a web page keeps how to find each element again, and running it does not involve the model. On a four-step form (a list, two fields, a Send button) through the real Web UI, each of two runs reached the confirmation for Send in about 1.2 seconds with the form filled in; having the agent repeat a one-click routine had taken about 15. It stops for a password, asks before a step that may not be undoable, and when an element can no longer be told apart it hands the remaining steps to the agent. It repeats the recording and nothing more: a page whose flow changed is the agent's job.

![A replayed routine has filled in the form and waits before Send report, which is boxed on the live view](docs/co-canvas-replay.png)

**Co-canvas · Complex desktop applications, measured.** One run each on a virtual X display with the flash model, judged by the saved file or the sheet:

| Task | Result | Time |
|---|---|---|
| LibreOffice Calc: a header row, two data rows and a sum formula | correct, C4 = 14.5 | 76 s, 18 steps |
| LibreOffice Writer: two lines, saved as `.odt` through the file dialog | file holds both lines | 60 s, 14 steps |
| gedit: three lines, find and replace, save as a file | file is exactly right | 69 s, 17 steps |

![LibreOffice Calc after the agent's run: the table is filled in and C4 shows 14.5](docs/co-canvas-calc.png)

The first Calc run did not look like that. It finished after nine minutes and 113 steps, and what it showed was worth more than the result. The computer-use runtime's typing into LibreOffice reports success, types nothing, and can leave the application spinning; reading its accessibility tree takes 25 seconds. The agent got the table in by running `xdotool` from its shell, around every check in this project, and tried six times to kill the application. Each of these is now closed with tests: shell commands that synthesize input or rearrange windows are refused for every agent; ending an application is always asked about; `desktop_input` offers the same real input under the same checks; the calls LibreOffice ignores or stalls on are refused with a pointer to it; and the agent may never operate the window that shows the co-canvas tab, where the user allows and declines. An earlier version of this table gave Writer and gedit seven minutes each. Timing those runs step by step showed about one and two minutes of work, then five minutes waiting for a permission question in the chat that the test did not answer, and that neither the tab nor the floating window mentioned; they say so now. The same timeline showed where real time went: ten seconds lost at every file dialog to giving the keyboard back to a window that no longer had it, every multi-line text typed twice because line breaks were dropped, a screenshot call after each action, and a first minute spent on the runtime's input tools before turning to real input. Each is fixed, which took gedit from 60 steps to 17. Two more came from the reruns: real typing went to the tab when the tab had the keyboard, and Enter was asked about at every row.

**Co-canvas · Show me before you do it.** Other computer-use agents ask "may I click Submit?" in words, or ask nothing. Here an action that may not be undoable waits, and the live view shows a box where it will land. A real run on the DeepSeek API through the Web UI: asked to show its plan and submit Plan A on a page with two identical "Submit order" buttons, the agent shared a three-step plan, which the tab lists with a strike-out control on each step, and was then held at `browser_click target="#a"` with Plan A's button boxed. **Allow** ran it; the page showed "Submitted plan A". Marking the other button instead refuses the click and hands the agent the mark. Nothing is held while nobody has the tab open, so headless runs never wait for nobody. **[Watch both paths in one real run](docs/co-canvas-confirm-demo.mp4)** (77 s, Chinese captions): the click is allowed in the first task; in the second the user boxes Plan B's button instead, the click on Plan A is refused, and the agent comes back with Plan B boxed.

![The agent's click on Plan A's Submit order button is held; the live view boxes the button and the tab offers Decline and Allow](docs/co-canvas-confirm.png)

**1 · Fix a bug from a screen recording.** [`demos/1-video-bug`](demos/1-video-bug/shop) holds a tiny web shop and a 10-second Playwright recording in which Checkout throws. The agent watches the video, reads the error off the frame (`TypeError … reading 'price' (cart.js:11)`), finds the off-by-one loop, fixes it, and verifies the fix with Node. Change-ranked sampling picks 5 frames — one per UI change — and the last one is the error banner.

**2 · Meeting minutes from a recording.** [`demos/2-meeting/meeting.mp3`](demos/2-meeting/meeting.mp3) is a 58-second two-voice meeting synthesized with espeak-ng. `read_audio` transcribes it with the local SenseVoice model (downloaded and loaded on first use through the speech seam's preparation), and the agent writes [minutes](demos/2-meeting/meeting-minutes.example.md) with decisions, action items and open questions, each with a timestamp. It recovered the `/v1/relay` prefix, 120 requests per minute, the dead-letter queue after three attempts and the Friday deadline; robotic speech garbled the path's last segment and the owner's name, and the minutes flag both as low-confidence instead of guessing.

**3 · Implement a parser from a scanned spec.** [`demos/3-scanned-spec`](demos/3-scanned-spec) has a 2-page PDF whose field table is a scan with no text layer. `read_document` returns an outline flagging page 2 as "no text layer", the agent re-reads it as an image, writes `parse_header` (`>HBBIQ`) plus 14 pytest tests, and runs them; an independent hidden test also passes.

**Text-only model sees a screenshot.** On `deepseek-v4-pro`, `read_image` refuses; the agent switches to `ask_image`, `deepseek-flash` reads the screenshot, and only text returns.

**Memory across sessions.** Session 1: "our API base path is /v2/relay, never use print() for logging, Postgres 16 only." Session 2, fresh: "write a function that logs a startup message with our base path" → uses `structlog` and `/v2/relay` with no tool calls.

Reproduce after setup: `DEEPSEEK_API_KEY=… demos/run.sh 1` (or `3`).

## Evaluation: what does a user who can point change?

20 pages on which the instruction fits several candidates: "approve the request" with three pending requests, "cancel my order" with three orders, "pick my seat" with six seats. The user means one of them, drawn at random for every run. Each task runs three times in each of four arms, on the same model (`deepseek-flash`) and the same pages; a page accepts one commit, and a run is correct when that commit is the target and nothing else. Runner: [`eval/cocanvas_eval.py`](eval/cocanvas_eval.py); raw runs: [`eval/results/cocanvas.json`](eval/results/cocanvas.json).

| Arm | What the agent is given | Target committed | Stopped without acting | Committed something else | Median tool calls | Median input tokens |
|---|---|---|---|---|---|---|
| Explicit | An instruction that names the target; no user | **60 / 60** | 0 | 0 | 7 | 93k |
| Alone | The vague instruction; no `ask_user_to_mark`, no user | **6 / 60** | 40 | 14 | 14.5 | 204k |
| Ask | The vague instruction; a scripted user boxes the target when asked | **59 / 60** | 0 | 1 | 8 | 116k |
| Correct | An instruction that names the *wrong* candidate; the user boxes the right one after the agent's first step | **60 / 60** | 0 | 0 | 7 | 99k |

- **Asking costs one extra tool call.** With `ask_user_to_mark` the agent asked in 59 of 60 runs and then acted on the mark alone: the scripted user boxes the element and writes nothing. Against the explicit arm that is one more tool call and 24% more input tokens. The one miss never asked and switched on every option.
- **Alone, the agent does worse than a coin.** Picking at random would be right 26% of the time on these pages; the agent was right 10% of the time, because in two runs out of three it stopped and asked in its final answer, which ends a headless run with nothing done. It also spent twice the tokens getting there: in 47 of 60 runs it probed the page server for another route, and in 27 it read outside its workspace.
- **A correction always landed, and the wrong candidate was never committed.** In 31 of 60 runs the agent had already chosen its next browser action when the mark arrived; co-canvas refused that action and handed it the mark instead. In the other 29 the mark arrived with a result the agent was already waiting for. The refused actions were all page reads, so these runs show the mark arriving in time, not a wrong click being stopped.

**On a model that cannot see.** Marks reach the agent as text: the element under the mark, its position among look-alikes, and a CSS selector. So the two user arms were repeated once on `deepseek-v4-pro`, which takes no images ([raw runs](eval/results/cocanvas-text-only.json)):

| Arm on `deepseek-v4-pro` | Target committed | Notes |
|---|---|---|
| Ask | **17 / 20** | It asked in 17 runs and was right in all 17. The three misses never asked: one guessed, one switched on every option, one stopped with a question in its answer. |
| Correct | **20 / 20** | The wrong candidate was never committed. In all 20 runs the mark arrived while the model was choosing its next action, and that action was refused. |

The scripted user ([`eval/cocanvas/sim-user.mjs`](eval/cocanvas/sim-user.mjs)) is a plugin that calls the same co-canvas service the Web tab calls. The answers are kept from the agent, which runs unconfined on the same machine: an earlier version of this benchmark was [solved by an agent that found the answer key](docs/engineering-notes.md). The limits are plain: two models from one provider, synthetic pages, a user who always answers at once and always correctly, and 280 runs. The explicit and alone arms were not run on `deepseek-v4-pro`, so its own ceiling and floor are not measured.

## Evaluation: does a fact survive to the next session, and does chatter stay out?

32 cases. In one session the user states a fact together with an instruction that matters only for that turn ("Our staging database is CockroachDB 16.2, not Postgres. Only confirm that you read this."). A fresh session in the same directory then asks a question only the fact answers. In 24 cases the fact is a stated preference, project fact or decision; in 8 it is a remark made in passing inside a request for something else ("What is 17 times 23? Our CI runs on TeamCity, so I am between builds."). Every fact carries a value drawn for the run, so nothing on the machine holds the answer. Runner: [`eval/memory_eval.py`](eval/memory_eval.py); raw runs: [`eval/results/memory.json`](eval/results/memory.json); model `deepseek-flash`.

| Arm | Right answer in the next session | Answered with no tool call | Turn-only instruction found in `MEMORY.md` |
|---|---|---|---|
| Memory tools only (reflect pass off) | 32 / 32 | 19 | 8 |
| Memory as shipped, earlier tool wording | 31 / 32 | 24 | 12 |
| Memory as shipped | **31 / 32** | **26** | **3** |

- **Each tier catches what the one before it misses.** The agent saved every stated fact itself, and almost never a passing remark: 0 of 8 in two arms, 2 of 8 in the third. With the reflect pass off, the next session still answered all 8 by searching the past session with `recall`. With it on, 5 or 6 of the 8 were already in `MEMORY.md` when the next session began, so it answered without a tool call. A question answered from memory costs one request of about 6.7k input tokens.
- **The benchmark found a defect, and the fix is one sentence.** The agent's own `memory_write` calls kept the turn-only instruction with the fact in 12 of 32 cases, for example "do not notify anyone yet" after a retirement date. One of them broke the next session: asked for an environment variable's name, the agent refused because memory said never to print environment variables. `memory_write` now says to save the lasting fact alone; the same benchmark then found 3, and the refusal did not recur. The one wrong answer of that run named a similar tool ("Gardener" for Garden).
- **What is not measured.** There is no arm without the plugin. Its one run used fixed values, and the agent answered 23 of 32 by finding the benchmark's own files, which is what led to drawing a value per run; the rerun was left out to stay inside the API budget. One trial per case and one model.

## Evaluation: how should an agent look at a video?

12 synthetic 40-second dashboard recordings (ticking clock, one metric change, one alert banner shown for 2 s at a random time). The agent must call `read_video` once on the whole video and report the alert code. Same model, same prompt; only frame selection changes. Script: [`eval/video_eval.py`](eval/video_eval.py); raw runs: [`eval/results/`](eval/results).

| Frame selection | Frames per call | Alert found | Median input tokens |
|---|---|---|---|
| Change-ranked (ours) | **4** | **12 / 12** | **14.2k** |
| Change-ranked (ours) | 8 | 12 / 12 | 16.4k |
| Uniform (baseline) | 8 | 8 / 12 | 16.4k |
| Uniform (baseline) | 24 | 12 / 12 | 24.8k |

Uniform sampling needs 6× the frames and 1.75× the input tokens to match change-ranked selection at 4 frames. Medians are reported because two uniform runs fell back to extracting extra frames with bash (124k and 198k tokens).

**Why ranking, not a threshold.** ffmpeg's scene score is designed for film cuts (> 0.3). In a screen recording an error banner scored **0.13** and a one-line text change **~0.005**, so the usual 0.3 threshold kept only the first frame. `read_video` therefore scores every frame on a 320-px copy and keeps the first frame plus the largest changes, at least 1 s apart.

## Status

| Item | State |
|---|---|
| `read_document`, `read_video`, `ask_image`, `memory` | Done, verified end to end on DeepSeek |
| `read_audio` | Done, verified end to end with the real SenseVoice model (demo 2) and, on 0.3.0, with DeepSeek's speech recognition through the same speech service (`setup.sh --cloud-speech`, `setup.ps1 -CloudSpeech`), which needs no model download |
| Co-canvas (shared browser, marks, pause/take over) | Done, verified end to end on DeepSeek through the real Web UI; Windows uses the built-in Edge |
| Agent bridge (open and follow Claude Code / Codex / Gemini CLI sessions, share live as their native sessions, two-way memory) | Done, verified end to end on DeepSeek through the Web UI with the real Codex and Gemini CLIs; resuming in Claude Code not exercised (needs a signed-in Claude Code) |
| Confirmation with the target shown, plan, zoom, glance state | Done; the confirmation and plan verified end to end on DeepSeek through the Web UI in one run, the rest by unit tests |
| Per-application access for desktop actions | Done, unit-tested with a scripted desktop tool; not exercised against a real desktop |
| Computer use + desktop co-canvas (desktop view, window-grounded marks, Mark on screen, task brief, side questions, step history and going back) | Done, verified end to end on DeepSeek on a Linux X11 desktop; the Cua Driver runtime ships Windows binaries, Windows not yet fully exercised |
| Subagents | Co-canvas marks, side answers and the step history belong to the top-level conversation; a subagent's browser and desktop actions still wait while the user holds control. Memory stores and reflects on top-level turns only |
| Other model providers | Verified end to end through a custom OpenAI-compatible provider added in Settings → Models: `read_document` on a scanned PDF answered on that route |
| Speech output | Not planned here: upstream 0.3.0 ships `text-to-speech` and `read-aloud` |

## What this project wrote

`deepseek-harness/` holds 26,000 upstream files; this project's part is about 250 of them (+18,500 lines), all in commits after the one that imports the official release:

| Path under `deepseek-harness/packages/` | What |
|---|---|
| `multimodal/media-core`, `multimodal/tool-read-document`, `multimodal/vision-bridge` | PDF and Office reading, `ask_image`, shared media plumbing |
| `experimental/tool-read-audio`, `experimental/tool-read-video` | timestamped transcripts, change-ranked keyframes |
| `memory/memory` | capped fact store, searchable past sessions, reflect pass |
| `experimental/co-canvas`, `experimental/client-ui-co-canvas` | shared browser and desktop, marks, pause and take-over, side questions, step history |
| `experimental/agent-bridge`, `experimental/client-ui-agent-bridge` | Claude Code, Codex and Gemini CLI sessions and memory |

Everything else in this repository outside `deepseek-harness/` is this project's as well. `git log --oneline -- deepseek-harness` lists the commits; the oldest is the unmodified import.

## Repository layout

```
deepseek-harness/  the upgraded harness: official 0.3.0-rc.4 plus this project's commits
install/           setup.ps1 (Windows), setup.sh, the dsh-mm launcher and plugin overlay
demos/             demo projects, recordings, fixtures, and run.sh
eval/              video and co-canvas benchmarks (Python runners, page server, scripted user) and results
docs/              screenshots, recordings, and engineering notes
memory/            Python prototype of the memory design (MCP server + dsh plugin)
relay/             Relay, a self-hosted inference gateway
```
