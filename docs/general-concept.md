# General concept and requirements

## Vision

A business user records a product workflow, places the video in a designated folder and asks an AI agent to turn it into a professional ULiT product presentation. The agent understands the product from the recording and available approved context, creates a creative opening, edits the real demonstration and produces a polished video for review. Users provide feedback on the output. Each improvement should strengthen the reusable plugin, so future videos benefit.

The experience should require as little technical setup as possible. The desired installation is HyperFrames Desktop plus the ULiT plugin. This remains a goal to verify on a clean computer.

## Who and what

The primary users are business staff who know the product but may not have source code or video-editing expertise. The principal input is an approximately three-minute screen recording, although shorter and longer material should work. The recording supplies the real interface and action sequence. The user can also supply a brief, business context, product facts and preferences. Company knowledge and the user's brief support claims that cannot be proven from the video.

The output should feel like a considered product presentation. It should help the audience understand a problem, see how the solution works, and appreciate the resulting benefit. Assortment, A2A and CX Coach are references for the quality of story, eye guidance and visual identity.

## Storytelling and creative direction

Before writing narration, the agent identifies the audience, the actual problem, the useful product behavior and the evidence visible in the demo. It explores distinct relatable scenarios or metaphors, chooses one that explains the situation naturally, then develops a short visual sequence and voiceover. Humor and exaggeration are welcome when they fit the audience and help the idea land.

The scene must be chosen for the particular problem. The Coach map, A2A ping-pong and Assortment visuals are examples of problem-specific choices, not templates to repeat. The plugin should support simple and more elaborate animation as appropriate without requiring a fixed set of plots. Transition from the story into a real action in the recording. Keep copy conversational, credible and paced to visuals. Avoid inventing customer outcomes, data or product capabilities.

## Recorded demo

Preserve the original input and mute its audio in the final edit. Analyze important actions, typing, scrolling, navigation, loading, screen changes and results. Remove irrelevant actions, unnecessary pauses and latency while preserving causal order and enough time to read the result. Use a new narration track, optional music and sound effects, concise captions, and overlays that clarify the story.

Guide the viewer with a continuous camera language: establish the page wide, move smoothly toward an important control, follow the response, hold on the evidence and pull back. Changes of view should be purposeful and should keep relevant context readable. Action detection can propose camera targets, but inference from pixels is uncertain and visual review should catch mistakes.

## Brand and quality

Every new ULiT film uses light backgrounds with the ULiT / NegOptim identity. Follow the current kit's visual-style and design-system rules, including approved logo assets, Quicksand, ink text, green-to-teal accents, readable typography and the caption safe area. Screen recordings retain the actual product appearance. Avoid full-screen dark stages.

The intended quality bar is coherent story, natural narration, deliberate animation, readable visuals, accurate demo flow and smooth sound. Advanced animation is optional when a simpler visual communicates the problem well. The agent should review representative frames, the encoded output and audio before delivery.

## Product goals and constraints

- Reusable skills should work for different applications, subjects and recordings without hardcoded story scenarios.
- The editing, story and brand layers should share a structured timeline so narration, cuts, camera and overlays stay aligned.
- The workflow should run through Claude Code, Codex or a compatible agent, with straightforward installation and useful failure messages.
- Prefer free tools and check the license and commercial rights for voices, music, fonts and media.
- Keep the user in control of creative direction through feedback and iterative versions.

These are intended requirements. The current prototype does not yet automate every part or prove the two-install experience. See architecture.md.
