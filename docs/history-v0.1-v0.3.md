# ULiT HyperFrames tutorial plugin

**Current version 0.3** — see `docs/architecture.md` for the change table. Workflow: `skills/ulit-story-concept` (creative opening) → `skills/ulit-recording-edit` (segments, camera) → `skills/ulit-hyperframes-production` (lines, voice, build, render).

```powershell
$env:PYTHONPATH = "$PWD\.tools\piper"
python scripts/narrate-piper.py work/meetily-v4/draft.json work/meetily-v4/voice --model .tools/voice-model/en_US-lessac-medium.onnx --length-scale 1.05 --sentence-silence 0.3
node scripts/build.mjs work/meetily-v4/plan.json ../demoimport.mp4 work/meetily-v4/project
node scripts/render.mjs work/meetily-v4/project out/meetily-v4-story.mp4
```

Sound effects in `assets/media/sfx` come from the ULiT video kit (Mixkit Free License, Kenney CC0, original ULiT synth); see `sfx/index.json`.

The notes below describe versions 0.1–0.2 and are kept for history.

# ULiT HyperFrames tutorial pilot

This workspace contains a local plugin foundation and an editable HyperFrames project. The pilot uses the workshop’s existing Meetily audio-import recording as a short test of the design and handoff. The target workflow accepts a longer recording through the same edit plan.

## Remotion audit and HyperFrames equivalents

| Responsibility | Existing Remotion source | HyperFrames equivalent in this pilot |
| --- | --- | --- |
| Storytelling | Kit `docs/workflow.md` and the three film timelines. Assortment escalates from stakes to recommendation. A2A builds to evidence and human validation. Coach introduces the journey, then shows an action in chat. | Production skill and reusable problem → solution → demo → outcome sequence. Two simple title beats replace bespoke opening animation. |
| Layout and templates | `remotion-create`, `remotion-markup`, `@ulit/video-kit` and `UiGallery`. The kit owns the safe area, title and end cards, product frame and overlay catalogue. | A native HTML composition generated from the edit plan. Light stages, framed footage, step captions and an end card are reusable. |
| Typography and brand | The kit’s `brand.ts`, `docs/design-system.md` and `docs/visual-style.md`. | Locally bundled Quicksand, approved light wordmark, ink text, lime-to-cyan gradient and soft teal stage. Source Sans 3 is used by the Remotion kit for rebuilt UI. This pilot preserves typography in actual footage. |
| Motion | `remotion-markup` and the kit’s typography, camera and time-map helpers. `remotion-maps` is relevant to bespoke scenes such as the Coach map. | Seekable GSAP motion for titles, a brief handoff into the recording, and a focus zoom that returns to context before the next cut. |
| Captions and export | `remotion-captions`, `remotion-multimedia`, `remotion-studio` and `remotion-render`. `remotion-best-practices` routes to the applicable skills. | Timed caption overlays, source audio, native edit ranges and Studio or CLI export. Step captions are editorial text. For spoken subtitles, transcribe and align to the edited timeline. |

The current light rule takes precedence over the historical dark Assortment opening. The rendered films remain references for framing, pacing and reveal design.

## Local pilot

Open the project folder `work/meetily-verified` in HyperFrames Studio for timeline review. The editable entry point is `index.html`. The workshop recording remains in its original location, and the project holds a copy. The pilot uses 4-second problem and solution cards, 15.9 seconds of selected footage and a 4-second end card.

To build another project, copy the example plan, update the measured duration, copy and ranges, then run this from the plugin root.

```powershell
node scripts/build.mjs skills/ulit-hyperframes-production/assets/example.json ../demoimport.mp4 work/meetily-next
```

Times are seconds in the supplied MP4. Keep ranges sorted in source order. Each segment can have a short caption, a 1–2× playback rate, and a normalized focus point with a zoom scale up to 1.65. Use speed changes only on footage where speech does not need to be preserved. Set `"audio": false` for silent input. The example is a reviewed manual edit plan. The two skills guide an agent to create equivalent plans from new recordings.

To test the supplied FFmpeg cutter, use the integration notes in `skills/ulit-recording-edit/references/cutter.md`. Pilot fallback uses the recording directly with native HyperFrames cuts. Do not apply raw-source timecodes to a physically shortened file.

