// Stage 2 (action list + overview) and stage 3 (production) of the business workflow.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { probe, tools, pluginRoot, ffmpeg } from './tools.mjs';
import { clock } from './vision.mjs';
import { compileScene } from '../story.mjs';
import { contactSheet, evenly } from './sheet.mjs';
import { attentionLeaves, direct, directSteps, maxScaleFor, segmentKeys } from './director.mjs';
import { loadFocus } from './focus.mjs';
import { speechAround } from './actions.mjs';
import { loadWords } from './analyze.mjs';
import { fitTimeline, toSource, toTimeline } from './fit.mjs';
import { renderTimeline } from './clean.mjs';
import { videoInsets } from './insets.mjs';

const WORDS_PER_SECOND = 2.6;
const RING_MIN = .8;
const estimate = (text) => text.trim().split(/\s+/).length / WORDS_PER_SECOND + .3;
const ROLES = ['context', 'problem', 'stakes', 'solution', 'bridge'];

// Steps and chapters may be anchored to original-video times (`source`, seconds or "mm:ss"): they are converted to the
// current cleaned timeline and steps snap to the nearest important action, so cleanup changes never break the story.
export const parseTime = (v) => typeof v === 'number' ? v : String(v).split(':').map(Number).reduce((t, p) => t * 60 + p, 0);
export function normalize(draft, cleanup) {
  const d = JSON.parse(JSON.stringify(draft));
  const parse = parseTime;
  const toCleaned = (t) => {
    const s = cleanup.spans.find((x) => t >= x.in && t <= x.out) ?? cleanup.spans.find((x) => x.in >= t);
    return s ? +(s.at + (Math.max(t, s.in) - s.in) / s.speed).toFixed(2) : cleanup.duration;
  };
  for (const c of d.chapters ?? []) if (c.source !== undefined) c.at = toCleaned(parse(c.source));
  for (const st of d.steps ?? []) {
    if (st.source === undefined) continue;
    const src = parse(st.source);
    const near = cleanup.actions.filter((a) => a.importance >= 2 && Math.abs(a.source - src) <= 2.5)
      .sort((a, b) => Math.abs(a.source - src) - Math.abs(b.source - src))[0];
    st.at = near ? near.at : toCleaned(src);
  }
  if (d.chapters?.length) { d.chapters.sort((a, b) => a.at - b.at); d.chapters[0].at = Math.min(d.chapters[0].at, 0); }
  return d;
}

// Important actions of the cleaned demo, with what the presenter said around them: the raw material for step labels.
export function actionList(job, cleanup, {limit = 40} = {}) {
  const words = loadWords(job.dir);
  const list = cleanup.actions.filter((a) => a.importance >= 2).sort((a, b) => a.at - b.at);
  const md = '# Actions in the cleaned demo\n\nTimes are cleaned-demo seconds (use them for `steps[].at` and `chapters[].at`).\n' +
    'Use the Original time as `source` for steps and chapters: it survives later cleanup changes. Boxes are attached automatically. Sheet: actions-sheet.png.\n\n| # | Original | Cleaned | Kind | Where (x,y) | Said around it |\n|---|---|---|---|---|---|\n' +
    list.map((a, i) => `| ${i + 1} | ${clock(a.source)} | ${a.at.toFixed(1)} | ${a.kind} | ${((a.box.x0 + a.box.x1) / 2).toFixed(2)}, ${((a.box.y0 + a.box.y1) / 2).toFixed(2)} | ${speechAround(words, a.source).slice(0, 160)} |`).join('\n') + '\n';
  writeFileSync(join(job.dir, 'actions.md'), md);
  const shown = list.length > limit ? list.filter((_, i) => i % Math.ceil(list.length / limit) === 0) : list;
  if (shown.length) contactSheet(join(job.dir, 'cleaned.mp4'), shown.map((a) => Math.min(cleanup.duration - .05, a.end + .3)), join(job.dir, 'actions-sheet.png'),
    {columns: 6, tileWidth: 320, labels: shown.map((a) => `${list.indexOf(a) + 1} ${a.kind} ${a.at.toFixed(1)}s`)});
  return {md, count: list.length};
}

