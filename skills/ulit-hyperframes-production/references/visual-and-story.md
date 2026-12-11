# ULiT visual rules for HyperFrames films

The ULiT Remotion video kit (`docs/visual-style.md`, `docs/design-system.md`) defines the identity; `assets/media/brand.css`,
`backdrop.svg` and `template.html` implement it. Do not restyle per film.

- **Stage:** the kit's LightBrandBackdrop (lime → teal tint, dot grid, faint « O » rings). Never a dark or plain white stage.
- **Type:** Quicksand. Headlines 76–110 px ink, one accent phrase in the logo gradient (`accent`). Kickers letter-spaced in the gradient, red for a problem kicker. Words rise in (`enter from words`).
- **Objects:** white cards with a `#bfe6d6` border, soft shadow and a gradient strip; pill chips; the « O » ring avatar; red stamps only for the punchline.
- **Subtitles:** narration phrases in the kit's dark teal pill at the bottom, one idea at a time. They replace step captions.
- **Motion:** one hero per beat; entrances 0.4–0.7 s (`power3.out`, `back.out` for pops); camera moves 0.7–1.8 s; holds long enough to read.
- **Sound:** pop on entrances, whoosh on big camera moves, scratch + stamp on the gag, pluck on the turn, chime on the logo. Music optional and under the voice.
- **End card:** logo, one sentence, gradient rule, ≥ 3 s.

## Demo camera and emphasis (scripts/lib/focus.mjs, locate.mjs, director.mjs directSteps)
Pixel changes say *when* something happened, never *which element* was used (after a click the change is often a dialog
or a spinner elsewhere). So every emphasis is tied to an explained step and to a **verified element**: the step's point is
snapped to the real edges of the control (field, button, option + label, table row) and checked on proof sheets.
- The camera stays wide and still unless a step is marked `zoom` (typing, or text too small to read). One push-in per
  zoom step, held through the typing + 1.2 s, ≥ 1.6 s; nearby zoom steps are joined by a pan; then back to wide.
- `ring` steps get only the lime ring (no camera move). The ring disappears when the screen changes.
- Camera and rings share one coordinate system (recording coordinates converted for letterboxing).

## Explanations over the demo
- **Step callout**: white card, gradient number badge, label (34 px, ≤ 8 words), optional grey "why" line; placed beside the
  action (right, else left, else below), never on it; follows the camera; at least 1.2 s, normally until the next step.
- **Focus ring**: lime ring around the field or button of the step.
- **Chapter card**: 1.9 s centred card ("Part 2 of 3" + title) over a softened demo, then a small chapter pill top-left.