## Business-user installation

HyperFrames Studio already ships its own agent integration and HyperFrames skills. The pilot includes local Claude Code and Codex manifests for our two skills. The business workflow to validate is opening a recording in Studio, invoking the two ULiT skills from the connected agent and exporting the generated project. The local developer CLI requires Node and FFmpeg. The optional external cutter additionally requires Python and a full FFmpeg build. Validate that an agent launched inside Studio can access the plugin, run the builder, and create and export the project on a stock Windows account before promising Desktop plus plugin as the entire installation.

## Assets

ULiT light wordmark comes from the internal video kit. Quicksand comes from Fontsource and includes its OFL. GSAP 3.14.2 includes its license notice and is used for timed animation. The pilot footage is the workshop’s internal `demoimport.mp4`. The external cutter remains at the supplied path.

## Verification

The generated project lints with zero errors. HyperFrames reports non-blocking suggestions to use sub-compositions for denser timelines. The CLI read the selected clips and duration. The CLI renderer itself failed when launching child processes in the terminal sandbox. Desktop access was denied, so the MP4 export and clean machine setup remain unverified.

The optional cutter reduced the original 28.9-second Meetily recording to 26.7 seconds. A 640×360 proxy yielded 23.5 seconds and five cuts, showing that the heuristics also depend on input resolution. Both overviews still showed a later Retranscribe dialog outside the intended tutorial. The authored pilot ends before that dialog. This illustrates why the cutter proposes mechanical edits and the recording skill decides which actions belong in the story.
The sound-and-zoom revision is in `work/meetily-sound-zoom`. It adds an internal ULiT transition pluck and end-card chime from the video kit. Set `"soundEffects": false` to disable the cues independently of source audio. HyperFrames parsed both audio cues, and the authored zoom returns from 1.25× to 1× before the next shot. The MP4 export still stops with terminal `spawn EPERM` before playback can be verified.
The verified local playback copy is `out/meetily-sound-zoom.mp4`. It uses the native project's edit plan, brand assets and cues, assembled with FFmpeg using `work/render-playback.py` because the native CLI could not spawn a render process. It plays for 27.92 seconds at 1920×1080 and 30 fps with AAC audio. A complete decode passed. Decoded frames confirmed the zoom-in and the return to full framing. Audio measurements confirmed both effects are present near 0:08 and 0:24. This checks the tutorial outcome on the pilot recording. The native Studio export and Desktop-plus-plugin installation on a clean Windows machine remain separate checks.
## Reusable production update

- The [marketing script workflow](skills/ulit-hyperframes-production/references/marketing-script.md) comes before composition. Draft a relatable hook, state what changes, match narration to one visible proof, and close the loop. The builder sizes the cards to measured voice audio. It refuses narration that would overlap a shot boundary.
- The recording skill runs visual action analysis first when no recorder event track exists. Supply an actions JSON as the builder’s fourth argument. It contains an events array with kind, at, optional end, and normalized x/y for focal actions. Use accepted=false to discard a bad candidate. Actual recorder click and typing events are stronger evidence than inferred visual changes. See [Screen Studio](https://screen.studio/guide/auto-zoom) and [Camtasia SmartFocus](https://www.techsmith.com/camtasia/features/ai-auto-zoom-and-pan/) for the recorder-data approach.
- Every generated video clip is muted even when a legacy plan enables audio. Narration and restrained effects use distinct tracks. A configured Piper install and an approved voice model can write local measured takes with scripts/narrate-piper.py. A supplied or provider-generated take can use the same contract. This is an optional runtime, not bundled with Studio.
- The production skill pairs Quicksand and ink with one small, contrast-safe accent based on the logo’s lime-to-teal palette. The style belongs to the shared template.
Version 0.2's narrated timing fixture is skills/ulit-hyperframes-production/assets/story-draft.example.json. Test with the sample recording, actions generated by the detector, and a configured local narrator. The 31.32-second preview in out/meetily-v2-preview.mp4 is a decoded FFmpeg verification export assembled from the updated project plan. The native HyperFrames project is work/meetily-v2. HyperFrames lint and timeline inspection passed. The prior native render and clean Desktop setup restrictions still apply.