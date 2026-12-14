# ULiT video plugin

Turn a recorded product demo into a professional ULiT tutorial video, by talking to Claude in HyperFrames Desktop or
Claude Code.

You give Claude a recording of any length (a screen recording, or a Teams/Meet meeting with a shared screen). Claude then
guides you through three stops where you decide:

1. **Cleaned demo.** Claude first diagnoses the recording, then removes only what isn't worth watching: long pauses,
   loading, black screens, the meeting window or desktop around the product, parts outside the workflow. Every action
   stays at real speed and the length follows from the content: a clean 10-minute recording stays 10 minutes, one with
   3 minutes of real action becomes about 3. `cleanup.md` lists every removal with its reason.
   *Stop 1: you watch it and ask for changes or approve.*
2. **Storytelling and duration.** *Stop 2: you choose* to write it yourself (a template is created) or to let Claude
   write it from the video, **voice, animated text or captions**, and **how long the final video should be** (or its
   natural length). The ElevenLabs connection is checked only if you choose a voice, and no audio is made before you
   approve the plan. To reach the duration,
   waiting is sped up first, then clicks and typing slightly; demo steps are never removed. If the duration is too short
   to keep every step, the plan says so and you choose (accept the shortest length, a shorter opening, or leave a chapter out). Claude writes the complete **production plan** in `storytelling/production-plan.md`: concept, business context,
   problem, solution, demo chapters, narration, on-screen explanations, animations and the time budget.
   *Stop 3: you discuss it* ("change the intro", "add a scenario", "remove that part") until you approve. Every version is kept.
   You can also edit `production-plan.md` yourself: Claude picks up your changes and puts them into the plan before
   anything else, so they are never lost.
3. **Video.** Claude produces the MP4 with animated text (kinetic typography), and a spoken voice if you want one (ElevenLabs, optional). The result has an
   animated opening in the ULiT / négoptim style, zooms only on typing, rings on the exact buttons and fields, chapter
   cards and an end card. The video stays editable in HyperFrames, and plays in its Preview as soon as it is ready (the cleaned demo too).

The plugin enforces this order with Claude Code hooks: nothing is approved before you have replied to what you were shown, and nothing is
produced before both approvals.

---

## Install (first time, about 15 minutes)

### 1. What you need