// Narration lines never overlap: a line waits for the one before. Steps that come too close together make the lines
// drift behind their pictures. Same rule as the builder; times in demo seconds.
const MAX_LAG = 2;
export function narrationLag(steps, {captions, demo}) {
  let free = 0;
  const late = [];
  for (const [i, s] of [...steps].sort((a, b) => a.at - b.at).entries()) {
    if (!s.voice?.text) continue;
    const at = Math.max(s.at + .05, free + .15);
    free = at + (s.voice.duration ?? (captions ? readingTime(s.voice.text) : estimate(s.voice.text)));
    const lag = Math.max(at - s.at, free - demo);
    if (lag > MAX_LAG) late.push({n: s.n ?? i + 1, label: s.label, lag: +lag.toFixed(1)});
  }
  return late;
}

function withEstimates(scene) {
  return scene && {...scene, beats: scene.beats.map((b) => b.voice ? {...b, voice: {text: b.voice.text, duration: b.voice.duration ?? estimate(b.voice.text)}} : b)};
}

// Demo sections: one segment per chapter (or the whole cleaned demo).
function segmentsFor(draft, cleanup) {
  if (draft.segments?.length) return draft.segments;
  const starts = (draft.chapters ?? []).map((c) => c.at).filter((t) => t > .5 && t < cleanup.duration - .5).sort((a, b) => a - b);
  const bounds = [0, ...starts, cleanup.duration];
  return bounds.slice(1).map((out, i) => ({in: +bounds[i].toFixed(2), out: +out.toFixed(2)}));
}

export function storyCheck(draft) {
  const problems = [];
  const roles = (draft.story?.beats ?? []).map((b) => b.role).filter(Boolean);
  for (const r of ROLES) if (!roles.includes(r)) problems.push(`The story has no "${r}" beat.`);
  const order = roles.filter((r) => ROLES.includes(r)).map((r) => ROLES.indexOf(r));
  if (order.some((v, i) => i && v < order[i - 1])) problems.push('Story beats are out of order (context → problem → stakes → solution → bridge).');
  if (!(draft.chapters?.length >= 2)) problems.push('The demo needs at least two chapters.');
  if (!(draft.steps?.length >= 3)) problems.push('The demo needs step explanations for its important actions.');
  for (const s of draft.steps ?? []) if (!s.label || s.label.split(/\s+/).length > 8) problems.push(`Step label too long or missing: "${s.label}".`);
  return problems;
}

export function overview(job, draftIn, cleanup) {
  const draft = normalize(draftIn, cleanup);
  if (!draft.story) throw new Error('story.json has no story scene. Write it with the ulit-story-concept skill.');
  const story = compileScene(withEstimates(draft.story), {id: 'story', start: 0, assetName: (x) => x});
  const outro = draft.outro ? compileScene(withEstimates(draft.outro), {id: 'outro', start: 0, assetName: (x) => x}) : {length: 0};
  const demo = cleanup.duration;
  const warnings = storyCheck(draft);
  const lines = (scene) => (scene?.beats ?? []).filter((b) => b.voice).map((b) => '> ' + b.voice.text).join('\n');
  const total = story.length / 30 + demo + outro.length / 30;
  const chapters = [...(draft.chapters ?? [])].sort((a, b) => a.at - b.at);
  const steps = [...(draft.steps ?? [])].sort((a, b) => a.at - b.at);
  const demoPart = chapters.map((c, i) => {
    const next = chapters[i + 1]?.at ?? Infinity;
    return `**${i + 1}. ${c.title}** (${clock(c.at)})\n` + steps.filter((s) => s.at >= c.at && s.at < next)
      .map((s) => `- ${s.label}${s.why ? ' — ' + s.why : ''}${s.voice ? `\n  > ${s.voice.text}` : ''}`).join('\n');
  }).join('\n\n');
  const narration = job.narration !== 'elevenlabs' ? 'Animated text (no voice): the narration below appears as kinetic captions.'
    : `Animated text and a voice: ElevenLabs "${draft.voice ?? 'Daniel'}" (about ${narrationTakes(buildPlan(job, draftIn, cleanup).plan).reduce((n, t) => n + t.text.length, 0)} characters).`;
  const md = `# ${draft.title}\n\n**Scenario:** ${draft.scenario ?? '(missing)'}\n\n**Narration:** ${narration}\n\n` +
    `| | Duration |\n|---|---|\n| Story opening | ${clock(story.length / 30)} |\n| Product demo | ${clock(demo)} |\n| Ending | ${clock(outro.length / 30)} |\n| **Final video** | **${clock(total)}** |\n\n` +
    `## Opening (narration)\n\n${lines(draft.story)}\n\n## Demo: chapters and on-screen explanations\n\n${demoPart}\n\n## Ending\n\n${lines(draft.outro)}\n\n` +
    (warnings.length ? '**To fix before approval:** ' + warnings.join(' ') + '\n\n' : '') +
    `Reply with any change to the story, the explanations or the wording, or "approved" to produce the video.\n`;
  writeFileSync(join(job.dir, 'overview.md'), md);
  return {md, total, warnings};
}

