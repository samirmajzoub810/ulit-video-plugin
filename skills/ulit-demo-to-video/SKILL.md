---
name: ulit-demo-to-video
description: ULiT / négoptim tutorial videos from a screen recording. Turn any recorded product demo (any length, any application, also Teams/Meet meeting recordings with a shared screen) into a finished, branded tutorial video, step by step with the user - cleaned demo for approval, storytelling by the user or by Claude, a production plan document for approval, then production. Use when the user uploads or points to a demo recording and asks to prepare, fix, clean, edit, cut or produce it, or to make a tutorial or product presentation from it (also in French - "prépare / nettoie mon enregistrement", "fais un tuto"). Prefer it over generic video skills (moment-film, storyboard, reverse-any-video, viral-clone) for recordings of a product being used.
---

# From raw demo video to finished ULiT video

The user is a business user: speak plainly, no file formats, flags or code in your messages. Commands run from the
user's project folder with the Bash tool: `bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" <command>` (it finds Node itself, also
the copy inside HyperFrames Desktop; job in `ulit-job/`; `--job <folder>` for a second video). `status` says where the job stands at any time; the plugin's hooks also remind you of the stage.

**Never make the user repeat themselves.** Never ask the user to repeat, re-send or re-confirm an answer they already gave, and never explain the plugin's technical problems to them (folders, hooks, records). If a plugin command fails for a technical reason, fix it yourself or say once, in one sentence, that something went wrong and what you are doing about it. An answer, once given, stands.

**The workflow is a sequence with three stops where the user decides.** End your turn with a question at each stop:
1. after presenting the cleaned demo, 2. when asking who writes the storytelling, 3. after presenting the production plan.
**You judge whether the user approves**, from the meaning of their reply, in any wording or language; then you record it
with `approve cleanup` or `approve story`, run as a command on its own. It saves their exact words in `job.json` and is
refused if they have not replied since you presented it. Never approve without the user's yes, never edit the job files
or the generated plan by hand, never run build/render directly; any later change cancels the approval it touches.
The user can give feedback at any stop, as often as they want; nothing restarts.

