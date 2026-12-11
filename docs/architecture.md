# Architecture and implementation

## Status

This started as a prototype (v0.1–v0.3) and is now the ulit-video-plugin repository. It contains two local plugin manifests, two skills, a HyperFrames project builder, an action detector, optional narration and cutter helpers, and example plans. HyperFrames Desktop installation plus plugin operation has not been validated on a clean machine.

Version 0.3 (2026-12-11) adds the storytelling layer. The current reference output is `out/meetily-v4-story.mp4`, a **native HyperFrames render** of `work/meetily-v4/project`, built entirely by the plugin from `work/meetily-v4/plan.json` (no one-off scripts). The earlier native-render failure was FFmpeg not being visible to HyperFrames; `scripts/render.mjs` sets `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH` to the bundled build. Outputs before v4 (`meetily-v3-preview`, `meetily-creative-reference`, `meetily-moneyprinter-demo`, `moneyprinter-animation-test`) were Pillow/FFmpeg re-drawings or external-tool tests and are superseded.

### Version 0.3 changes (from the owner's review of v3)

| Owner requirement | Before | Now |
|---|---|---|
| Creative, humorous storytelling with a metaphor chosen per problem (Q4) | Two static title cards; creative attempts were one-off scripts | `skills/ulit-story-concept` (problem → 3 scenarios → pick → storyboard rules: every beat changes the picture, escalation, gag, handoff, callback) and a scene engine `scripts/story.mjs` (elements + timed actions + camera over a wide world) |
| Same identity as Assortment / A2A / Coach (Q2) | Plain off-white stage, small top-left headline, small framed demo | Kit LightBrandBackdrop (`backdrop.svg`), centred word-rise headlines, 1600×900 demo frame, kit Subtitles pill, light end card |
| Text uses the logo colours (Q3.3) | Dark olive→teal accent; opening headlines without accent | Accent phrases and kickers in the logo gradient lime→green→teal→cyan (`brand.css`) |
| Hook / problem / solution / demo narration (Q3.1) | Generic sentences | Rewritten `marketing-script.md` (fragments, deadpan, question turn, callback) ; narration subtitles synced to the measured voice |
| Improvements must live in the plugin (Q3) | Per-video scripts | Everything is plan → `build.mjs` → `render.mjs` |

## Version 0.8: guided workflow enforced by hooks (2026-12-11)

`lib/workflow.mjs` holds the stages and the approval-evidence rules shared by `ulit.mjs` and the hooks. Evidence: the
UserPromptSubmit hook records real user messages in `<project>/.ulit/turns.jsonl` (system notifications ignored);
`approve` needs the last user message after the stage started to be a short, clear approval (code, commands and paths
are ignored when reading it), consumed once. Hooks (`hooks/hooks.json`): SessionStart and UserPromptSubmit inject the stage;
PreToolUse denies approvals without evidence (deny holds in every permission mode) and otherwise returns "ask" (a dialog
in interactive modes; refused in non-interactive runs), denies edits of job.json, `.ulit/` and the generated plan, and
denies direct build/render on a job; Stop blocks a waiting turn that does not end with a question (once per turn).
Tested in real Claude Code sessions (claude -p --plugin-dir): stage known without `status`, approval refused, waiting
turn turned into a question. Not yet tested: HyperFrames Desktop in Auto and Full access modes. Codex has no hooks:
there the command's own checks apply and approvals are marked "agent-reported".

## Version 0.7: optional voice (2026-12-11)

Narration is a per-video choice. Captions only: narration text stays on screen as captions, timed for reading (no service).
Voice: ElevenLabs through the user's Claude Code connection (hosted MCP at https://api.elevenlabs.io/v1/mcp, OAuth via
`/mcp`; the old local MCP server is deprecated). Scripts cannot call MCP tools, so `voice-lines` lists one MP3 per line
(file name = hash of voice + text) and Claude generates them with the connected tools; `produce` measures them. With an
API key (`ELEVENLABS_API_KEY` or `~/.ulit-video/config.json`) `produce` fills missing lines through the REST API.
`voice-status` detects the connection with `claude mcp list`. Local Kokoro/Python removed.

## Version 0.6: verified elements, step-driven camera (2026-12-11)

Owner review of v2: too many zooms, rings and zooms on the wrong elements. Causes found: the camera reacted to every
detected change (81 shots, zoomed 94 % of the demo); rings used the box of *what changed* (a dialog, a spinner, the first
typed letters widened to the right), not the element used; steps snapped to any action within 2.5 s; camera keys ignored
the letterbox offset used by the rings. Measured on the 12 first steps: ~6 rings on the right element.

- `locate.mjs`: element under a point by flood fill (same surface, text ignored) + label/ink fallback for small controls.
- `focus.mjs` / `ulit.mjs focus`: proposes each step's element, proof sheets with a 10 % grid, Claude corrects points
  (`--set n=x,y`) and verifies; stored in focus.json (outside the approved story). QA blocks unverified steps.
- `director.mjs directSteps`: zoom only on steps marked zoom; otherwise wide and still. CGV: 5 zooms, wide 87 % (was 81 / 6 %).
- Rings end when the screen changes; camera keys converted to the letterboxed element space like the overlays.

