---
name: ulit-story-concept
description: Write the story of a ULiT product video for someone who has never seen the product — business context, problem, why it matters, the product, then a demo in chapters with an explanation for every important action — and encode it as story.json. Use before writing any narration for a ULiT tutorial or product presentation.
---

# Story for a first-time viewer

Imagine presenting the product to a business client who has never used it. Every part must prepare the next one.
Clarity first; creativity serves clarity (a visual metaphor or a light joke is welcome when it makes a beat easier to
understand, never instead of explaining).

Read once per session: [marketing principles](references/marketing-principles.md) (from the copywriting,
product-marketing and marketing-psychology skills), [scene vocabulary](references/scene-vocabulary.md),
[what the reference films do](references/reference-films.md). If the marketing skills are installed
(`copywriting`, `product-marketing`, `copy-editing`, `humanizer`), use them for the steps named below.

## 0. Product context (once per product, reused by every video)

Create or update `product-context.md` next to the job (template: [references/product-context-template.md](references/product-context-template.md)),
following the product-marketing method: draft from the recording transcript (`topics.md`), the user's brief and approved
company knowledge; keep the customers' own words; build a short glossary of the domain terms the video will use. Show it to
the user with the production plan the first time; afterwards just reuse it.

## 1. The opening: five beats, in this order (each beat has a `role`)

| role | Job | Test |
|---|---|---|
| `context` | What the business process is, in one sentence a newcomer understands. | Would someone outside the industry get it? |
| `problem` | The pain, in the client's words (current discomfort). | "That's exactly me." |
| `stakes` | Why it matters: deadline, risk, cost, time, errors (honest loss framing). | Is there a reason to act now? |
| `solution` | What the product is in one line + the 2–3 things it changes (better vision). Pass the "Now you can…" test. | Concrete and true, visible in the demo? |
| `bridge` | Announce the demo path: who does what, in which order (path to action). End on the handoff card. | Does the viewer know what they are about to see? |

Between consecutive beats apply the *therefore / but* test: each beat follows from the previous one. If a beat could be
removed without the next one losing sense, merge or cut it. One idea per beat, one visible change per beat.
Visuals: diagrams of the process (cards, arrows/lines, people with roles, documents, counters) are the default; a metaphor
scene or a gag is optional and must make the same point faster.

### Kinetic typography (with the visuals, never instead of them)
Facts live on cards, chips, icons and counters; **emphasis** lives in one or two words per beat that act out their meaning
(`word` elements, `act` behaviours — see [scene vocabulary](references/scene-vocabulary.md)).
- **One structure for every beat:** a text column (kicker → hero word → lead line, `under` stacking, `align: left`,
  x ≈ 180) and the visual on the other side; the `solution` beat may switch to a centred layout to mark the turn.
- **Type scale, not pixel sizes:** roles kicker / hero / title / lead / note. Kickers name the part for a newcomer
  ("Every year", "The problem", "With négoptim").
- **Behaviour by meaning:** long → stretch; many → multiply (in an `area`); deadline / no room → squeeze; missed / lost →
  drop; heavy / costly → sag; doubt / question → wobble; chaos / every format → jumble; coming together → assemble;
  reveal → draw or rise. One expressive behaviour per beat; everything else `rise`s calmly.
- **Transitions:** `clear` at a beat change (words leave letter by letter), `exit … to: "letters"` when a hero word
  is replaced inside a beat.
- **Every narration line** (animated text is always used; a voice is optional on top) gets `voice.emphasis` (the 1–2 words that carry it)
  and `voice.mood` (`tension` for problem/stakes, `relief` for the solution and results, `neutral` otherwise); lines
  of 6–12 words; the opening's hero words repeat the line's key word so eye and caption agree.
- **Narrate only what has time to be read or said:** when several actions follow each other within a few seconds, give one
  of them the line and leave the others with their label only; `qa` refuses lines that would fall behind the picture.

## 2. The demo: chapters and explanations

Run `actions` and read `actions.md` (+ `actions-sheet.png`, one image): the important actions of the cleaned demo with what
the presenter said around them.

- **Chapters** (`chapters`: `source`, `title`): 2–5 parts that follow the real order and say who acts
  ("The buyer requests", "The supplier declares", "The buyer responds"). They match the bridge beat.
- **Steps** (`steps`: `source`, `label`, optional `why`, optional `voice`): one per important action the viewer must
  understand (typing into a key field, a decisive click, a dialog, a result). `label` = imperative or result,
  ≤ 8 words ("Declare what changed"); `why` = the business reason, ≤ 10 words ("The buyer sees it without reading 40 pages").
  `source` = the Original time of the action in `actions.md` (survives cleanup changes; `at` in cleaned seconds also works);
  the builder snaps to the action, attaches the field box, and the camera frames the same action.
- **Narration** goes on steps: one short spoken line per 1–2 steps, so the demo is 45–65 % spoken. The line adds meaning
  (why, what to notice), it does not read the label aloud.

## 3. Ending

Recap the outcome against the opening problem (same words), then the end card (logo + one benefit sentence ≤ 6 words).

## 4. Polish the words

Run every line through: the "Now you can…" test (benefits), the AI-tells list (no "it's not X, it's Y", no triplet lists,
no trailing comma clauses), and `copy-editing` / `humanizer` if installed. Plain words; domain terms only if the glossary
defines them on screen or in the context beat. Never invent results, figures or capabilities; jokes may exaggerate the old
way, never the product.

## 5. Encode

Write `story.json`: `sensitive` (list of what is visible that viewers should perhaps not see; `[]` if nothing), `title`, `scenario` (one sentence: the story in plain words), `concept` (2–3 sentences: the
storytelling idea and why it fits this audience), `audience`, `voice`, `story` (beats with `role`,
`voice.text`, actions on the scene vocabulary, `handoff`), `chapters`, `steps`, `outro`. Then `focus` (verify elements), `qa` (fix everything it reports) and `plan`, which writes the production plan document
`storytelling/production-plan.md` for the user. If the user wrote `storytelling/my-story.md`, keep their words and
structure, fill only empty parts, and say what you added.

Worked example (format): `skills/ulit-hyperframes-production/assets/story-example.json`.
