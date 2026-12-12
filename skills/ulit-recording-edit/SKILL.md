---
name: ulit-recording-edit
description: Select and pace a screen-recorded product demo (any length, also meeting recordings with a shared screen) and guide attention toward the actions and results that support a ULiT product story. Used by ulit-demo-to-video for the cleanup stage.
---

The cleanup is automatic; your job is to choose **what the video shows** and to check the result.

Commands (`bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" <command>`):
- `analyze` crops to the product (meeting borders, camera tiles and letterboxing go), finds when the product is on screen,
  detects actions, transcribes the recording's own audio and writes `topics.md` (minute by minute: product shown, number
  of actions, what was said) and `overview-sheet.png`.
- `clean [--focus <start-end> ...]` is phase 1, adaptive: it first diagnoses the recording, then removes only what
  is not worth watching — screens that stay still longer than the pace rule allows (3 s, except the reading moment after
  a result), loading and waiting, blank or paused screen share, parts without the product or outside the focus. Every
  action plays at real speed; there is no target duration. A recording that already follows the pace rule is kept whole
  (verdict "already clean"; an untouched full-frame H.264 MP4 is not even re-encoded). It writes `cleaned.mp4`,
  `cleaned-sheet.png` and `cleanup.md` (diagnosis, every removal with its reason, original ↔ cleaned times).
- The film's duration is phase 2 (`duration`, asked at stop 2): the demo is fitted in the production plan, never here.
- `adjust --restore a-b --remove a-b` applies feedback with times of the original video.

Choosing the focus:
- One workflow, end to end, in the user's order. Keep the action, its response, and enough time to read the result.
- Leave out setup detours, repeated attempts, errors the presenter apologises for, and other windows.
- Read `topics.md` and look at one contact sheet; do not watch frame by frame. Check `cleaned-sheet.png` for anything
  off-topic (another website, a black screen, a personal window) and remove it with `adjust`.
- Use `--focus` only to leave out what is off-topic (another workflow, a detour). Do not use it to shorten a demo
  that is on-topic: shortening is phase 2, where essential steps are protected.

Recording advice for business users (share it when a recording is too soft or crowded): record the full screen at 1080p
or higher (a shared screen inside a meeting window loses detail and limits zoom); close notifications; use a clear demo
account; perform each step once, calmly; talking while recording is fine: the transcript helps the AI label each action.