// ---- Narration (optional) ------------------------------------------------------------------------------------------
// Every line is shown as a kinetic caption. Mode "text": no voice, each line timed for comfortable reading.
// Mode "elevenlabs": one audio file per line in ulit-job/voice/, listed in voice/lines.json. Claude creates them with the
// ElevenLabs connection of Claude Code (hosted MCP) or, with an API key, the plugin fills missing ones via the API.
export const readingTime = (text) => Math.max(1.8, text.trim().split(/\s+/).length / 2.3 + .6);

function narrationTakes(plan) {
  const takes = [];
  for (const scene of [plan.story, plan.outro].filter(Boolean)) for (const b of scene.beats) if (b.voice) takes.push(b.voice);
  for (const s of [...plan.segments, ...(plan.steps ?? [])]) if (s.voice) takes.push(s.voice);
  return takes;
}

const lineFile = (voice, text) => 'line-' + createHash('sha1').update(voice + '|' + text).digest('hex').slice(0, 10) + '.mp3';

// The list Claude works from when narrating with the ElevenLabs connection (same text → same file → no double billing).
export function voiceLines(job, draft, cleanup) {
  const {plan} = buildPlan(job, draft, cleanup);
  const voice = draft.voice ?? 'Daniel';
  const takes = narrationTakes(plan);
  mkdirSync(join(job.dir, 'voice'), {recursive: true});
  const lines = takes.map((t, i) => ({n: i + 1, text: t.text, file: 'voice/' + lineFile(voice, t.text),
    previous: takes[i - 1]?.text ?? '', next: takes[i + 1]?.text ?? ''}))
    .map((l) => ({...l, done: existsSync(join(job.dir, l.file))}));
  const list = {voice, model: draft.voiceModel ?? 'eleven_multilingual_v2', format: 'mp3', characters: lines.reduce((n, l) => n + l.text.length, 0), lines};
  writeFileSync(join(job.dir, 'voice', 'lines.json'), JSON.stringify(list, null, 1));
  return list;
}

async function recordNarration(job, draft, plan, log) {
  const takes = narrationTakes(plan);
  if (job.narration !== 'elevenlabs') {
    for (const t of takes) { t.duration = +readingTime(t.text).toFixed(2); delete t.file; }
    log(`Animated text: ${takes.length} narration lines shown as kinetic captions (no voice).`);
    return;
  }
  const voice = draft.voice ?? 'Daniel';
  const missing = takes.filter((t) => !existsSync(join(job.dir, 'voice', lineFile(voice, t.text))));
  if (missing.length) {
    const {apiKey, resolveVoice, synthesize} = await import('./voice.mjs');
    if (!apiKey()) throw new Error(`${missing.length} narration lines have no audio yet. Generate them with the ElevenLabs connection ` +
      '(see voice/lines.json: one file per line), or continue with animated text alone: ulit.mjs narration text');
    const voiceId = await resolveVoice(voice);
    log(`Generating ${missing.length} narration lines with the ElevenLabs API...`);
    for (const t of missing) {
      const i = takes.indexOf(t);
      await synthesize(t.text, join(job.dir, 'voice', lineFile(voice, t.text)), {voiceId, model: draft.voiceModel, previous: takes[i - 1]?.text, next: takes[i + 1]?.text});
    }
  }
  for (const t of takes) {
    const file = join(job.dir, 'voice', lineFile(voice, t.text));
    t.file = file; t.duration = +probe(file).duration.toFixed(3);
    if (!(t.duration > .3)) throw new Error('The narration file for "' + t.text.slice(0, 50) + '" is empty or not audio: ' + file);
  }
  log(`Narration: ${takes.length} ElevenLabs lines (voice ${voice}).`);
}