| What | Required? | Notes |
|---|---|---|
| Windows 10/11 64-bit | yes (tested) | macOS 13+ and Linux x64 should work but are **not tested yet** |
| [HyperFrames Desktop](https://hyperframes.studio/download) | yes | Free. Sign in with a free HeyGen account. Includes the video engine, FFmpeg and Node.js. |
| Claude Code with a Claude plan (Pro, Max or Team) | yes | Desktop offers an **Install Claude Code** button, or see https://claude.ai/code. Sign in once. |
| [Git for Windows](https://git-scm.com/download/win) | yes on Windows | Claude Code uses it for its shell, and it downloads the plugin. Default options are fine. |
| ElevenLabs account | no | Only for a spoken voice. Without it, videos use on-screen captions. |
| Disk and internet | — | About 3 GB free. The first video downloads about 1 GB (speech model, render browser), once. |

You do **not** need to install Node.js, FFmpeg or Python.

### 2. Check Claude Code

Open a terminal (Windows: "Terminal" or "PowerShell") and run:

```text
claude --version
```

If it isn't found, install Claude Code (Desktop's button or https://claude.ai/code), open a new terminal and try again.

### 3. Install the plugin

The repository is public, so no GitHub account is needed. Install it **for your user** (HyperFrames Desktop only sees
plugins installed that way):

```text
claude plugin marketplace add samirmajzoub810/ulit-video-plugin
claude plugin install ulit-tutorial@ulit --scope user
```

You should see `Successfully installed plugin: ulit-tutorial@ulit`.

### 4. Check the computer

Start Claude Code in any folder (`claude`) and type:

```text
/ulit-tutorial:setup
```

Claude runs the plugin's check. It should report Node.js, FFmpeg, the HyperFrames CLI and the plugin "installed for your
user" with ✓. Voice is optional and not checked here (type `/ulit-tutorial:setup voice` to check it too). If something shows ✗, the line says what to install. The check also adds a
`/ulit-video` shortcut for HyperFrames Desktop (a small personal skill in `~/.claude/skills/ulit-video`; delete that
folder to remove it).

### 5. Optional: voice narration

A spoken voice uses your own ElevenLabs account. Without it, choose **animated text** or captions: nothing to set up.

1. In claude.ai, open **Settings → Connectors** and add **ElevenLabs**, with the same Claude account as Claude Code.
2. Open Claude Code in a **terminal** (the HyperFrames Desktop chat cannot sign in), type `/mcp`, choose
   **claude.ai ElevenLabs** → **Authenticate**, and approve all the permissions in the browser.
3. Back in your project, ask Claude to check the voice. If two ElevenLabs entries show, one connected entry is enough.

A 5-minute video uses about 2,500–3,500 characters of your ElevenLabs plan.

---

## Make a video

1. Create a folder for the video and put your recording in it (MP4). Recordings up to **9 minutes** are used whole; for a
   longer one (a 1-hour meeting) Claude asks which part to use and can show you an overview picture with times.
2. Open that folder in **HyperFrames Desktop** (as a project, see below) or in a terminal with `claude`.
3. Ask:

   > Prepare this demo video for a tutorial: my-recording.mp4

4. Answer Claude's questions: your feedback on the cleaned demo, then (at the storytelling step) who writes the story,
   voice or captions, and the final video's length, then your feedback on the plan. Reply in your own words, for example
   "remove the part around 2:10", "start with the problem our buyers have", or "approved". Your approval is recorded the
   moment you write it; nothing else is needed.

### In HyperFrames Desktop

HyperFrames Desktop switches every Claude Code plugin **off for each new project** until you pick it, and its own video
skills are always on. Once per project:

1. In the chat, choose **Claude Code** as the agent (the HyperFrames agent cannot load plugins).
2. Click **Skills** (the library icon) and tick **ulit-tutorial** under *Your skills*. It loads from your next message.
3. Ask as above, or type `/ulit-video` and pick it: if the plugin is not ticked yet, Claude tells you to tick it.

Plugins do not appear in Desktop's `/` menu; the `/ulit-video` shortcut is there for that.

**Once per person:** HyperFrames Desktop always loads some plugins of its own that do the same job as ULiT or redirect
your request elsewhere. The first time you use the plugin in Desktop, Claude asks whether to switch them off; answer yes
or no (it remembers, and only asks again if a plugin update adds new ones). You can also do it yourself any time:

```text
/ulit-tutorial:setup hyperframes-off
```

| Switched off | Why |
|---|---|
| moment-film | makes product/demo launch videos: the same job as ULiT, another method |
| workflow-language, workflow-recipes | redirect requests to HyperFrames' own workflows |
| hyperclipper | picks clips from long videos (ULiT's cleanup does this) |
| voiceover | a second narration path next to ULiT's |
| channel-style | re-edits talking-head clips; not for product demos |

Everything else stays: drawing on the video and asking about a marked area, the timeline and preview, the core
HyperFrames guides and ready-made blocks, avatars and graphics. It applies to every Desktop project that uses Claude Code,
from the next chat; `/ulit-tutorial:setup hyperframes-on` switches them back on.

What the plugin also does in Desktop, without any setting: once you ask for a ULiT tutorial, HyperFrames' storyboard,
reverse-any-video, viral-clone and similar workflows are refused (also before the video job starts); a **Storyboard**
ability added to your message is set aside for ULiT work; and while a ULiT video is in progress, any change to other
files of your project needs your confirmation. To make another kind of video in the same project, say so: Claude asks
you to confirm and releases it. Tips: don't select the Storyboard ability for ULiT videos, and choose **Sonnet** or
**Opus** as the model (the workflow is not tested with Haiku).

Everything stays in your folder:

| Folder | What is in it |
|---|---|
| `ulit-job/` | cleaned demo, analysis, the editable HyperFrames project (`project/`), the final video `final.mp4` |
| `storytelling/` | the production plan, earlier versions, your own story template if you chose to write it |
| `.ulit/` | the record of your messages used for approvals |

Useful anytime: `/ulit-tutorial:setup` (check the computer), `/ulit-tutorial:video-status` (where the video stands) and `/ulit-tutorial:approve` (approve the step
waiting for you).

**Recording tips:** record the full screen at 1080p or more; close notifications; use demo data, because file pickers,
taskbars and other windows are visible; do each step once, calmly. Talking while recording helps Claude understand
the actions.

**How long it takes:** cleanup is 1–5 minutes, even for a 1-hour meeting (plus about 8 minutes of transcription per hour
of audio). Rendering takes about 2–3 minutes per minute of final video.

---

## Troubleshooting

| Problem | What to do |
|---|---|
| `Node.js was not found` | Install HyperFrames Desktop (it contains Node), or install Node 20+ from nodejs.org. |
| `FFmpeg was not found` | Install HyperFrames Desktop, or set `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH`. |
| `bash` not found (Windows) | Install Git for Windows, then restart Claude Code. |
| `claude plugin marketplace add` fails | Check the internet connection and that Git for Windows is installed, then try again. |
| HyperFrames Desktop doesn't use the plugin | Agent must be **Claude Code**; tick **ulit-tutorial** under **Skills → Your skills** (once per project). Not listed? Install it with `--scope user` (see step 3) and restart Desktop. |
| Approval is not taken into account | Reply after Claude shows the result, in your own words ("yes", "looks good", "ça me va"). Claude judges what you mean; if it is unsure it asks. Update the plugin if it asks you for an exact word: that was an older version. |
| The voice isn't used | Run `/mcp` and check that **elevenlabs** is connected, or continue with animated text alone. |
| A HyperFrames workflow (storyboard, moment-film…) is refused | Expected while a ULiT tutorial is requested or in progress. For another kind of video, tell Claude; it asks you to confirm and releases the project, or use another project folder. |
| Something else | Ask Claude: "show me the ULiT video status". Send the owner the `ulit-job/*.md` files and a screenshot. |

Update the plugin later with `claude plugin marketplace update ulit`, then `claude plugin update ulit-tutorial@ulit`.

---

## For developers

```text
git clone https://github.com/samirmajzoub810/ulit-video-plugin.git && cd ulit-video-plugin
bash bin/ulit selftest     # 40 checks: engine, element finder, camera, builder, captions, ElevenLabs mock, hooks
bash bin/ulit setup        # tool check
bash bin/ulit help         # workflow commands
claude --plugin-dir .      # try local changes without installing
```

```text
.claude-plugin/   plugin.json + marketplace.json        hooks/hooks.json   workflow guard rails
.codex-plugin/    Codex manifest (no hooks there)       commands/          /ulit-tutorial:setup, :approve, :video-status
bin/              ulit, ulit-node (find Node, incl. HyperFrames Desktop's)
skills/           ulit-demo-to-video (entry), ulit-recording-edit, ulit-story-concept, ulit-hyperframes-production
scripts/          ulit.mjs (workflow), setup.mjs, selftest.mjs, build.mjs, render.mjs, story.mjs, camera.mjs,
                  hooks/ (context, prompt, guard, stop), lib/ (tools, workflow, plan, analyze, actions, clean, focus,
                  locate, director, produce, voice, sheet, vision)
docs/             concept, architecture, version history
```

No npm install: only Node built-ins. Tools are found in this order: environment variables, HyperFrames Desktop's bundled
copies, a developer install inside the plugin, then PATH. Change the workflow in skills and scripts, never in one video's
files. See `docs/architecture.md` and `CHANGELOG.md`.

## Licence

Proprietary, ULiT (`LICENSE`). Third-party components: `THIRD_PARTY_NOTICES.md`.
