# Changelog

## 0.15.1 — the user is never asked to repeat an answer
- **Replies recorded wherever Claude's shell is.** After Claude moved its shell into `ulit-job/` (to tidy temporary
  files), the plugin no longer found the project: replies were not recorded, every approval was refused, and the user was
  asked to confirm three times. The hooks and commands now find the project from any folder inside it.
- **Self-healing approvals.** If a reply was not recorded for any technical reason, the approval check reads the user's
  last message from the chat history itself.
- **Rule for the whole workflow:** Claude never asks the user to repeat or re-confirm an answer they already gave and never
  explains the plugin's technical problems to them.
- Live test (Sonnet, Desktop settings, shell inside the job folder): "no it is good" and "i confirm" approved at once,
  "no, cut the start" not. Self-test: 2 checks added.

## 0.15.0 — approvals in HyperFrames Desktop; film quality rules
- **Desktop approvals work.** Desktop adds text to every message (an app context block, notes, attachment lines); it is
  removed before the user's words are recorded or read. Before, a plain "approved" was never recorded there.
- **Animated text:** every word behaviour shows its word; a scene with an element that never appears is refused;
  multiplied words are few, never pile up and leave with the next beat.
- **QA:** narration or captions that would fall behind the picture are refused; sensitive content visible in the
  recording must be listed and is shown in the plan for approval. Step labels leave with their page.
- **Enforcement:** ElevenLabs generation and `hyperframes render` on a job wait for the approvals; the stage 2 choices
  need the user's answer; a changed recording or a new analysis cancels approvals.
- **Bars:** browser tabs, address bar and taskbar can be hidden on request (`adjust --hide-bars`).
- The Stop hook accepts a request for a reply without a question mark (no more repeated reminders).
- **Approvals by meaning, not wording:** Claude judges whether the reply means yes (any wording or language) and records
  it with `approve`; no words are matched and none is ever asked for. The plugin checks facts only: a reply after the
  cleaned demo or plan was shown, and the current version. The user's exact words are saved with the approval. Inside
  Desktop only an `approve` command that does nothing else is allowed without a prompt.
- **Uploaded recordings:** "clean this video" now starts the ULiT workflow when the project holds a recording.
- **Animated text always; voice optional on top.** Kinetic typography and kinetic captions are used in every film; an
  ElevenLabs voice can be added and is the only optional part. Plain captions are gone (`narration none` now means
  animated text). A missing ElevenLabs connection never removes the animated text.
- **Recommended duration:** at stop 2 Claude recommends the film length from the cleaned demo (half again, 45–90 s more,
  rounded to 15 s: 2:00 → 3:00) and the user accepts or chooses another (`--duration recommended`).
- **Highlights follow the recording:** a ring (and its label) ends the moment the action moves to another field or button,
  a scroll, a page or a dialog, after at least 0.8 s; typing in its own field keeps it. Zooms are no longer held past the
  next action elsewhere. Measured on the test film: a ring that stayed 4.4 s through clicks and typing elsewhere now ends
  after 0.9 s, at the next click.
- **Results appear in HyperFrames Preview:** after the cleanup the cleaned demo, after production the finished film
  (still editable) become the project's main video, so the user never has to find a file. Their own main file is kept
  in `ulit-job/original-index.html` (`show original` puts it back; `show cleaned|final` switches).
- Self-test: 15 checks added.

## 0.14.1 — zooms keep the taskbar out; clearer voice setup
- **Camera:** fixed bands of the recording (browser tabs and address bar, operating-system taskbar) are detected as
  persistent edges, and zooms stay between them unless the target is inside a band. Before, a zoom on anything low on the
  page pulled the taskbar into the frame.
