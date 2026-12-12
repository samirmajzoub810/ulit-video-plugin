---
name: ulit-video
description: Start a ULiT / négoptim tutorial video from a recorded product demo (shortcut for HyperFrames Desktop's / menu). Hands the request to the ulit-tutorial plugin's guided workflow.
---

<!-- installed-by: ulit-tutorial setup (the plugin may replace this file; remove the ulit-video folder to uninstall) -->

This is a shortcut to the ULiT video workflow of the **ulit-tutorial** plugin.

- If the skill `ulit-tutorial:ulit-demo-to-video` is among your skills: use it now for the user's request (and their
  recording) and follow it from its first step.
- If it is not: the plugin is not switched on for this project. Do not start the video work without it (the plugin
  carries the approval steps and guard rails). Tell the user in plain words: "To make ULiT videos in this project, open
  **Skills** in the chat, tick **ulit-tutorial** under *Your skills*, then send your message again. This is needed once
  per project." If they don't see it there, the plugin isn't installed for their user: ask them to run
  `claude plugin install ulit-tutorial@ulit --scope user` in a terminal and restart HyperFrames.
