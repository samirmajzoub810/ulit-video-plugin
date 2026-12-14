// Builds an editable HyperFrames project from one plan:
//   story (animated storytelling scene) → recorded demo (muted, camera paths, narration) → outro scene.
// Usage: node scripts/build.mjs plan.json recording.mp4 new-project-folder [actions.json]
import { copyFile, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { resolve, join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { automaticCameraPath, planCameraPath } from './camera.mjs';
import { compileScene, phrases } from './story.mjs';

const [planPath, recordingPath, outputPath, actionsPath] = process.argv.slice(2);
if (!planPath || !recordingPath || !outputPath) {
  throw new Error('Usage: node scripts/build.mjs plan.json recording.mp4 new-project-folder [actions.json]');
}
const plan = JSON.parse(await readFile(planPath, 'utf8'));
const runtime = fileURLToPath(new URL('../skills/ulit-hyperframes-production/assets/', import.meta.url));
const sfxIndex = JSON.parse(await readFile(join(runtime, 'media', 'sfx', 'index.json'), 'utf8'));
const output = resolve(outputPath);
const fps = 30;
const MIN_LABEL = 2.5;
const sec = (frames) => (frames / fps).toFixed(6);
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

if (typeof plan.title !== 'string' || !plan.title.trim()) throw new Error('The plan needs a title');
if (!Number.isFinite(plan.sourceDuration) || plan.sourceDuration <= 0 || !Array.isArray(plan.segments) || !plan.segments.length) {
  throw new Error('A measured sourceDuration and at least one segment are required');
}
if (!/\.mp4$/i.test(recordingPath) || !(await stat(recordingPath)).isFile()) throw new Error('The recording must be an MP4 file');

// Older plans (problem / solution / outcome headlines) become simple headline beats.
const legacyScene = (pairs) => ({
  elements: pairs.map(([key, kicker]) => ({id: key, type: 'headline', layer: 'screen', x: 960, y: 500, kicker, text: plan[key], accent: plan.accents?.[key]})),
  beats: pairs.map(([key], i) => ({id: key, voice: plan[key + 'Voice'], min: 4, actions: [
    ...(i ? [{at: 0, do: 'exit', target: pairs[i - 1][0], dur: .3}] : []), {at: .1, do: 'enter', target: key, from: 'words'}]})),
});
const storyPlan = plan.story ?? (plan.problem ? legacyScene([['problem', 'The problem'], ['solution', 'The solution']]) : null);
const outroPlan = plan.outro ?? (plan.outcome ? legacyScene([['outcome', 'The result']]) : null);
if (!storyPlan) throw new Error('The plan needs a story scene (see skills/ulit-story-concept)');

const voices = [], sfx = [], subtitles = [], ops = [];
const assetName = (id) => 'voice-' + id;
const addScene = (scene, id, start) => {
  const compiled = compileScene(scene, {id, start, assetName});
  ops.push(...compiled.ops);
  voices.push(...compiled.voices.map((v) => ({...v, from: resolve(dirname(planPath), v.file)})));
  sfx.push(...compiled.sfx);
  subtitles.push(...compiled.subtitles);
  return compiled;
};

// 1. Story.
const story = addScene(storyPlan, 'story', 0);
const demoStart = story.length;

// 2. Recorded demo.
const events = actionsPath ? JSON.parse(await readFile(actionsPath, 'utf8')).events : (plan.actions ?? []);
if (!Array.isArray(events) || events.some((e) => !e || !Number.isFinite(e.at))) throw new Error('Actions must have finite source timestamps');
events.sort((a, b) => a.at - b.at);
let cursor = demoStart, lastEnd = 0;
const cameraPaths = [], shots = [];
const clips = plan.segments.map((segment, index) => {
  const {in: start, out: end, speed = 1} = segment;
  if (![start, end, speed].every(Number.isFinite) || start < lastEnd || end - start < .2 || end > plan.sourceDuration + .05 || speed < 1 || speed > 4) {
    throw new Error('Invalid or out-of-order source range or speed at segment ' + (index + 1));
  }
  lastEnd = end;
  const id = 'shot-' + (index + 1);
  const length = Math.floor((end - start) / speed * fps + 1e-8);
  const shot = {id, sourceIn: start, sourceOut: end, at: cursor / fps, duration: length / fps, speed};
  shots.push(shot);
  // Camera keys are in recording coordinates; the video element may be letterboxed: convert like the overlays.
  const aspectIn = plan.sourceAspect ?? 16 / 9, fa = 16 / 9;
  const ct = aspectIn >= fa ? {cw: 1, ch: fa / aspectIn, ox: 0, oy: (1 - fa / aspectIn) / 2} : {cw: aspectIn / fa, ch: 1, ox: (1 - aspectIn / fa) / 2, oy: 0};
  const toElement = (k) => ({...k, x: ct.ox + k.x * ct.cw, y: ct.oy + k.y * ct.ch});
  cameraPaths.push({id, keys: segment.camera ? planCameraPath(segment.camera.map(toElement), shot) : automaticCameraPath(events, shot)});
  const at = cursor / fps;
  if (segment.voice) {
    const {text, file, duration} = segment.voice;
    const offset = Number.isFinite(segment.voice.at) ? segment.voice.at : .2;
    if (!(duration > 0)) throw new Error(id + ': narration needs its measured duration');
    if (file) voices.push({from: resolve(dirname(planPath), file), name: assetName(id), at: at + offset, duration, text});
    const pages = phrases(text), total = pages.reduce((n, p) => n + p.length, 0);
    let t = at + offset;
    pages.forEach((page, i) => {
      const share = duration * page.length / total;
      subtitles.push({text: page, at: t, duration: i === pages.length - 1 ? share + .4 : share});
      t += share;
    });
  } else if (segment.caption) {
    subtitles.push({text: segment.caption, at: at + .1, duration: length / fps - .15});
  }
  cursor += length;
  return '<div id="' + id + '-frame" class="screen"><video id="' + id + '" class="clip" data-start="' + sec(cursor - length) + '" data-duration="' + sec(length) +
    '" data-media-start="' + start + '" data-playback-rate="' + speed + '" data-track-index="3" muted data-has-audio="false" data-volume="0" playsinline src="assets/recording.mp4"></video></div>';
});
const demoEnd = cursor;

// Step callouts (one per important action), focus rings and chapter cards, all in cleaned-demo seconds.
const toOutput = (t) => { const s = shots.find((x) => t >= x.sourceIn - 1e-6 && t <= x.sourceOut + 1e-6); return s ? {shot: s, t: s.at + (t - s.sourceIn) / s.speed} : null; };
const aspect = plan.sourceAspect ?? 16 / 9, frameAspect = 16 / 9;
const content = aspect >= frameAspect ? {cw: 1, ch: frameAspect / aspect, ox: 0, oy: (1 - frameAspect / aspect) / 2}
  : {cw: aspect / frameAspect, ch: 1, ox: (1 - aspect / frameAspect) / 2, oy: 0};
const overlays = [], stepData = [];
const steps = [...(plan.steps ?? [])].sort((a, b) => a.at - b.at);
let voiceFree = demoStart / fps;
steps.forEach((st, i) => {
  const m = toOutput(st.at);
  if (!m) throw new Error('Step "' + st.label + '" at ' + st.at + ' s is outside the demo segments');
  if (typeof st.label !== 'string' || !st.label.trim() || st.label.split(/\s+/).length > 8) throw new Error('Step labels need 1–8 words: "' + st.label + '"');
  const nextAt = i + 1 < steps.length ? toOutput(steps[i + 1].at)?.t ?? demoEnd / fps : demoEnd / fps;
  const start = Math.max(demoStart / fps, m.t - .15);
  let dur = Math.min(5, Math.max(1.2, Math.min(nextAt, demoEnd / fps) - start - .1));
  // The label ends when the screen it describes is gone, but never before it can be read.
  const gone = Number.isFinite(st.labelUntil) ? toOutput(st.labelUntil)?.t : null;
  if (gone) dur = Math.min(dur, Math.max(MIN_LABEL, gone - start));
  const id = 'step-' + (i + 1);
  const box = st.box ? {x0: content.ox + st.box.x0 * content.cw, x1: content.ox + st.box.x1 * content.cw, y0: content.oy + st.box.y0 * content.ch, y1: content.oy + st.box.y1 * content.ch} : null;
  stepData.push({id, shot: m.shot.id, start, end: start + dur, box});
  const timing = '" data-start="' + start.toFixed(6) + '" data-duration="' + dur.toFixed(6);
  overlays.push('<div class="clip callout" id="' + id + timing + '" data-track-index="8"><span class="num">' + esc(st.n ?? i + 1) + '</span><div><b>' + esc(st.label) + '</b>' +
    (st.why ? '<small>' + esc(st.why) + '</small>' : '') + '</div></div>');
  // The ring disappears when the screen changes (it would outline the wrong thing); the callout may stay.
  const ringEnd = Number.isFinite(st.ringUntil) ? toOutput(st.ringUntil)?.t ?? start + dur : start + dur;
  const ringDur = Math.max(.6, Math.min(dur, ringEnd - start + .1));
  stepData.at(-1).ringEnd = start + ringDur;
  if (box) overlays.push('<div class="clip focus-ring" id="' + id + '-ring" data-start="' + start.toFixed(6) + '" data-duration="' + ringDur.toFixed(6) + '" data-track-index="9"></div>');
  if (st.voice) {
    const {text, file, duration} = st.voice;
    if (!(duration > 0)) throw new Error(id + ': narration needs its measured duration');
    const at = Math.max(m.t + (Number.isFinite(st.voice.at) ? st.voice.at : .05), voiceFree + .15);
    voiceFree = at + duration;
    if (file) voices.push({from: resolve(dirname(planPath), file), name: assetName(id), at, duration, text});
    const pages = phrases(text), total = pages.reduce((n, p) => n + p.length, 0);
    let t = at;
    pages.forEach((page, k) => { const share = duration * page.length / total; subtitles.push({text: page, at: t, duration: k === pages.length - 1 ? share + .4 : share, emphasis: st.voice.emphasis, mood: st.voice.mood}); t += share; });
  }
});
const chapters = [...(plan.chapters ?? [])].sort((a, b) => a.at - b.at);
chapters.forEach((ch, i) => {
  const m = toOutput(ch.at);
  if (!m) throw new Error('Chapter "' + ch.title + '" is outside the demo');
  const end = i + 1 < chapters.length ? toOutput(chapters[i + 1].at)?.t ?? demoEnd / fps : demoEnd / fps;
  const card = Math.min(1.9, end - m.t);
  const kicker = esc(ch.kicker ?? 'Part ' + (i + 1) + ' of ' + chapters.length);
  overlays.push('<div class="clip chapter-card" id="chapter-' + (i + 1) + '" data-start="' + m.t.toFixed(6) + '" data-duration="' + card.toFixed(6) +
    '" data-track-index="10"><div class="chapter-box"><p class="kicker">' + kicker + '</p><h2>' + esc(ch.title) + '</h2></div></div>');
  if (end - m.t - card > .5) overlays.push('<div class="clip chapter-pill" id="chapter-' + (i + 1) + '-pill" data-start="' + (m.t + card).toFixed(6) + '" data-duration="' + (end - m.t - card).toFixed(6) +
    '" data-track-index="11"><span>' + (i + 1) + '</span>' + esc(ch.title) + '</div>');
  if (plan.soundEffects !== false) sfx.push({name: 'pluck', at: m.t, volume: .16});
});

// A demo line may continue over the next shots, but never over the next line or past the demo.
const demoVoices = voices.filter((v) => /^voice-(shot|step)-/.test(v.name)).sort((a, b) => a.at - b.at);
demoVoices.forEach((v, i) => {
  const limit = i + 1 < demoVoices.length ? demoVoices[i + 1].at : demoEnd / fps;
  if (v.at + v.duration > limit + .05) throw new Error(v.name.replace('voice-', '') + ': the line "' + v.text + '" (' + v.duration.toFixed(1) +
    ' s) runs into the next line or past the demo. Shorten it or start the next line later.');
});
if (plan.soundEffects !== false) sfx.push({name: 'whoosh', at: demoStart / fps - .25, volume: .16});

// 3. Outro.
const outro = outroPlan ? addScene(outroPlan, 'outro', demoEnd) : {html: '', length: 0};
const total = demoEnd + outro.length;

// Story → demo handoff: the footage grows out of the named story element (centre and width).
let handoff = null;
if (storyPlan.handoff) {
  const el = story.elements.get(storyPlan.handoff), s = story.state.get(storyPlan.handoff);
  if (!el || !el.width) throw new Error('story.handoff must name an element with a width');
  const k = (el.width * s.scale) / 1600;
  const screen = {x: 960, y: 48 + 450};
  const cam = el.layer === 'screen' ? {x: 960, y: 540, scale: 1} : story.camera;
  const cx = 960 + (s.x - cam.x) * cam.scale, cy = 540 + (s.y - cam.y) * cam.scale;
  const kk = el.layer === 'screen' ? k : k * cam.scale;
  handoff = {at: demoStart / fps, x: cx - screen.x * kk, y: cy - screen.y * kk, scale: kk};
}

// Subtitles must not overlap: trim each cue to the next one.
subtitles.sort((a, b) => a.at - b.at);
subtitles.forEach((cue, i) => { const next = subtitles[i + 1]; if (next && cue.at + cue.duration > next.at - .02) cue.duration = Math.max(.2, next.at - .02 - cue.at); });
// captionStyle "kinetic" (narration mode "text"): the narration is read, not heard, so each caption rises word by word on
// a light card and its key words (voice.emphasis) carry the line's mood: tension (red, a short shake), relief (logo
// gradient, a small lift), neutral (teal). Otherwise the kit's Subtitles pill.
const kinetic = plan.captionStyle === 'kinetic';
const MOODS = ['tension', 'relief', 'neutral'];
const cueHtml = (cue) => {
  if (!kinetic) return esc(cue.text);
  const keys = (cue.emphasis ?? []).map((w) => String(w).toLowerCase());
  return String(cue.text).split(/\s+/).filter(Boolean).map((w) => {
    const bare = w.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, '');
    const em = keys.some((k) => k && (bare === k || k.split(/\s+/).includes(bare)));
    return '<span class="w"><span' + (em ? ' class="em"' : '') + '>' + esc(w) + '</span></span>';
  }).join(' ');
};
const subtitleHtml = subtitles.map((cue, i) => {
  const mood = MOODS.includes(cue.mood) ? cue.mood : 'neutral';
  if (kinetic) {
    const sel = '#sub-' + (i + 1);
    ops.push({op: 'words', sel, at: cue.at, stagger: .07, dur: .42});
    const emAt = cue.at + .25;
    if (mood === 'tension') [6, -5, 3, 0].forEach((x, k) => ops.push({op: 'fromTo', sel: sel + ' .em', from: {x: k ? [6, -5, 3][k - 1] : 0}, to: {x}, at: emAt + .3 + k * .06, dur: .06, ease: 'none'}));
    if (mood === 'relief') ops.push({op: 'fromTo', sel: sel + ' .em', from: {y: 6, scale: .96}, to: {y: 0, scale: 1}, at: emAt + .3, dur: .45, ease: 'back.out(2)'});
  }
  return '<p class="clip subtitle' + (kinetic ? ' kinetic mood-' + mood : '') + '" id="sub-' + (i + 1) + '" data-start="' + cue.at.toFixed(6) + '" data-duration="' + cue.duration.toFixed(6) +
    '" data-track-index="7">' + cueHtml(cue) + '</p>';
});

for (const voice of voices) if (!(await stat(voice.from).catch(() => null))?.isFile()) throw new Error('Missing narration file: ' + voice.from);
const audio = [];
voices.forEach((v) => audio.push('<audio class="clip" id="' + v.name + '" data-start="' + v.at.toFixed(6) + '" data-duration="' + v.duration.toFixed(6) +
  '" data-volume="1" data-track-index="6" src="assets/' + v.name + extname(v.from).toLowerCase() + '"></audio>'));
if (plan.soundEffects !== false) sfx.forEach((e, i) => {
  const info = sfxIndex[e.name];
  if (!info || e.name.startsWith('_')) throw new Error('Unknown sound effect "' + e.name + '". Use: ' + Object.keys(sfxIndex).filter((k) => !k.startsWith('_')).join(', '));
  const at = Math.max(0, e.at), duration = Math.min(info.duration, total / fps - at);
  if (duration > .05) audio.push('<audio class="clip" id="sfx-' + (i + 1) + '" data-start="' + at.toFixed(6) + '" data-duration="' + duration.toFixed(6) +
    '" data-volume="' + e.volume + '" data-track-index="' + (40 + i) + '" src="assets/sfx/' + info.file + '"></audio>');
});

const html = (await readFile(join(runtime, 'template.html'), 'utf8')).replace(/%%([A-Z_]+)%%/g, (_, key) => ({
  TITLE: esc(plan.title), STORY: story.html, OVERLAYS: overlays.join('\n  '), STEPS: JSON.stringify(stepData), OUTRO: outro.html, SHOTS: clips.join('\n    '), SUBTITLES: subtitleHtml.join('\n  '), AUDIO: audio.join('\n  '),
  DEMO_START: sec(demoStart), DEMO_DURATION: sec(demoEnd - demoStart), TOTAL: sec(total),
  OPS: JSON.stringify(ops), CAMERA: JSON.stringify(cameraPaths), HANDOFF: JSON.stringify(handoff),
})[key]);

if (plan.replace === true) await rm(output, {recursive: true, force: true});
await mkdir(output);
await cp(join(runtime, 'media'), join(output, 'assets'), {recursive: true});
await copyFile(recordingPath, join(output, 'assets', 'recording.mp4'));
await copyFile(planPath, join(output, 'edit-plan.json'));
for (const v of voices) await copyFile(v.from, join(output, 'assets', v.name + extname(v.from).toLowerCase()));
await writeFile(join(output, 'camera-paths.json'), JSON.stringify(cameraPaths, null, 2));
await writeFile(join(output, 'index.html'), html);
console.log('HyperFrames project: ' + output + ' (' + sec(total) + ' s; story ' + sec(demoStart) + ' s, demo ' + sec(demoEnd - demoStart) + ' s, outro ' + sec(outro.length) + ' s)');