- **ElevenLabs:** every connector entry is read (a second, unauthenticated entry no longer hides a connected one), and the
  plugin now gives numbered sign-in steps (claude.ai connector, then `/mcp` in a terminal; Desktop chats cannot sign in).
  The skill asks for one take per line (the tool's default of two doubles the credits).
- Self-test: 2 checks (bands and zoom, connection reading).

## 0.14.0 — kinetic typography and animated text narration
- **Kinetic typography** in story scenes (`word` elements): one type scale (kicker, hero, title, lead, note), text column
  with `under` stacking, behaviours that act out meaning (rise, draw, assemble, stretch, multiply, squeeze, drop, sag,
  wobble, jumble), letter-wise exits and a beat-level `clear`. Used together with the cards, icons and counters, never
  instead of them; the story skill says when and how.
- **Third narration mode "animated text"** (`narration text`), no voice service: every line is a kinetic caption that
  rises word by word on a light card; `voice.emphasis` key words carry the `voice.mood` (tension red with a shake,
  relief logo gradient with a lift, neutral teal). Offered at stop 2 next to voice (ElevenLabs) and plain captions.
- Self-test: 2 checks (word engine, kinetic captions).

## 0.13.0 — fixes from the end-to-end test, recording length limit
Found in a real end-to-end run (HyperFrames Desktop's launch setup, 54-min Teams recording):
- **Production plan showed wrong times** ("10:32", a "NaN" row, step times of the uncut demo): `plan` passed the wrong
  object to the plan writer. It now passes the fitted demo with its fit report, and step times on the fitted demo.
- **Quality checks fought the target duration**: the explanation-density rules were measured on the long uncut demo, so a
  2:30 target forced 37 explanations whose narration made 2:30 impossible. With a target, the rules measure against the
  demo's share of it; a long gap is only a blocker when the demo already fits. `qa` and `plan` judge the same way.
- **Quality messages say what to change**: how many explanations or words to add or remove, and which stretch of the demo
  has no explanation (Claude no longer has to read the plugin's code to find out).
- **Guard refused harmless reads** (reading the job state with `2>&1`, or reading it and editing another file in the same
  line): the check now looks, per command segment, for a protected file being the target of a write; reads are free.
- **Recording length limit (9 min, `ULIT_MAX_MINUTES`)**: longer recordings are refused with a plain explanation;
  `start --part a-b` cuts the chosen part (stream copy, instant) and `preview` makes one overview picture with times.
  Keeps time and tokens predictable. Self-test 34 → 36 checks (earlier changelog counts were overstated).

## 0.12.3 — approvals: only a plain approval of what is waiting
- Reported: "Is this approved?", "Approved, please trim the intro" and "I approve the production plan" (during cleanup
  review) each approved the cleaned demo. Root cause: approval was "an approval word and none of a few blocked words".
  Now it is an allow-list: a message counts only if every word is an approval word, a polite filler, a "carry on" word
  or the name of a deliverable; questions never count; a message naming the other deliverable leaves it pending (the
  hook says so); Desktop's appended "[ability …]" text is ignored. Anything else → Claude asks the user to confirm.
- The negation list now matches whole words only ("ne" no longer matches "next", "pas" no longer "passons").
- The approve command (fallback) applies the same target check. Regression cases fail on 0.12.2 and pass now.

## 0.12.2 — fixes from review
- **A refusal no longer counts as approval.** "I have not approved it yet", "I haven't approved it", "never approved",
  "je ne valide pas", "je n'approuve pas" were read as approval (the negation list only knew "not yet", "no", "don't")
  and advanced the job. Any negation now cancels an approval word (English and French, straight or curly apostrophe).
- **Switching HyperFrames plugins back on restores the user's own settings.** "off" records each entry's earlier value
  (absent / on / off) the first time; "on" puts back exactly those values (a plugin the user had switched off stays off);
  entries ULiT never changed are left alone. A second "off" does not overwrite the record.
- The self-test no longer writes into the user's real `~/.ulit-video` (all its child processes use a temporary folder;
  a test-written `desktop.json` on the development PC was removed). Regression cases added; both fail on 0.12.1.

## 0.12.1 — one-time offer to switch off HyperFrames' overlapping plugins
- The first time the plugin runs inside HyperFrames Desktop with those plugins on, the message hook asks Claude to offer,
  once, to switch them off (yes → `setup --hyperframes-overlap off`, no → `keep`). The answer is remembered per user in
  `~/.ulit-video/desktop.json`; a plugin update that adds new names asks again for those only. Never outside Desktop,
  never twice in a chat. Self-test 34 → 35 checks; real Desktop-style session: Claude answered, then asked once, ran no
  command.

## 0.12.0 — HyperFrames Desktop: overlapping plugins and stronger guards
- `setup --hyperframes-overlap off|on` (`/ulit-tutorial:setup hyperframes-off|on`): switches Desktop's overlapping plugins
  (moment-film, workflow-language, workflow-recipes, hyperclipper, voiceover, channel-style) off or back on in the
  user's Claude Code settings (`enabledPlugins` "<name>@inline": false, the switch Desktop's Claude Code honours, also
  with Desktop's own `--settings`); only those entries change; a malformed settings file is never rewritten.
- The guard refuses competing skills from the user's first ULiT request (`.ulit/intent.json`, 6 h or until a job
  starts or `release`), and also refuses reading their files (PreToolUse now watches Read; ~80 ms per read).
- A Storyboard ability appended by Desktop to the user's message is set aside for ULiT work (message hook).
- While a job is in progress, edits to other files of the project ask the user first (`ask`).
- New command `release` (another kind of video in this project, after the user confirms). Self-test 28 → 34 checks.
- Real Desktop-style session: with the six plugins off and a Storyboard ability in the message, Claude used only
  ulit-demo-to-video, wrote no storyboard and ran the analysis and cleanup.

## 0.11.1 — your own edits to the plan document are kept
- The plugin keeps an exact copy of the production plan it wrote (`ulit-job/plan-generated.md`). If the user edits
  `production-plan.md` by hand, their changed lines are listed for Claude (`plan-user-edits.md`, also announced by the
  message hook), `plan` refuses to overwrite the document until they are carried into `story.json`
  (`plan --edits-applied`), and an approval of a hand-edited document is not recorded. Line-ending-only changes are
  ignored; Claude cannot edit the reference copy. Self-test 26 → 28 checks.

## 0.11.0 — approvals recorded automatically
- When the user explicitly approves the current version in chat ("approved", "go ahead", "je valide"…), the message
  hook records the approval in `job.json` itself (same rules as `approve`, now shared in `lib/workflow.mjs`) and
  advances the stage; Claude no longer has to remember a command. A bare "ok"/"yes", vague replies, revision requests,
  several jobs waiting, and approvals naming an older plan version are not recorded.
- `plan` records what the document was generated from (story.json, voice/captions and duration, version number). An
  approval of a plan out of date with any of these is refused, and `produce`/`voice-lines` refuse when voice or duration
  changed after approval (also closes the `story-mode`/`narration` after-approval gap).
- `approve` stays as a fallback where hooks don't run. Self-test 22 → 26 checks.

## 0.10.1 — voice or captions asked at the storytelling stop
- The voice/captions question moved from the start of the job to stop 2 (`story-mode … --narration none|elevenlabs`),
  with the other storytelling choices: cleanup uses neither. `plan` asks for it if it is missing.
- ElevenLabs is checked only when the user chooses a voice (`voice-status`) or asks for it (`setup --voice`); the
  default setup check no longer calls `claude mcp list`. Audio is still generated only after the plan is approved.

## 0.10.0 — adaptive two-phase editing
- **Phase 1 (cleanup) is diagnosed and minimal.** No target duration and no speed changes: only screens that stay
  still longer than the pace rule (3 s, except the reading moment after a result), loading and waiting, blank or paused
  screen share and parts outside the product/workflow are removed, each with its reason in `cleanup.md`. A recording
  that already follows the rule passes through untouched ("already clean"; an untouched full-frame H.264 MP4 is copied,
  not re-encoded). Measured: a clean 4:14 demo stays 4:14 (was sped up to 3:00); a 29 s recording stays 29 s (lost
  its last 3.9 s and was partly played 2.5×); 20 s of inserted pauses are removed exactly; a 54-min Teams meeting → 8:19.
- **Dimmed product recognised** (modal dialogs, fades, darker headers) by its layout, not only by brightness: on the
  Teams meeting 247 s were wrongly treated as "no product" before, including the "Envoyer les CGV" dialog.
- **Phase 2 (duration) at stop 2:** `story-mode … --duration 2:30|natural` / `duration`. The production plan shows the
  time budget (opening + demo + ending) and fits the demo in priority order: waiting faster, long waits shortened,
  clicks ≤ 1.5×, typing ≤ 1.25×. Steps are never removed and keep the time their narration needs; when the target is
  too short the plan gives the honest minimum and the user's options. Production renders `fitted.mp4` from the
  original recording (step frames verified identical to the source).
- `clean --target` removed (duration is phase 2). Self-test 18 → 22 checks.

## 0.9.0 — HyperFrames Desktop
- Requests to turn a recording into a tutorial (English or French, with a video in the project or named in the message)
  are steered to `ulit-demo-to-video` instead of HyperFrames' own video skills; the same reminder accompanies every message
  while a job is in progress.
- While a job is in progress, HyperFrames' whole-video skills (moment-film, storyboard, reverse-any-video, viral-clone…)
  are refused; reference skills (hyperframes, hyperframes-cli, registry, media-use, figma) stay available.
- Inside HyperFrames Desktop an approval in the user's own words is recorded without a dialog (Desktop runs without
  dialogs turn "ask" into a refusal). Without the user's words it is still refused.