## Version 0.5: action-driven camera, explanations, first-time-viewer story (2026-12-11)

Owner review of v1 (CGV): demo slow, zooms random and brief, no explanations, story hard to follow. Measured: 30 zooms at
1.24–1.32× held ~1 s, 74 % of the demo wide, 2 typing moments detected, one narration line per 30 s.

- **Action timeline** (`scripts/lib/actions.mjs`): ~640 px detection on the product area of the chosen ranges only, with a box
  per action: typing, click (only if the screen responds or the change persists), dialog (newly opened), update, navigation,
  scroll, pointer (cursor/hover, low importance); edge noise dropped. CGV: 48 typing moments instead of 2; 170 s analysed in 3 s.
- **Speed ramps** (`clean.mjs`): typing ≤ 1.25×, other actions ≤ 1.6×, travel/waiting 2.5–4×; blank/paused screen-share moments
  and glimpses between them removed; crop = outer extent most frames agree on (fixes cut-off side panels).
- **Camera director** (`director.mjs`): typing → push-in to ~2× (limited by source sharpness) held through + 1.5 s, click ≈ 1.7×
  held 1.2 s, dialogs framed, pull back on page changes, holds ≥ 1.5 s, pans between nearby actions, cubic easing.
- **Explanations** (builder + template): numbered step callouts with an optional "why", placed beside the action and following
  the camera, lime focus ring on the field, chapter cards + chapter pill; narration on steps.
- **Story** (`ulit-story-concept`): context → problem → stakes → solution → bridge (roles checked), chapters and steps,
  product-context.md per product; marketing principles bundled in `references/marketing-principles.md` from the local
  `copywriting`, `product-marketing`, `marketing-psychology`, `copy-editing`, `humanizer` skills.
- **Robust anchors**: steps/chapters use original-video `source` times, converted to the cleaned timeline and snapped to actions.
- **QA gate** (`ulit.mjs qa`, required by `overview`): typing close-up coverage ≥ 70 %, holds ≥ 1.5 s, ≥ 1 explanation per 20 s,
  no gap > 25 s, ≥ 2 per chapter, demo narration 30–75 %, story roles present and ordered.
- Regression set: Meetily 29 s (full-screen app: no crop, 23.7 s cleaned) and the 54-minute CGV meeting.

## Version 0.4: the business workflow (2026-12-11)

Entry point: the `ulit-demo-to-video` skill ("fix my video"), driving `scripts/ulit.mjs`, a job with enforced gates:

```text
start → analyze → clean / adjust → [approve cleanup] → story.json → overview → [approve story] → produce
```

- **Any length / any app.** `analyze` crops to the product (meeting chrome and camera tiles removed), finds when the product is shown, detects actions inside it (Node port of the detector, no Python) and transcribes the recording's own audio locally (Parakeet via HyperFrames). It writes `topics.md` (minute by minute: product shown, actions, what was said) and one contact sheet. Tested on a 54-minute Teams recording: 2 min analysis + 8 min transcription.
- **Cleanup.** `clean --focus` keeps action moments of the chosen workflow, cuts pauses, off-topic parts and blank/black screen-share moments, tightens with an overall speed-up of at most 1.5×, and renders a cropped `cleaned.mp4` + `cleanup.md` (original ↔ cleaned times) for the user. `adjust --restore/--remove` applies feedback (original-video times). 54:21 → 3:30 in 18 s.
- **Gates.** `approve` stores a fingerprint of the approved `cleanup.json` / `story.json`; `overview` needs an approved cleanup, `produce` needs both; any later change cancels the approval.
- **Overview.** `overview.md`: scenario, story / demo / ending / total durations, narration. The agent writes `story.json` (story-concept skill); demo segments use cleaned-video times.
- **Produce.** Narration via `hyperframes tts` (Kokoro), camera candidates from the cleaned demo, build, native render, contact sheet.
- **Tools.** `scripts/lib/tools.mjs` uses HyperFrames Desktop's bundled FFmpeg/FFprobe and CLI first. Skills call scripts through `${CLAUDE_PLUGIN_ROOT}`; `.claude-plugin/marketplace.json` makes the plugin installable; Desktop passes user-enabled Claude Code plugins to its agent (it reads `enabledPlugins` and runs with `--setting-sources user`).