// cleanup: the timeline the demo is built from — the phase-1 cleanup, or the fitted timeline of phase 2 (lib/fit.mjs),
// whose video (fitted.mp4) exists only at production. Until then its length comes from the timeline itself.
export function buildPlan(job, draftIn, cleanup, {video} = {}) {
  const draft = normalize(draftIn, cleanup);
  const plan = JSON.parse(JSON.stringify(draft));
  const media = probe(join(job.dir, 'cleaned.mp4'));
  const info = {...media, duration: video && existsSync(video) ? probe(video).duration : cleanup.base ? cleanup.duration : media.duration};
  plan.sourceDuration = info.duration;
  plan.sourceAspect = info.width / info.height;
  plan.replace = true;
  plan.captionStyle = 'kinetic'; // kinetic typography always; with a voice, the captions follow the spoken lines
  plan.segments = segmentsFor(draft, cleanup).map((s) => ({...s}));
  const last = plan.segments.at(-1);
  last.out = Math.min(last.out, +info.duration.toFixed(3));
  // Steps take their moment, element box and emphasis from the verified focus layer (focus.json).
  const focus = loadFocus(job.dir);
  // Focus was checked on the cleaned demo: move its times onto a fitted timeline through the original-video seconds.
  if (cleanup.base) {
    const move = (t) => toTimeline(cleanup, toSource({spans: cleanup.base.spans}, t));
    focus.steps = focus.steps.map((f) => ({...f, at: move(f.at), stepAt: move(f.stepAt)}));
  }
  const byLabel = (st) => focus.steps.find((f) => f.label === st.label && Math.abs(f.stepAt - st.at) < 3);
  const focusSteps = [];
  for (const st of plan.steps ?? []) {
    const f = byLabel(st);
    if (!f) continue;
    st.at = f.at;
    if (f.box && f.emphasis !== 'none') st.box = f.box; else delete st.box;
    // The ring follows the recording: it ends the moment the action moves somewhere else (another field or button, a
    // scroll, a new page or dialog), after typing in its own field ends, and is seen for at least RING_MIN seconds.
    const own = cleanup.actions.filter((a) => a.kind === 'typing' && a.at >= f.at - 1 && a.at <= f.at + 10 && f.box && a.box &&
      !(a.box.x1 < f.box.x0 || f.box.x1 < a.box.x0 || a.box.y1 < f.box.y0 || f.box.y1 < a.box.y0));
    const leaves = attentionLeaves({...f, at: own.length ? Math.max(f.at, ...own.map((a) => a.at)) : f.at}, cleanup.actions);
    if (leaves !== null) st.ringUntil = Math.max(leaves, f.at + RING_MIN);
    // The label explains the same moment: it leaves with it, once it has been readable (the builder keeps a minimum).
    if (leaves !== null) st.labelUntil = leaves;
    focusSteps.push({...f, at: f.at});
  }
  const insets = videoInsets(join(job.dir, 'cleaned.mp4'), media.duration);
  const {keys, shots} = directSteps(focusSteps, cleanup.actions, {duration: info.duration, maxScale: maxScaleFor(info.width), insets});
  for (const s of plan.segments) if (!s.camera) s.camera = segmentKeys(keys, s);
  return {plan, keys, shots, info, focus};
}

