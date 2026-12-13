---
description: Check that this computer is ready for the ULiT video plugin (Node, FFmpeg, HyperFrames CLI; add "voice" to also check the optional ElevenLabs voice).
---

Run `bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" setup` with the Bash tool (add `--voice` only if the user asked about a voice or wrote "voice" after the command) and explain the result to the user in plain words:
what is ready, and for each ✗ what to install (one sentence each). Voice narration is optional: without ElevenLabs,
videos use on-screen captions.
