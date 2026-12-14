# Scene vocabulary (what the builder can draw and animate)

A scene (`story` before the demo, `outro` after it) has `elements`, `beats` and optional `camera` and `handoff`.
Coordinates are pixels at 1920×1080; an element is **centred** on its `x`/`y`. Elements live in a **world** moved by
the scene camera (default) or on the fixed **screen** layer (`"layer": "screen"`: headlines, counters, stamps, the handoff card).
The world can be far wider than the frame (a 7200 px tape); the camera travels over it.

## Elements

| type | props | use for |
|---|---|---|
| `headline` | `text`, `accent` (phrase in logo gradient), `kicker`, `kickerTone` (`problem`), `sub`, `size` (default 96), `align` | the one sentence on screen; enter with `words` |
| `text` | `text`, `width` | secondary grey line |
| `bubble` | `text`, `author`, `side` (`left`/`right`) | someone asks, someone answers; use `type` to type it |
| `avatar` | `name`, `initials` | a person (the négoptim « O » ring) |
| `card` | `title`, `meta`, `icon`, `rows` [{`t`,`text`,`highlight`}], `width`, `height`, `prefix`, `format`, `value` | a file, record, email, transcript, report; `count` animates its meta |
| `chip` | `text`, `t` (time label), `icon`, `tone` (`problem`/`success`/`brand`) | labels, events, findings, steps |
| `stamp` | `text`, `tone`, `rotate` | the punchline: WASTED TIME, SKIPPED IT, D+16 |
| `counter` | `label`, `value`, `format` (`clock`/`percent`/number), `prefix`, `suffix`, `tone` | absurd numbers that climb |
| `waveform` | `width`, `height`, `seed` | audio, recordings, long timelines; `progress` colours the played part |
| `playhead` | `height` | a scrubber moving along a waveform/timeline |
| `dot` | — | a glowing marker (the needle in the haystack) |
| `icon` | `name` (play, mic, doc, clock, search, check, cross, chat, user, coffee, file, sparkle, wave), `size` | small objects |
| `line` | `width`, `height` | a gradient road, rail, connection (enter with `grow`) |
| `logo`, `rule` | `width`, `height` | end card |

Optional on every element: `layer`, `scale`, `rotate`, `visible` (on from the start), `origin: "left"`.

## Actions (in a beat, `at` = seconds from the beat start)

| do | params | effect |
|---|---|---|
| `enter` | `from`: `rise` · `pop` · `fade` · `left` · `right` · `down` · `stamp` · `grow` · `words` | appear |
| `exit` | `to`: `fade` · `up` · `fall` · `shrink` · `left` · `right` | disappear |
| `move` | `x`, `y`, `scale`, `rotate`, `opacity` | travel, regroup, make room |
| `camera` | `x`, `y` (world point at screen centre), `scale` | push in, pull back, pan along the world |
| `type` | `text` (optional) | typewriter for bubbles/chips/text |
| `text` | `text`, `accent` | swap a headline, chip, bubble or card title |
| `count` | `to` | count a counter or a card's meta |
| `progress` | `to` (0–1) | waveform played part |
| `pulse`, `shake` | `amount` | emphasis, frustration |
| `glow` / `unglow` | `amount` | spotlight the hero element |
| `dim` / `undim` | `opacity` | push the rest back (one hero per beat) |
| `freeze` / `unfreeze` | — | record-scratch freeze: the world goes grey (scratch sound by default) |
| `fade` | `target` (`world` allowed), `opacity` | fade a whole layer, e.g. the old world before the turn |
| `sfx` | `sfx` | sound only |

Every action accepts `dur`, `ease` (GSAP names), and `sfx` (`pop`, `whoosh`, `scratch`, `stamp`, `click`, `sparkle`, `chime`, `pluck`) with optional `volume`.

Beat fields: `id`, `voice` {`text`, then `file` + measured `duration`}, `subtitles` (override the automatic phrase split),
`voiceAt` (default 0.15 s), `pad` (silence after the line, default 0.45 s), `min`, `length`.

## Kinetic words
- `word`: `text`, `role` (kicker 28 · hero 150 · title 92 · lead 50 · note 34 px; or `size`), `tone` (ink, brand =
  logo gradient per letter, problem, muted, teal), `align: "left"`, `width` (wraps a lead), `under: "<word id>"` (stacks
  below it with the role's gap; inherits x/align), `gap`, `jitter` (hand-made tilt; hero only by default).
- `act` on a word (`style`): `rise` (word by word, the calm default), `draw` (letter by letter), `assemble` (scattered
  letters fly together), `jumble` / `settle`, `stretch` (`letter`, `count`: "looong"), `multiply` (`count`, `scale`,
  `area` {x0,y0,x1,y1}; at most 8 small copies, never overlapping), `squeeze` (`amount`), `drop` (`letter`), `sag` (`amount`), `wobble` (`cycles`).
- Every element of a scene must appear: give it an `enter`, or for a word any `act`; a scene that declares something
  never shown is refused.
- `exit` with `to: "letters"` (letter by letter); a beat's `clear: {}` (or `{keep: [ids]}`) removes everything shown so
  far in one consistent move.
- Narration lines (`beat.voice`, `step.voice`) may carry `emphasis: ["word"]` and `mood` (tension / relief / neutral):
  used by the "text" narration mode for kinetic captions.

## Patterns that combine the vocabulary (not templates: invent your own)

- **Pile-up:** the same element type enters 5–10 times faster and faster, slightly rotated, until it covers the screen; `shake`; stamp.
- **Endless object:** a waveform/line/list `grow`s far beyond the frame while the camera pulls back (`scale` 0.4–0.6).
- **Scrub / search:** a playhead or camera pans the long world; chips pop on the spoken words; a red counter climbs.
- **Overshoot:** the playhead races past the glowing answer; `freeze`; stamp.
- **Ping-pong / exchange:** two avatars or cards, a chip `move`s back and forth with `pop` sounds, the counter of round-trips climbs.
- **Before/after:** dim the old world, `fade` it, the new object `rise`s in the same place.
- **Callback:** the hook's characters return in the outro; the question gets a one-line answer and a `success` chip.