// Automatic checks run before rendering; Claude fixes the plan until they pass.
// budget (seconds, optional): the length the demo is meant to have when the user asked for a film duration. Density
// rules are measured against it, never against the longer uncut demo, so they cannot push the plan past the target.
export function quality(job, draftIn, cleanup, {budget} = {}) {
  const draft = normalize(draftIn, cleanup);
  const {plan, shots, info, focus} = buildPlan(job, draft, cleanup);
  const issues = [...storyCheck(draft)], notes = [];
  const missing = (draft.steps ?? []).filter((st) => !focus.steps.some((f) => f.label === st.label && Math.abs(f.stepAt - st.at) < 3));
  if (missing.length) issues.push(`Run "focus": ${missing.length} steps have no element yet.`);
  const unverified = focus.steps.filter((f) => f.emphasis !== 'none' && !f.verified);
  if (unverified.length) issues.push(`Check and verify the element of steps ${unverified.map((f) => f.n).join(', ')} on the focus sheets.`);
  const zoomTime = shots.reduce((n, s) => n + (s.until - s.start + .9), 0);
  notes.push(`Camera: ${shots.length} zooms (only on steps marked zoom), wide and still ${Math.round(100 - zoomTime / info.duration * 100)} % of the demo.`);
  if (zoomTime / info.duration > .5) issues.push('The camera is zoomed more than half of the demo: mark fewer steps "zoom".');
  const L = Number.isFinite(budget) && budget > 0 ? Math.min(info.duration, budget) : info.duration; // the demo's intended length
  const steps = plan.steps ?? [];
  // Explanations are measured by rhythm: one every ≤ 20 s on average, no silent stretch > 25 s, ≥ 2 per chapter.
  const times = [0, ...steps.map((s) => s.at).sort((a, b) => a - b), info.duration];
  const longestGap = Math.max(...times.slice(1).map((t, i) => t - times[i]));
  notes.push(`Explanations: ${steps.length} steps over ${Math.round(info.duration)} s${L < info.duration ? ` (demo meant to last ${Math.round(L)} s)` : ''}; longest stretch without one ${Math.round(longestGap)} s.`);
  const needSteps = Math.ceil(L / 20);
  if (steps.length < needSteps) issues.push(`Add on-screen explanations: ${needSteps - steps.length} more (at least ${needSteps} for a ${Math.round(L)} s demo). Pick important actions from actions.md.`);
  // Gaps are only worth an extra step when the demo is not already over its intended length.
  const gapAt = times.slice(1).findIndex((t, i) => t - times[i] === longestGap);
  if (longestGap > 25 && info.duration <= L + 1) issues.push(`No explanation between ${clock(times[gapAt])} and ${clock(times[gapAt + 1])} of the demo (${Math.round(longestGap)} s, max 25 s): add a step for an action there (actions.md), or cut that stretch.`);
  else if (longestGap > 25) notes.push(`Longest stretch without an explanation: ${Math.round(longestGap)} s (${clock(times[gapAt])}–${clock(times[gapAt + 1])}); fine while the demo is above its target, it shrinks when fitted.`);
  const late = narrationLag(plan.steps ?? [], {captions: job.narration !== 'elevenlabs', demo: info.duration});
  if (late.length) issues.push(`${job.narration === 'elevenlabs' ? 'The voice' : 'Captions'} would fall behind the picture by up to ${Math.max(...late.map((l) => l.lag))} s at steps ` +
    `${late.map((l) => l.n).join(', ')}: the steps are too close together for their lines. Shorten those lines, or remove "voice" from some of these steps (the label still shows).`);
  if (!Array.isArray(draft.sensitive)) issues.push('story.json needs "sensitive": what is visible in the recording that viewers should perhaps not see (internal prices, client names, project notes, e-mails, inbox, personal data), one short sentence each, or [] after checking.');
  const chapters = [...(draft.chapters ?? [])].sort((a, b) => a.at - b.at);
  chapters.forEach((c, i) => { const n = steps.filter((s) => s.at >= c.at && s.at < (chapters[i + 1]?.at ?? Infinity)).length; if (n < 2) issues.push(`Chapter "${c.title}" needs at least 2 explanations.`); });
  const boxed = steps.filter((s) => s.box).length;
  if (steps.length && boxed / steps.length < .6) issues.push('Many steps are not near a detected action: check their times against actions.md.');
  const words = [...(draft.story?.beats ?? []), ...(draft.outro?.beats ?? []), ...steps, ...(draft.segments ?? [])].map((x) => x.voice?.text ?? '').join(' ').split(/\s+/).filter(Boolean).length;
  const est = words / WORDS_PER_SECOND;
  const story = compileScene(withEstimates(draft.story), {id: 'story', start: 0, assetName: (x) => x});
  const outro = draft.outro ? compileScene(withEstimates(draft.outro), {id: 'outro', start: 0, assetName: (x) => x}) : {length: 0};
  const total = story.length / 30 + info.duration + outro.length / 30;
  const demoWords = [...steps, ...(draft.segments ?? [])].map((x) => x.voice?.text ?? '').join(' ').split(/\s+/).filter(Boolean).length;
  const demoSpeech = demoWords / WORDS_PER_SECOND, demoDensity = demoSpeech / L;
  notes.push(`Narration: about ${Math.round(est / total * 100)} % of the film spoken (demo ${Math.round(demoDensity * 100)} %).`);
  if (demoDensity < .3) issues.push(`The demo is too quiet: narration covers about ${Math.round(demoSpeech)} s of a ${Math.round(L)} s demo (${Math.round(demoDensity * 100)} %, aim for 45–65 %). Add about ${Math.round((.45 * L - demoSpeech) * WORDS_PER_SECOND)} words of narration to existing steps.`);
  if (demoDensity > .75) issues.push(`The demo narration is too dense: about ${Math.round(demoSpeech)} s of speech for a ${Math.round(L)} s demo (${Math.round(demoDensity * 100)} %, max 75 %). Remove about ${Math.round((demoSpeech - .65 * L) * WORDS_PER_SECOND)} words, or fewer steps narrated.`);
  return {issues, notes};
}