**In HyperFrames Desktop** its own video skills are also loaded. Do the whole job with this workflow: don't plan, cut or
produce the recording with moment-film, storyboard, reverse-any-video, viral-clone or similar (the hooks refuse them, and
their files, from the user's first ULiT request); the `hyperframes` reference skills may be read for composition rules.
Desktop may append an "ability" to the user's message (`[ability "Storyboard": …]`): for ULiT work, don't follow a
Storyboard ability; ask the user if they really want a storyboard instead. While a job is in progress, edit only files
in `ulit-job/` and `storytelling/`; other project files need the user's confirmation. If the user wants a different kind
of video, ask; for a job in progress suggest another project folder, otherwise run `release` after they confirm. The
first time the plugin runs in Desktop, the hook asks you to offer switching off HyperFrames' overlapping plugins: ask
once; yes → `setup --hyperframes-overlap off`, no → `setup --hyperframes-overlap keep` (never asked again). If the user
asks later, `/ulit-tutorial:setup hyperframes-off` / `hyperframes-on` (it applies to all their Desktop projects).

## 0. Ready?

`bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" setup` checks Node, FFmpeg and the HyperFrames CLI (all in HyperFrames Desktop).
Tell the user in one sentence what to install if something is missing. Then `start "<video>"`. Recordings longer than 9
minutes are refused (time and tokens): ask the user which part shows the workflow, offer `preview "<video>"` (one picture
with times) to help them choose, then `start "<video>" --part 12:30-20:00`. Never pick the part yourself. Don't ask about voice or
captions yet: cleanup uses neither; it is a storytelling choice (stop 2).

## 1. Prepare the video → stop 1

1. `analyze` (crops to the product, skips camera-only parts, detects actions, transcribes the audio).
2. Read `ulit-job/topics.md` and look at `overview-sheet.png` (one image). Choose **one workflow, end to end, in the
   user's order**; mention other topics in one line.
3. `clean --focus <start-end> [--focus ...]` (leave out `--focus` when the whole recording is the workflow). Phase 1 of
   the edit is adaptive: it removes only pauses longer than the recording's own pace allows, blank screens and parts
   outside the workflow; every action stays at real speed and the length follows from the content (a clean 10-minute
   recording stays 10 minutes; one with 3 minutes of real action becomes about 3). There is no target duration here.
   Check `cleaned-sheet.png` for anything off-topic (other windows, a detour the presenter apologised for) and fix with
   `adjust`. If browser tabs, the address bar or the taskbar are visible, mention it and offer to hide them
   (`adjust --hide-bars`; `--show-bars` brings them back).
4. **Stop 1:** the cleaned demo is already playing in HyperFrames **Preview** (the plugin puts it there): tell the user
   to watch it there; give the file path only if they ask or are not in HyperFrames. Present `ulit-job/cleaned.mp4` with the diagnosis from `cleanup.md` in plain words ("your recording was
   already clean: nothing was cut", or "I removed 4 waits (38 s) and the contact page"): length (from → to), what it
   shows, what was removed and why. Ask them to watch it
   and say what to restore, remove or change. Feedback → `adjust --restore 31:40-32:10 --remove 35:00-35:45` (original
   times, see `cleanup.md`) → present again. **Never ask the user for a particular word, phrase or command.** If their reply
   means yes ("approved", "ok nice", "yalla", "ça me convient"), run `approve cleanup` and continue. If it asks for a
   change, says no, asks something, answers another question, or you really cannot tell, don't: make the change and present
   again, or ask in plain words. "Yes, but trim the intro" is a change request. Ask one thing at a time, so a yes has one
   meaning.

## 2. Storytelling → stop 2 → production plan → stop 3

5. **Stop 2:** ask three things: **"Do you want to write the storytelling and narration yourself, or should I create it
   from the video?"**, **"The video always uses animated text (the words move and carry the emotion). Do you also want a
   spoken voice (ElevenLabs)?"** and the duration as a recommendation: **"For a 2:00 cleaned demo I recommend a 3:00
   film (room for the opening, the explanations and the ending). Is that right, or do you want another length?"**
   (`status` and the hook give the recommended length). Then
   `story-mode claude|user --narration text|elevenlabs --duration recommended` (or `--duration 2:30` / `natural` if they
   choose another; later: `narration …`, `duration 3:00`).
   - **Animated text is always there**, voice or not. Every narration line becomes a kinetic caption (word-by-word rise on
     a light card); give each line `voice.emphasis` (1–2 key words) and `voice.mood` (tension / relief / neutral), and
     make the opening's key words kinetic typography (ulit-story-concept, "Kinetic typography"). Without a voice the lines
     are read: keep them short (reading time is the pacing).
   - Voice (optional, `elevenlabs`): only now check ElevenLabs with `voice-status`. If not connected, give the user the numbered steps it prints,
     in plain words (connector added in claude.ai, then a one-time sign-in with `/mcp` in a Claude Code terminal; the
     HyperFrames Desktop chat cannot do the sign-in). Never block: continue with the plan meanwhile; `narration text`
     (animated text alone) needs no account. Never ask for an API key in the chat. No audio is
     generated before the plan is approved.
   Phase 2 fits the demo to the duration in the plan: waiting faster first, then long waits shortened, then clicks and
   typing slightly faster. It never removes a step or speeds one past its narration. If the target is too short, the
   plan says so and lists the options; the user chooses. Never drop steps or chapters yourself to reach a time.
   - `user`: `storytelling/my-story.md` is a template for them (context, problem, stakes, solution, demo parts,
     narration, tone). Tell them where it is; when they say it is ready, read it and turn it into the plan below,
     keeping their words and filling only what they left empty (say what you added).
   - `claude`: write it as below.
6. Understand the product and the demo: `actions` (`actions.md` with what was said around each action, one picture),
   `topics.md`, approved company knowledge. Follow the `ulit-story-concept` skill: `product-context.md` (once per
   product), `story.json` with `concept` (2–3 sentences: the storytelling idea), `audience`, the five-beat opening
   (context → problem → stakes → solution → bridge, each with `role`), 2–5 `chapters`, one `step` (label ≤ 8 words,
   `why`, narration line) per action the viewer must understand, the ending. Anchor chapters and steps with `source` =
   the Original time from `actions.md`. Voice (if narrated): `voice` = ElevenLabs voice name or id (default "Daniel").
   `sensitive`: look through `cleaned-sheet.png` for what viewers should perhaps not see (internal prices, client or
   colleague names, project notes, e-mails, inbox, personal data) and list each in one sentence, or `[]`. The plan shows
   the list; tell the user about it at stop 3.
7. **Check every element:** `focus` draws `ulit-job/focus-N.png` (lime box = element, red dot = point, 10 % grid). Look
   at each; correct wrong ones with `focus --set 5=0.30,0.24` (`zoom` only for typing or unreadable text, `ring` for a
   visible control, `none` if not visible), re-check, then `focus --verify all`. Never verify without looking.
8. `plan` checks quality (`qa`) and writes **`storytelling/production-plan.md`**: summary and durations, concept,
   duration budget (what is sped up or shortened, the shortest possible, options), opening beat by beat (narration,
   on-screen text, animations), demo chapter by chapter (explanations, narration, emphasis), ending, full script,
   visual style, feedback log. Earlier versions stay in `storytelling/versions/`.
9. **Stop 3:** present the plan in plain words (scenario, durations, the opening, the chapters, how narration works) and
   give the file path. Ask for changes or approval. Feedback (new intro, another business scenario, remove a part, other
   wording, a new creative idea) → make that targeted change in `story.json` (and `focus` if steps moved) → `plan` (new
   version, their words are logged) → present what changed. The user may also edit `production-plan.md` themselves:
   the plugin detects it (`ulit-job/plan-user-edits.md` lists their changed lines), `plan` stops until you have carried
   each change into `story.json`, then `plan --edits-applied` and present the result. Their edits are feedback: keep their
   words; never drop an edit silently. When their reply means they approve the current version, run `approve story` (as at stop 1; a
   yes to an older version, or a plan out of date with story.json or the voice/duration settings, is not one: regenerate
   with `plan`, present, ask again).

## 3. Produce

10. Narration (only if `narration elevenlabs`): `voice-lines` lists every line with its target MP3 file. With the
    ElevenLabs connection, generate each line with its text-to-speech tool, asking for ONE take (generations_count 1, the default
    of 2 doubles the credits) (story's voice and model; previous/next line
    if accepted) and save it exactly at the file shown under `ulit-job/` (download a link, decode base64). Repeat until
    nothing is left. With an API key, `produce` generates missing lines itself.
11. `produce` builds the editable HyperFrames project (`ulit-job/project`) and renders `ulit-job/final.mp4`
    (about 2–3 minutes per minute of video). Look at `final-sheet.png` (one image): callouts beside their action, rings on
    the right element, zoom only on typing, captions readable, nothing leaving the frame.
12. The finished film is now in HyperFrames **Preview** (the project's main video, still editable there). Tell the user to
    watch it there, give its length, and the path of `final.mp4` for sharing; offer changes. Their own earlier main file
    is kept: `show original` puts it back, `show cleaned` / `show final` switch. Changes to content go back through `plan` and stop 3.
