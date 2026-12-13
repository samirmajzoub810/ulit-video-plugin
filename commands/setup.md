---
description: Check that this computer is ready for the ULiT video plugin (Node, FFmpeg, HyperFrames CLI). Add "voice" to also check the optional ElevenLabs voice; "hyperframes-off" / "hyperframes-on" to switch HyperFrames Desktop's overlapping plugins off or back on.
---

Run `bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" setup` with the Bash tool and explain the result to the user in plain words:
what is ready, and for each ✗ what to install (one sentence each). Voice narration is optional: without ElevenLabs,
videos use on-screen captions.

Options, only when the user wrote them after the command (or asked for them in their own words):
- `voice` → add `--voice` (checks the ElevenLabs connection).
- `hyperframes-off` → add `--hyperframes-overlap off`: switches off, in the user's Claude Code settings, the HyperFrames
  Desktop plugins that duplicate or redirect ULiT work (moment-film, workflow-language, workflow-recipes, hyperclipper,
  voiceover, channel-style). Say that it applies to every HyperFrames Desktop project using Claude Code, from the next
  chat, and that `hyperframes-on` switches them back on.
- `hyperframes-on` → add `--hyperframes-overlap on`.
- The user declined the one-time offer → `--hyperframes-overlap keep` (remembered; not asked again).