- Sharper skill and plugin descriptions; `/ulit-video` shortcut (personal skill installed by setup) for Desktop's `/`
  menu, which does not list plugins; setup reports whether the plugin is installed for the user (Desktop needs that).
- README: "In HyperFrames Desktop" (tick the plugin once per project), public install with `--scope user`.

## 0.8.1 — public release
- Sound effects are now only CC0 (Kenney), original ULiT synth sounds and a generated whoosh, so they can be redistributed.
- Node is found automatically (also HyperFrames Desktop's own copy); the multilingual speech model installs on first use;
  `/ulit-tutorial:setup`; README for first-time testers.

## 0.8.0 — guided workflow with hooks
- Stages: cleanup review → story choice (user or Claude writes) → plan draft → plan review → plan approved → produce.
- `storytelling/production-plan.md`: the complete production plan (concept, opening beat by beat with narration,
  on-screen text and animations, demo chapters with explanations and emphasis, full script, style, durations, feedback
  log); versions kept in `storytelling/versions/`; `storytelling/my-story.md` template when the user writes it.
- Plugin hooks: stage context at session start and on every message; approvals only from the user's own words after
  presentation (plus a confirmation dialog where shown); job files, evidence and the generated plan protected; direct
  build/render blocked; a turn cannot end without asking while something waits for the user.
- User-only commands `/ulit-tutorial:approve`, `/ulit-tutorial:video-status`.

## 0.7.0 — optional voice
- Each video asks "voice or captions only?" (`start --narration`, `narration`). Captions-only videos need no voice service.
- Voice through the user's ElevenLabs connection in Claude Code (hosted MCP, OAuth) with `voice-status` / `voice-lines`,
  or an optional API key (`setup.mjs --elevenlabs-key`). Lines are cached by text, so unchanged lines are not paid twice.
- Local Kokoro voice and its Python requirement removed.

## 0.6.0 — verified elements, step-driven camera
- Exact UI element per explained step (`locate.mjs`), proof sheets with a coordinate grid, Claude verification (`ulit.mjs focus`).
- Camera zooms only on steps marked zoom (typing / unreadable text); otherwise wide and still. Rings end when the screen changes.
- Camera and overlays share one coordinate system (letterbox fix).

## 0.5.0 — action-driven demo, explanations, first-time-viewer story
- Action timeline with boxes (typing, clicks with a response, dialogs, navigation); speed ramps (typing ≤ 1.25×, actions ≤ 1.6×, travel 2.5–4×).
- Step callouts, focus rings, chapter cards; narration on steps.
- Story order context → problem → stakes → solution → bridge; product-context.md; marketing principles bundled.
- `ulit.mjs qa` quality gate; steps anchored to original-video times.

## 0.4.0 — business workflow with approval gates
- `ulit.mjs` job: analyze → clean → approve cleanup → story → overview → approve story → produce.
- Any length and meeting recordings: product-area crop, camera-tile and black-frame removal, local transcription.
- Tools from HyperFrames Desktop first; marketplace manifest.

## 0.3.0 — storytelling scene engine
- `story.mjs` scenes (elements + timed actions + camera), kit LightBrandBackdrop, logo-gradient accents, subtitles, `ulit-story-concept` skill, native render.

## 0.1–0.2 — prototype
- Edit plan → HyperFrames project, camera keys, title cards. See `docs/history-v0.1-v0.3.md`.
