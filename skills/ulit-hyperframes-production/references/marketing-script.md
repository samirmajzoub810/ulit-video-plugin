# Write lines that can be narrated

The story structure comes from `ulit-story-concept` (context → problem → stakes → solution → bridge, then chapters and
steps); the marketing principles behind it are in `skills/ulit-story-concept/references/marketing-principles.md`.
This page is about the words. Write for a business client who has never seen the product: plain words, one idea per
line, each line leading to the next.

## Voice of the reference films
- Fragments and rhythm, not paragraphs: "Ah. The price list. Same as every year." / "A negotiation… isn't only played out around a table."
- Deadpan humour: "…No. Not that way. Not that way either." / "the REAL final version!"
- Human truth with a wink: "Everyone has been lost at some point. Even those who won't admit it."
- The turn is a question: "What if both companies' agents talked directly?" / "What if someone… showed you the way?"
- The payoff answers the hook: same character, same question, now easy.

## Rules
1. First line = a moment or a question in the viewer's world. No greeting, no product name, no "In today's fast-paced…".
2. One line per beat, ≤ 12 words, and the picture changes on it. If a line explains what the picture already shows, cut it.
3. Use "..." for a held beat (comic timing); it also splits the subtitle.
4. Name the product in the `solution` beat, after context, problem and stakes; promise only what the recording proves; the `bridge` announces the chapters ("First the buyer…, then the supplier…").
5. Demo lines: on steps, one per 1–2 steps, adding the why or what to notice (the callout already shows the action); short ("Open Import audio file."), or what to notice ("Every line, with its timestamp."). Never read UI labels at length.
6. Outro: callback to the hook + the end-card sentence (3–5 words, accent on the benefit word).
7. Read every line aloud. Rewrite any line a competitor could say unchanged. No invented customer results or capabilities.
8. Pace: about 150 words/min with pauses; ~60 % of the timeline spoken. Opening 18–35 s for a 3-minute demo.

## Contract
Voice objects `{text, file, duration}` sit on story/outro beats and demo segments. Draft only `text`; the narrator
fills `file` and the measured `duration`. Subtitles are split automatically from the text (override with `subtitles`).