Still open: local narration needs Python with `kokoro-onnx` (HyperFrames' own requirement; the plugin uses a private `.tools/kokoro-venv` when present; the first run downloads ~300 MB and may need a retry). The plugin has not yet been installed through the marketplace and run from inside Desktop's chat on a clean Windows account. Rendering takes about 5–6 minutes per minute of film.

## Workflow and components

```text
brief + raw MP4
  -> recording-edit skill and optional action detector / cutter
  -> edit plan, story, narration audio and camera keys
  -> build.mjs + camera.mjs + ULiT template and assets
  -> editable HyperFrames project (HTML, GSAP, media, plans)
  -> HyperFrames preview and export (target workflow)
  -> encoded video and audio review
```

- `skills/ulit-recording-edit/SKILL.md` directs the agent to identify useful actions and outcomes, preserve chronology and suggest cuts. `scripts/analyze-actions.py` uses FFmpeg and low-resolution pixel changes to propose events. These are approximations, not verified clicks. The optional external `tutorial-video-cut` script can generate a rough cut through `scripts/run-cutter.ps1`. It needs Python, a sufficiently complete FFmpeg build and an accessible copy of the cutter. Its license was not supplied with the folder.
- `skills/ulit-hyperframes-production/SKILL.md` guides brand, script, narration and composition. Its references cover marketing script and camera choreography. Creative ideation is described in guidance, but an open-ended story-to-animation generator is not yet implemented.
- `skills/ulit-story-concept/SKILL.md` drives the creative opening; `references/scene-vocabulary.md` lists the drawable elements and actions; `references/reference-films.md` records what the reference films do.
- `scripts/story.mjs` compiles a `story` / `outro` scene (elements, beats with voice and actions, camera) into HTML plus absolute-time animation operations; `assets/template.html` replays them on one seekable GSAP timeline (cameras, counters, typing and text swaps are pure functions of time, so any frame renders correctly).
- `scripts/render.mjs` renders natively with HyperFrames.
- `scripts/build.mjs` validates a JSON edit plan, copies the recording and assets, compiles source ranges into muted HyperFrames video clips, places captions, voice and effects, and writes the project. `scripts/narrate-piper.py` can produce measured voice takes with a separately configured Piper installation and voice model. The builder also accepts supplied audio.
- `scripts/camera.mjs` maps authored source-time camera keys to output time and makes candidate paths from detected events. `assets/template.html` uses a seekable GSAP timeline. `brand.css`, Quicksand, a light wordmark and kit sound effects provide the initial visual identity.
- `work/voice-v2/plan-v3.json` is the manually authored Version 3 example. `work/meetily-v3/camera-paths.json` holds compiled keys. `work/render-playback-v3.py` and `work/mix-playback-v3.py` were one-off FFmpeg/Pillow preview scripts. They are not a reusable HyperFrames renderer.

## Camera analysis and fix

Version 3 uses camera keys in **source seconds** for each kept segment. Each key gives the viewport center as normalized x/y and a scale. The builder maps those times to output seconds, accounts for playback speed and writes a path per clip. Repeating a pose creates a hold, and matching the ending and starting poses carries framing through a cut. The output frame interpolates x/y smoothly and scale logarithmically. It clamps the viewport to the source edges while captions remain in screen space. The authored Meetily path establishes the screen, moves toward file selection and import, returns wide, focuses on the transcript and pulls back.

The later creative demonstration is `work/mpt-demo/render.py`, a separate Pillow/FFmpeg opening that inserts an already rendered Version 3 video. It contains its own waveform drawing and concatenation logic and does not consume the structured camera plan. A separate simple image-zoom test used a repeating still. Neither provides the editable, action-to-result camera behavior. The first creative assembly also suffered timestamp issues. Its external tool is not part of the intended architecture.

The reusable builder now uses a single path representation for authored and automatically suggested moves. Authored paths must cover their source segment. The template evaluates camera pose from absolute timeline time, so seeking or rendering a frame computes the full state instead of relying on earlier animation callbacks. The improved skill requires the agent to author a wide → action → response → result → pullback path for the hero sequence and verify the project and encoded output. Automatic candidates remain a fallback and do not guarantee semantic understanding.

## What works and what needs work

- Existing short MP4s can be probed, trimmed and assembled. The optional cutter shortened a Meetily recording but left an unrelated action, demonstrating the need for semantic review.
- The v3 preview showed more intentional camera motion. Its coordinates and timing were manually selected. Automatic action detection does not reliably distinguish every click, typing event or result.
- Source audio is muted by the builder. Separate voice and effects tracks are supported. Real product claims and voice quality still need human or audio review.
- The light backdrop, wordmark, Quicksand and gradient accents exist, but the sample opening is simplistic. A creative-direction skill and generated, scene-specific animated openings remain to be built and evaluated across multiple products.
- This update was checked with Node validation, camera planner assertions and HyperFrames lint. Native exported frames, native audio and Studio playback are still unverified. Lint reports advisory nested-composition warnings.
- The local test used Node, Python, FFmpeg, a browser runtime and optional TTS dependencies. Their packaging and host integration are unresolved. The test runtime is not an installer and may not match Desktop's agent environment. Long renders need progress and recovery.
- Current product-brand assets and copied third-party dependencies require a distribution and license review. Generated content, narration and demo footage have their own usage terms.

## Reproduction and checks

Example build, from this folder:

```powershell
node scripts/build.mjs work/voice-v2/plan-v3.json ../demoimport.mp4 work/new-project work/meetily-actions-v2.json
node .runtime/node_modules/hyperframes/bin/hyperframes.mjs lint work/new-project
```

For another recording, prepare its own plan and optional actions file. Camera keys must start and end at the segment boundaries, use increasing source times and scales from 1 to 2. Cross-cut matching is a deliberate editorial choice. Inspect the compiled `camera-paths.json`, then render and inspect intermediate frames, audio, framing and cut boundaries in the actual MP4.