// Phase 2: the demo fitted to the film duration the user asked for (job.targetDuration, seconds; none = natural length).
// Opening and ending keep their planned length; each step keeps the time its narration or caption needs.
export function fitFor(job, draftIn, cleanup) {
  if (!job.targetDuration) return {timeline: cleanup, fit: null};
  const est = (scene) => scene ? compileScene(withEstimates(scene), {id: 'x', start: 0, assetName: (x) => x}).length / 30 : 0;
  const opening = est(draftIn.story), ending = est(draftIn.outro);
  const captions = job.narration !== 'elevenlabs';
  // The same anchor as the builder: a step snaps to its nearest important action within 2.5 s (see normalize).
  const anchor = (src) => cleanup.actions.filter((a) => a.importance >= 2 && Math.abs(a.source - src) <= 2.5)
    .sort((a, b) => Math.abs(a.source - src) - Math.abs(b.source - src))[0]?.source ?? src;
  const steps = (draftIn.steps ?? []).filter((st) => st.source !== undefined).map((st) => ({source: anchor(parseTime(st.source)),
    need: st.voice?.text ? (captions ? readingTime(st.voice.text) : estimate(st.voice.text)) : 1.5}));
  const timeline = fitTimeline(cleanup, {budget: job.targetDuration - opening - ending, steps});
  return {timeline, fit: {...timeline.fit, target: job.targetDuration, opening: +opening.toFixed(1), ending: +ending.toFixed(1)}};
}

export async function produce(job, draft, phase1, {log = console.log, draftQuality = false} = {}) {
  const {timeline: cleanup, fit} = fitFor(job, draft, phase1);
  let video = join(job.dir, 'cleaned.mp4');
  if (fit && !fit.unchanged) {
    video = join(job.dir, 'fitted.mp4');
    log(`Fitting the demo to the ${clock(fit.target)} film: ${clock(fit.natural)} → ${clock(fit.fitted)} (rendered from the original recording)...`);
    cleanup.duration = +renderTimeline(job, cleanup, video, log).duration.toFixed(2);
    writeFileSync(join(job.dir, 'fitted.json'), JSON.stringify(cleanup, null, 1));
  }
  const {plan, shots} = buildPlan(job, draft, cleanup, {video});
  log(`Camera: ${shots.length} zooms on verified elements.`);
  await recordNarration(job, draft, plan, log);
  writeFileSync(join(job.dir, 'plan.json'), JSON.stringify(plan, null, 1));
  const project = join(job.dir, 'project');
  const node = (args) => {
    const r = spawnSync(process.execPath, args, {env: tools().env, stdio: 'inherit'});
    if (r.status !== 0) throw new Error('Step failed: ' + args.join(' '));
  };
  log('Building the HyperFrames project...');
  node([join(pluginRoot, 'scripts', 'build.mjs'), join(job.dir, 'plan.json'), video, project]);
  const out = join(job.dir, draftQuality ? 'draft.mp4' : 'final.mp4');
  log('Rendering...');
  node([join(pluginRoot, 'scripts', 'render.mjs'), project, out, ...(draftQuality ? ['--draft'] : [])]);
  const final = probe(out);
  contactSheet(out, evenly([[0, final.duration]], 24), join(job.dir, (draftQuality ? 'draft' : 'final') + '-sheet.png'));
  return {out, duration: final.duration};
}

export const hashFile = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
export { ffmpeg };
