---
name: ulit-hyperframes-production
description: Visual identity, script writing and HyperFrames build/render rules for ULiT product videos — the light ULiT/négoptim brand of the Assortment, A2A and CX Coach films, the scene engine, step callouts, the action-driven camera and the narration rules. Used by ulit-demo-to-video; read it before changing a video's look or wording.
---

The normal path is the `ulit-demo-to-video` workflow (`scripts/ulit.mjs`), which calls everything below. This skill holds
the rules it follows and the tools for a hand-built plan.

- Words: [marketing script reference](references/marketing-script.md). Story structure: the `ulit-story-concept` skill.
- Look, camera, callouts: [visual rules](references/visual-and-story.md). Brand tokens live in `assets/media/brand.css`
  and `backdrop.svg`; never restyle per film.
- Plan format: `assets/story-example.json` (story + chapters + steps + outro). Scene elements and actions:
  `skills/ulit-story-concept/references/scene-vocabulary.md`.

Hand-built plans (advanced): `bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit-node" "${CLAUDE_PLUGIN_ROOT}/scripts/build.mjs" plan.json recording.mp4 project-folder`
builds an editable HyperFrames project (voice objects need `file` + measured `duration`), and
`bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit-node" "${CLAUDE_PLUGIN_ROOT}/scripts/render.mjs" project-folder out.mp4 [--draft] [--start s --end s]` renders it natively.
The project can also be opened and exported in HyperFrames Desktop.

Brand summary: light dotted brand backdrop with faint « O » rings; Quicksand; ink `#0E1316` headlines with the accent
phrase in the logo gradient lime `#C9DA33` → green `#66C57B` → teal `#31BC9D` → cyan `#04B4BB`; gradient kickers (red
`#e0362f` for a problem kicker); white cards with `#bfe6d6` borders and a gradient strip; narration subtitles in the dark
teal pill; logo + one sentence + gradient rule end card held ≥ 3 s. No dark stages. The recording keeps the real product
look and is always muted.
