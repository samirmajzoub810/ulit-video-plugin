#!/usr/bin/env node
// Self-test: `npm test` (or node scripts/selftest.mjs). Needs FFmpeg (HyperFrames Desktop or PATH); no network, no render.
import { readdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import os from 'node:os';
import { pluginRoot, ffmpeg } from './lib/tools.mjs';
import { compileScene } from './story.mjs';
import { elementAt } from './lib/locate.mjs';
import { directSteps } from './lib/director.mjs';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + ': ' + e.message); }
};
const tmp = mkdtempSync(join(os.tmpdir(), 'ulit-selftest-'));
// Nothing the tests run may touch the user's real plugin data (~/.ulit-video): every child process inherits this.
process.env.ULIT_VIDEO_HOME = join(tmp, 'ulit-video-home');
console.log('ULiT video plugin self-test\n');

check('every script parses', () => {
  const files = [...readdirSync(join(pluginRoot, 'scripts')).filter((f) => f.endsWith('.mjs')).map((f) => join('scripts', f)),
    ...readdirSync(join(pluginRoot, 'scripts', 'lib')).map((f) => join('scripts', 'lib', f)),
    ...readdirSync(join(pluginRoot, 'scripts', 'hooks')).map((f) => join('scripts', 'hooks', f))];
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', join(pluginRoot, f)], {encoding: 'utf8'});
    if (r.status !== 0) throw new Error(f + ': ' + r.stderr.split('\n')[0]);
  }
});

const example = JSON.parse(readFileSync(join(pluginRoot, 'skills', 'ulit-hyperframes-production', 'assets', 'story-example.json'), 'utf8'));
const estimated = (scene) => ({...scene, beats: scene.beats.map((b) => b.voice ? {...b, voice: {text: b.voice.text}} : b)});
check('example story and outro compile', () => {
  const s = compileScene(estimated(example.story), {id: 'story', start: 0, assetName: (x) => x});
  const o = compileScene(estimated(example.outro), {id: 'outro', start: 0, assetName: (x) => x});
  if (!(s.length > 300 && o.length > 60)) throw new Error('unexpected lengths');
});

check('every skill has a name and description', () => {
  for (const d of readdirSync(join(pluginRoot, 'skills'))) {
    const md = readFileSync(join(pluginRoot, 'skills', d, 'SKILL.md'), 'utf8');
    if (!new RegExp('^---\\nname: ' + d + '\\ndescription: .{40,}', 'm').test(md.replace(/\r/g, ''))) throw new Error(d);
  }
});

// A synthetic 6-second "app": white page, grey-bordered field, a small radio with a label.
const video = join(tmp, 'app.mp4');
check('test video can be generated (FFmpeg)', () => {
  ffmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=white:s=1280x720:d=6:r=30', '-vf',
    'drawbox=x=300:y=200:w=500:h=60:color=0xBBBBBB:t=2,drawbox=x=300:y=400:w=18:h=18:color=0x444444:t=2,drawbox=x=330:y=403:w=160:h=12:color=0x333333:t=fill',
    '-pix_fmt', 'yuv420p', video]);
});

check('element finder snaps a point to the field edges', () => {
  const b = elementAt(video, 1, {x: 420 / 1280, y: 230 / 720}, {width: 1280, height: 720});
  const px = (v, s) => Math.round(v * s);
  if (!b || Math.abs(px(b.x0, 1280) - 296) > 12 || Math.abs(px(b.x1, 1280) - 806) > 12 || Math.abs(px(b.y0, 720) - 196) > 12) throw new Error(JSON.stringify(b));
});

check('element finder takes a small control with its label', () => {
  const b = elementAt(video, 1, {x: 309 / 1280, y: 409 / 720}, {width: 1280, height: 720});
  if (!b || b.x1 * 1280 < 480) throw new Error('label not included: ' + JSON.stringify(b));
});

check('camera zooms only on zoom steps and stays wide otherwise', () => {
  const steps = [{n: 1, at: 2, emphasis: 'ring', box: {x0: .2, y0: .2, x1: .3, y1: .25}},
    {n: 2, at: 6, emphasis: 'zoom', kind: 'typing', box: {x0: .3, y0: .5, x1: .6, y1: .56}}];
  const {keys, shots} = directSteps(steps, [], {duration: 20});
  if (shots.length !== 1) throw new Error('expected one zoom, got ' + shots.length);
  if (keys.some((k) => k.at < 5 && k.scale !== 1)) throw new Error('camera moved before the zoom step');
  if (!keys.some((k) => k.scale > 1.3)) throw new Error('no push-in');
});

check('builder writes a HyperFrames project', () => {
  const plan = {title: 'Self-test', sourceDuration: 6, soundEffects: false, story: estimated(example.story),
    segments: [{in: 0, out: 6}], chapters: [{at: 0, title: 'Part one'}],
    steps: [{at: 1, label: 'Type the name', box: {x0: .23, y0: .27, x1: .63, y1: .36}}], outro: estimated(example.outro)};
  const planFile = join(tmp, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan));
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'build.mjs'), planFile, video, join(tmp, 'project')], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(r.stderr.split('\n').find((l) => l.includes('Error')) ?? r.stderr.slice(-300));
  const html = readFileSync(join(tmp, 'project', 'index.html'), 'utf8');
  for (const needle of ['data-composition-id="main"', 'class="clip callout"', 'class="clip chapter-card"', 'assets/recording.mp4'])
    if (!html.includes(needle)) throw new Error('missing ' + needle);
  if (!existsSync(join(tmp, 'project', 'assets', 'backdrop.svg'))) throw new Error('assets not copied');
});

check('captions-only build: narration becomes timed captions, no audio', () => {
  const plan = {title: 'Captions', sourceDuration: 6, soundEffects: false, story: estimated(example.story), segments: [{in: 0, out: 6}],
    steps: [{at: 1, label: 'Type the name', voice: {text: 'The supplier names its terms.', duration: 2.6}}]};
  const planFile = join(tmp, 'plan-captions.json');
  writeFileSync(planFile, JSON.stringify(plan));
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'build.mjs'), planFile, video, join(tmp, 'project-captions')], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  const html = readFileSync(join(tmp, 'project-captions', 'index.html'), 'utf8');
  if (!html.includes('The supplier names its terms.')) throw new Error('caption missing');
  if (/<audio[^>]+voice-/.test(html)) throw new Error('unexpected voice audio');
});

// ElevenLabs narration against a local mock server (no account, no credits).
const {createServer} = await import('node:http');
const mp3 = readFileSync(join(pluginRoot, 'skills', 'ulit-hyperframes-production', 'assets', 'media', 'sfx', 'sparkle.wav'));
let seen = null;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.startsWith('/v1/voices')) { res.end(JSON.stringify({voices: [{voice_id: 'abcdefghijABCDEFGHIJ', name: 'Daniel'}]})); return; }
    seen = {url: req.url, key: req.headers['xi-api-key'], body: JSON.parse(body || '{}')};
    res.setHeader('Content-Type', 'audio/mpeg'); res.end(mp3);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.ELEVENLABS_API_BASE = 'http://127.0.0.1:' + server.address().port;
process.env.ELEVENLABS_API_KEY = 'test-key';
try {
  const voice = await import('./lib/voice.mjs');
  const id = await voice.resolveVoice('Daniel');
  await voice.synthesize('Hello.', join(tmp, 'line.mp3'), {voiceId: id, previous: 'Before.'});
  check('ElevenLabs client sends text, voice and key, and saves the audio', () => {
    if (id !== 'abcdefghijABCDEFGHIJ') throw new Error('voice name not resolved');
    if (!seen || seen.key !== 'test-key' || !seen.url.includes('/v1/text-to-speech/' + id) || seen.body.text !== 'Hello.' || seen.body.previous_text !== 'Before.') throw new Error(JSON.stringify(seen));
    if (!existsSync(join(tmp, 'line.mp3'))) throw new Error('no file');
  });
} catch (e) { check('ElevenLabs client', () => { throw e; }); }
server.close();

// Adaptive edit. Phase 1: the length follows from the content (no target, real speed, reasons); phase 2: fitting to a
// duration speeds up waiting first and never loses a step or a step's narration time.
const {planCleanup} = await import('./lib/clean.mjs');
const {fitTimeline} = await import('./lib/fit.mjs');
const fakeAnalysis = (duration) => ({probe: {duration, width: 1920, height: 1080}, region: {x: 0, y: 0, w: 1920, h: 1080}, productSpans: [[0, duration]], dark: [], events: []});
const act = (at, kind = 'click', end = at + .4) => ({at, end, kind, importance: {typing: 3, click: 2, navigation: 1.2}[kind]});
check('phase 1: a well-paced recording passes through untouched', () => {
  const c = planCleanup(fakeAnalysis(60), {}, Array.from({length: 30}, (_, i) => act(1 + i * 2)));
  if (c.diagnosis.verdict !== 'already clean' || c.removed.length || c.spans.length !== 1 || c.spans[0].speed !== 1 || Math.abs(c.duration - 60) > .01)
    throw new Error(JSON.stringify({verdict: c.diagnosis.verdict, removed: c.removed, spans: c.spans}));
});
check('phase 1: the long still stretch is cut, with its reason, at real speed', () => {
  const events = [...Array.from({length: 10}, (_, i) => act(1 + i * 2)), ...Array.from({length: 10}, (_, i) => act(36 + i * 2))];
  const c = planCleanup(fakeAnalysis(60), {}, events);
  const cut = c.removed.filter((r) => r.reason === 'long wait or still screen');
  if (cut.length !== 1 || cut[0].from < 19 || cut[0].to > 36 || c.spans.some((s) => s.speed !== 1)) throw new Error(JSON.stringify(c.removed));
});
const fitBase = (() => {
  const events = [act(2), act(5), act(8, 'typing', 14), act(20), act(23), act(26), act(29), act(32), act(35), act(70), act(73), act(76), act(79)];
  const spans = [{in: 0, out: 82, speed: 1, at: 0}];
  return {spans, region: {x: 0, y: 0, w: 1920, h: 1080}, duration: 82, actions: events.map((e) => ({...e, source: e.at, sourceEnd: e.end}))};
})();
const fitSteps = [{source: 8, need: 4}, {source: 20, need: 3}, {source: 70, need: 5}];
check('phase 2: a demo that fits is not changed; a tighter target speeds up waiting first', () => {
  const same = fitTimeline(fitBase, {budget: 120, steps: fitSteps});
  if (!same.fit.unchanged || Math.abs(same.duration - 82) > .05) throw new Error('changed a demo that fits');
  const f = fitTimeline(fitBase, {budget: 60, steps: fitSteps});
  if (!f.fit.fits || f.fit.changes.typing !== 1 || f.fit.changes.waiting <= 1) throw new Error(JSON.stringify(f.fit));
});
check('phase 2: an impossible target keeps every step and its narration, and reports the minimum', () => {
  const f = fitTimeline(fitBase, {budget: 10, steps: fitSteps});
  const map = (t) => { const s = f.spans.find((x) => t >= x.in && t <= x.out); return s ? s.at + (t - s.in) / s.speed : null; };
  if (f.fit.fits || !(f.fit.minimum > 10) || f.fit.changes.typing > 1.25 || f.fit.changes.actions > 1.5) throw new Error(JSON.stringify(f.fit));
  const ord = [...fitSteps, {source: 82}];
  for (let i = 0; i < fitSteps.length; i++) {
    const a = map(fitSteps[i].source), b = map(ord[i + 1].source) ?? f.duration;
    if (a === null || b - a + .05 < fitSteps[i].need) throw new Error('step ' + i + ' lost or rushed');
  }
  if (!f.fit.changes.shortenedWaits) throw new Error('the long wait (38–67 s) was fast-forwarded instead of shortened');
});

// Kinetic typography (word elements) and the "text" narration mode (kinetic captions with mood).
check('kinetic words: stacking, every behaviour and letter exits compile', () => {
  const words = [{id: 'k', type: 'word', role: 'kicker', text: 'The problem', x: 180, y: 360, align: 'left'},
    {id: 'h', type: 'word', role: 'hero', text: 'long PDFs', under: 'k'}, {id: 'l', type: 'word', role: 'lead', text: 'in every format', under: 'h', width: 700}];
  const acts = ['rise', 'draw', 'assemble', 'jumble', 'settle', 'drop', 'sag', 'wobble', 'squeeze'].map((style, i) => ({at: i * .5, do: 'act', target: 'h', style}));
  const scene = {elements: words, beats: [{id: 'a', length: 6, actions: [{at: 0, do: 'act', target: 'k', style: 'rise'}, {at: .1, do: 'act', target: 'l', style: 'rise'}, ...acts, {at: 5, do: 'act', target: 'h', style: 'stretch', letter: 1},
    {at: 5.2, do: 'act', target: 'h', style: 'multiply', count: 4}, {at: 5.5, do: 'exit', target: 'h', to: 'letters'}]},
    {id: 'b', length: 2, clear: {}, actions: []}]};
  const c = compileScene(scene, {id: 's', start: 0, assetName: (x) => x});
  if (!c.html.includes('el-word role-hero') || !c.html.includes('class="l x"') || !c.html.includes('s-h-copy3') || c.ops.length < 80) throw new Error('ops ' + c.ops.length);
});
check('text narration: kinetic captions rise word by word; key words carry the mood', () => {
  const plan = {title: 'T', sourceDuration: 6, captionStyle: 'kinetic', story: {elements: [{id: 't', type: 'word', role: 'title', text: 'Deadline'}],
    beats: [{id: 'a', voice: {text: 'The deadline is close.', duration: 2, emphasis: ['deadline'], mood: 'tension'}, actions: [{at: 0, do: 'act', target: 't', style: 'rise'}]}]},
    steps: [{at: 1, label: 'Send', voice: {text: 'Send the request.', duration: 1.8, emphasis: ['request'], mood: 'relief'}}], segments: [{in: 0, out: 6}]};
  const dir = join(tmp, 'kinetic-build');
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'build.mjs'), join(dir, 'plan.json'), video, join(dir, 'out')], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
  if (!html.includes('subtitle kinetic mood-tension') || !html.includes('subtitle kinetic mood-relief') || !/class="em">deadline/.test(html) || !html.includes('"op":"words","sel":"#sub-1"'))
    throw new Error('kinetic captions missing');
});

// Faults of the first animated-text film made in HyperFrames Desktop (2026-12-14).
check('scenes: any word behaviour shows the word; an element that never appears is refused', () => {
  const word = {id: 'h', type: 'word', role: 'hero', text: 'How much?'};
  const c = compileScene({elements: [word], beats: [{length: 2, actions: [{at: 0, do: 'act', target: 'h', style: 'wobble'}]}]}, {id: 's', start: 0, assetName: (x) => x});
  if (!c.ops.some((o) => o.sel === '#s-h' && o.to?.opacity === 1)) throw new Error('the word stays invisible');
  let error = '';
  try { compileScene({elements: [word], beats: [{length: 2, actions: []}]}, {id: 's', start: 0, assetName: (x) => x}); } catch (e) { error = e.message; }
  if (!/never appears.*How much/.test(error)) throw new Error('accepted a hidden element: ' + error);
});
check('scenes: multiplied words are few, never pile up, and leave with the next beat', () => {
  const scene = {elements: [{id: 'h', type: 'word', role: 'hero', text: 'Times', x: 500, y: 500}], beats: [
    {length: 2, actions: [{at: 0, do: 'act', target: 'h', style: 'multiply', count: 40, scale: 1}]}, {length: 1, clear: {}, actions: []}]};
  const c = compileScene(scene, {id: 's', start: 0, assetName: (x) => x});
  const copies = [...c.elements.values()].filter((e) => e._copyOf);
  if (copies.length < 3 || copies.length > 8) throw new Error(copies.length + ' copies');
  for (const a of copies) for (const b of copies) if (a !== b && Math.abs(a.x - b.x) < (a.size + b.size) && Math.abs(a.y - b.y) < (a.size + b.size) / 2)
    throw new Error('copies pile up');
  if ([...copies, {id: 'h'}].some((e) => c.state.get(e.id).opacity !== 0)) throw new Error('still on screen in the next beat');
});
check('scenes: a sagging word does not bend into the line under it', () => {
  const depth = (under) => {
    const elements = [{id: 'h', type: 'word', role: 'hero', text: 'Budget', x: 500, y: 400}, ...(under ? [{id: 'l', type: 'word', role: 'lead', text: 'a line', under: 'h'}] : [])];
    const actions = [{at: 0, do: 'act', target: 'h', style: 'sag'}, ...(under ? [{at: 0, do: 'act', target: 'l', style: 'rise'}] : [])];
    const c = compileScene({elements, beats: [{length: 2, actions}]}, {id: 's', start: 0, assetName: (x) => x});
    return Math.max(...c.ops.filter((o) => o.sel?.startsWith('#s-h .l') && o.to).map((o) => o.to.y ?? 0));
  };
  if (depth(true) > 20 || depth(false) < 40) throw new Error(depth(true) + ' / ' + depth(false));
});
// Highlights follow the recording: they end when the action moves elsewhere, not at the next page change.
const {attentionLeaves} = await import('./lib/director.mjs');
check('highlights: end when the recording moves to another field or button; stay while typing in their own field', () => {
  const field = {at: 10, box: {x0: .2, y0: .3, x1: .5, y1: .35}};
  const act = (at, kind, x, y) => ({at, end: at + .4, kind, box: {x0: x - .01, y0: y - .01, x1: x + .01, y1: y + .01}});
  const acts = [act(10.4, 'typing', .3, .32), act(11.5, 'typing', .4, .32), act(12, 'pointer', .8, .8), act(12.6, 'click', .7, .6), act(15, 'navigation', .5, .5)];
  if (attentionLeaves(field, acts) !== 12.6) throw new Error('left at ' + attentionLeaves(field, acts));
  if (attentionLeaves({...field, box: null}, acts) !== 10.4) throw new Error('no box');
  if (attentionLeaves(field, [act(11, 'scroll', .3, .32)]) !== 11) throw new Error('scroll inside the field must end it');
  const {shots} = directSteps([{...field, n: 1, emphasis: 'zoom', kind: 'typing'}], acts, {duration: 30});
  if (shots[0].until > 12.6 + 1e-6) throw new Error('zoom held past the next action: ' + shots[0].until);
});
const {narrationLag} = await import('./lib/produce.mjs');
check('qa: narration that would fall behind the picture is reported', () => {
  const step = (at) => ({at, label: 'x', voice: {text: 'This line takes a good while to read through.'}});
  if (narrationLag([step(1), step(8), step(15)], {captions: true, demo: 30}).length) throw new Error('well-spaced steps reported');
  const late = narrationLag([step(1), step(2), step(3), step(4)], {captions: true, demo: 30});
  if (!late.some((l) => l.n === 4 && l.lag > 2)) throw new Error(JSON.stringify(late));
});
check('builder: a step label leaves with its page, but stays long enough to read', () => {
  const plan = {title: 'L', sourceDuration: 6, soundEffects: false, story: estimated(example.story), segments: [{in: 0, out: 6}],
    steps: [{at: .5, label: 'Open it', labelUntil: 1}]};
  writeFileSync(join(tmp, 'plan-label.json'), JSON.stringify(plan));
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'build.mjs'), join(tmp, 'plan-label.json'), video, join(tmp, 'project-label')], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(r.stderr.slice(-300));
  const d = Number(/class="clip callout" id="step-1" data-start="[\d.]+" data-duration="([\d.]+)"/.exec(readFileSync(join(tmp, 'project-label', 'index.html'), 'utf8'))[1]);
  if (Math.abs(d - 2.5) > .01) throw new Error('label lasts ' + d);
});

// Fixed bands (browser bar, taskbar) are found, and zooms stay between them unless the target is inside one.
const {contentInsets} = await import('./lib/insets.mjs');
const {connectorState} = await import('./lib/voice.mjs');
check('camera: fixed top and bottom bands are detected and kept out of zooms', () => {
  const W = 100, H = 100;
  const frames = [0, 1, 2, 3, 4].map((n) => Uint8Array.from({length: W * H}, (_, i) => {
    const x = i % W, y = Math.floor(i / W);
    if (y < 14) return 60;                                  // browser bar
    if (y >= 94) return 30;                                 // taskbar
    return 150 + n * 20 + (x % 7);                           // the page, changing
  }));
  const insets = contentInsets(frames, W, H);
  if (insets.top !== .14 || insets.bottom !== .94) throw new Error(JSON.stringify(insets));
  const step = (y0) => [{at: 5, n: 1, label: 'x', emphasis: 'zoom', box: {x0: .66, x1: .68, y0, y1: y0 + .04}}];
  const low = directSteps(step(.73), [], {duration: 20, maxScale: 2.2, insets}).shots[0].pose;
  if (low.y + .5 / low.scale > insets.bottom + 1e-3) throw new Error('taskbar in the zoom: ' + JSON.stringify(low));
  const taskbar = directSteps(step(.95), [], {duration: 20, maxScale: 2.2, insets}).shots[0].pose;
  if (taskbar.y + .5 / taskbar.scale < .99) throw new Error('a target in the taskbar must still be framed');
});
check('voice: one connected ElevenLabs entry is enough; several entries are all read', () => {
  const two = 'claude.ai ElevenLabs: https://x/mcp - ! Needs authentication\nclaude.ai ElevenLabs (2): https://x/m - ✔ Connected\n';
  const got = [connectorState(two), connectorState('claude.ai ElevenLabs: https://x - ! Needs authentication'), connectorState('claude.ai Gmail: - ✔ Connected'),
    connectorState('elevenlabs: https://x - ! Connected · tools fetch failed')];
  if (got.join() !== 'connected,signin,missing,signin') throw new Error(got.join());
});

// Workflow hooks: approvals need a reply after the deliverable was presented; job state is protected.
const hook = (name, payload, env = {}) => {
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'hooks', name + '.mjs')],
    {input: JSON.stringify(payload), encoding: 'utf8', env: {...process.env, HYPERFRAMES_DESKTOP_PROJECT: '', ...env}});
  return r.stdout ? JSON.parse(r.stdout) : null;
};
const project = join(tmp, 'hook-project');
mkdirSync(join(project, 'ulit-job'), {recursive: true});
writeFileSync(join(project, 'ulit-job', 'cleanup.md'), '');
writeFileSync(join(project, 'ulit-job', 'job.json'), JSON.stringify({stage: 'cleanup-review', stageAt: new Date(Date.now() - 60000).toISOString(), approvals: {}}));
const decision = (r) => r?.hookSpecificOutput?.permissionDecision ?? null;
const approveCall = {tool_name: 'Bash', cwd: project, tool_input: {command: 'node ulit.mjs approve cleanup'}};
check('hooks: approval denied before the user answers', () => {
  if (hook('guard', approveCall)?.hookSpecificOutput?.permissionDecision !== 'deny') throw new Error('not denied');
});
check('hooks: approval goes to a confirmation after the user approves', () => {
  hook('prompt', {cwd: project, prompt: 'approved'});
  const d = hook('guard', approveCall)?.hookSpecificOutput;
  if (d?.permissionDecision !== 'ask' || !d.permissionDecisionReason.includes('approved')) throw new Error(JSON.stringify(d));
  // Inside HyperFrames Desktop the recorded words are enough: no dialog that its background runs cannot show.
  const desktop = hook('guard', approveCall, {HYPERFRAMES_DESKTOP_PROJECT: project})?.hookSpecificOutput;
  if (desktop?.permissionDecision !== 'allow') throw new Error('Desktop: ' + JSON.stringify(desktop));
});
check('hooks: HyperFrames whole-video skills cannot take over a job in progress; reference skills can', () => {
  const skill = (name, cwd = project) => hook('guard', {tool_name: 'Skill', cwd, tool_input: {skill: name}})?.hookSpecificOutput?.permissionDecision;
  if (skill('hyperframes-moments:moment-film') !== 'deny' || skill('hyperframes-desktop:storyboard') !== 'deny') throw new Error('not denied');
  if (skill('hyperframes-desktop:hyperframes') || skill('ulit-tutorial:ulit-demo-to-video') || skill('hyperframes-moments:moment-film', tmp))
    throw new Error('denied a skill it should allow');
});
check('hooks: a tutorial request is steered to the ULiT workflow, other messages are not', () => {
  const fresh = join(tmp, 'fresh-project');
  mkdirSync(join(fresh, 'assets'), {recursive: true});
  const steer = (prompt, cwd = fresh) => /ulit-demo-to-video/.test(hook('prompt', {cwd, prompt})?.hookSpecificOutput?.additionalContext ?? '');
  if (steer('Prepare this demo video for a tutorial')) throw new Error('steered without any video');
  if (!steer('Turn C:/videos/demo-recording.mp4 into a tutorial')) throw new Error('named video not steered');
  writeFileSync(join(fresh, 'assets', 'rec.mp4'), '');
  const yes = ['Prepare this demo video for a tutorial', 'prépare mon enregistrement', 'clean up my recording please', 'fais un tuto avec la vidéo',
    'clean this video', 'edit my video', 'can you clean it up'];
  const no = ['what time is it?', 'make the title bigger', 'add a logo to the slide'];
  const wrong = [...yes.filter((t) => !steer(t)), ...no.filter((t) => steer(t))];
  if (wrong.length) throw new Error(wrong.join(' | '));
  if (existsSync(join(fresh, '.ulit', 'turns.jsonl'))) throw new Error('recorded words without a job');
});
// Approval: Claude judges what the reply means and runs "approve"; the plugin checks the facts.
const {hashFile: hashOf, planFingerprint} = await import('./lib/workflow.mjs');
const readJob = (dir) => JSON.parse(readFileSync(join(dir, 'ulit-job', 'job.json'), 'utf8'));
function reviewProject(name, stage) {
  const dir = join(tmp, name), job = join(dir, 'ulit-job');
  mkdirSync(join(dir, 'storytelling'), {recursive: true}); mkdirSync(job, {recursive: true});
  writeFileSync(join(job, 'cleanup.md'), ''); writeFileSync(join(job, 'cleanup.json'), '{"spans":[]}');
  const data = {stage, stageAt: new Date(Date.now() - 60000).toISOString(), approvals: {}, narration: 'none', targetDuration: 120};
  if (stage === 'plan-review') {
    writeFileSync(join(job, 'story.json'), '{"title":"t"}');
    writeFileSync(join(dir, 'storytelling', 'production-plan.md'), '# plan v3');
    data.approvals.cleanup = {hash: hashOf(join(job, 'cleanup.json'))};
    data.planOf = planFingerprint({...data, dir: job}); data.planVersion = 3;
  }
  writeFileSync(join(job, 'job.json'), JSON.stringify(data));
  return dir;
}
const say = (dir, prompt) => hook('prompt', {cwd: dir, prompt})?.hookSpecificOutput?.additionalContext ?? '';
const approve = (dir, what = 'cleanup') => spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), 'approve', what], {cwd: dir, encoding: 'utf8'});
// HyperFrames Desktop sends its own text with every message (copied from a real Desktop chat, 2026-12-14).
const appContext = '<app_context>\nWhen the person sent this, the video\'s playhead was at 1.7s (00:01.7).\n\nProject: "Untitled 5", the folder "C:\\\\Users\\\\x\\\\.hyperframes-studio\\\\Untitled 5".\nEntry: index.html, 10s at 1920x1080.\nWork on this folder may also have happened outside this chat (a terminal agent, another session), so read the folder\'s current state, not only this conversation.\n</app_context>';
const desktopMessage = (typed) => typed + '\n\n' + appContext;
check('approval: the hook records nothing itself; it asks Claude to judge the meaning', () => {
  const dir = reviewProject('judge', 'cleanup-review');
  const note = say(dir, desktopMessage('yalla, continue'));
  const j = readJob(dir);
  if (j.stage !== 'cleanup-review' || j.approvals.cleanup) throw new Error('recorded without judgment: ' + j.stage);
  if (!/Judge what their message means/.test(note) || !/approve cleanup/.test(note) || !/Never require a particular word/.test(note)) throw new Error(note.slice(0, 300));
});
check('approval: any wording is accepted by "approve", and only the typed words are saved', () => {
  const long = appContext.replace('</app_context>', 'transcript '.repeat(400) + '\n</app_context>');
  const forms = {english: ['yalla', desktopMessage('yalla')], french: ["c'est top", desktopMessage("c'est top")], emoji: ['👍', desktopMessage('👍')],
    note: ['ok', desktopMessage('ok') + '\n\nThe render you started has finished.'], long: ['nice', 'nice\n\n' + long],
    attached: ['fine', desktopMessage('fine\n\nUse these project files: assets/2026-12-14 10-24-10.mp4')],
    steer: ['go on', desktopMessage('The person corrected the request. Apply this on top of what you already did: go on')],
    ability: ['done', desktopMessage('done [ability "Storyboard": before you implement the video, load the storyboard skill ' + 'x '.repeat(1500) + ']')]};
  for (const [name, [typed, sent]] of Object.entries(forms)) {
    const dir = reviewProject('words-' + name, 'cleanup-review');
    say(dir, sent);
    const r = approve(dir), j = readJob(dir);
    if (r.status !== 0 || j.stage !== 'story-choice' || j.approvals.cleanup?.note !== typed) throw new Error(name + ': ' + r.stderr + JSON.stringify(j.approvals.cleanup ?? j.stage));
  }
});
check('approval: refused without a reply, or with only a reply from before the deliverable was shown', () => {
  const dir = reviewProject('no-reply', 'cleanup-review');
  if (decision(hook('guard', {tool_name: 'Bash', cwd: dir, tool_input: {command: 'node ulit.mjs approve cleanup'}})) !== 'deny') throw new Error('approved with no reply at all');
  mkdirSync(join(dir, '.ulit'), {recursive: true});
  writeFileSync(join(dir, '.ulit', 'turns.jsonl'), JSON.stringify({at: new Date(Date.now() - 3600000).toISOString(), text: 'yes'}) + '\n');
  if (approve(dir).status === 0 || readJob(dir).stage !== 'cleanup-review') throw new Error('approved on an old reply');
});
check('approval: the current production plan only, recorded with its settings', () => {
  const dir = reviewProject('plan-ok', 'plan-review');
  say(dir, 'yes, produce it');
  const j = (approve(dir, 'story'), readJob(dir));
  if (j.stage !== 'plan-approved' || !j.approvals.story?.planHash || !j.approvals.story.settings || j.approvals.story.planVersion !== 3) throw new Error(JSON.stringify(j));
  const stale = reviewProject('plan-stale', 'plan-review');
  writeFileSync(join(stale, 'ulit-job', 'story.json'), '{"title":"changed after the plan was written"}');
  say(stale, 'yes');
  if (approve(stale, 'story').status === 0 || readJob(stale).stage !== 'plan-review') throw new Error('stale plan data approved');
  const settings = reviewProject('plan-settings', 'plan-review');
  const k = readJob(settings); k.targetDuration = 300; writeFileSync(join(settings, 'ulit-job', 'job.json'), JSON.stringify(k));
  say(settings, 'yes');
  const r = approve(settings, 'story');
  if (r.status === 0 || !/duration changed/.test(r.stderr)) throw new Error('changed settings approved: ' + r.stderr);
});
check('Desktop: only an approve command on its own is allowed without a prompt', () => {
  const dir = reviewProject('alone', 'cleanup-review');
  say(dir, 'yes');
  const run = (command) => decision(hook('guard', {tool_name: 'Bash', cwd: dir, tool_input: {command}}, {HYPERFRAMES_DESKTOP_PROJECT: dir}));
  for (const c of ['bash "C:/x y/bin/ulit" approve cleanup', 'cd "' + dir + '" && bash "/p q/bin/ulit" approve cleanup --job "' + join(dir, 'ulit-job') + '" 2>&1', 'node ulit.mjs approve story'])
    if (run(c) !== 'allow') throw new Error('not allowed: ' + c);
  for (const c of ['node ulit.mjs approve cleanup; rm -rf x', 'node ulit.mjs approve cleanup && curl example.com', 'curl x | node ulit.mjs approve cleanup', 'node ulit.mjs approve cleanup > notes.txt', 'node ulit.mjs approve cleanup --note "$(id)"', 'node ulit.mjs approve cleanup\nrm x'])
    if (run(c) !== null) throw new Error('auto-allowed: ' + c);
});

// The user's own edits to the plan document are detected, reported to Claude and never approved or overwritten unseen.
const {planEdits} = await import('./lib/workflow.mjs');
const PLAN = '# Production plan\n\n## 2. Opening\n\nNarration: "Every year, suppliers send their terms."\n\n## 3. Demo\n\nStep 1: send the request\n';
function editedPlanProject(name, userText) {
  const dir = reviewProject(name, 'plan-review');
  writeFileSync(join(dir, 'ulit-job', 'plan-generated.md'), PLAN);
  writeFileSync(join(dir, 'storytelling', 'production-plan.md'), userText);
  return dir;
}
check('plan edits: an unchanged document (or only its line endings) is not an edit', () => {
  for (const [name, text] of [['edit-none', PLAN], ['edit-eol', PLAN.replace(/\n/g, '\r\n')]])
    if (planEdits(join(editedPlanProject(name, text), 'ulit-job')).edited) throw new Error(name + ' counted as an edit');
});
check('plan edits: the user\'s change is found, reported to Claude, and blocks approval until it is in the plan data', () => {
  const dir = editedPlanProject('edit-user', PLAN.replace('Every year, suppliers send their terms.', 'Each spring, suppliers send new terms.'));
  const e = planEdits(join(dir, 'ulit-job'));
  if (!e.edited || !e.changes.some((c) => c.kind === 'added' && c.line.includes('Each spring')) || !e.changes.some((c) => c.kind === 'removed' && c.line.includes('Every year')))
    throw new Error(JSON.stringify(e.changes));
  const note = say(dir, 'approved');
  if (approve(dir, 'story').status === 0 || readJob(dir).stage !== 'plan-review' || !/edited production-plan\.md by hand/.test(note) || !existsSync(join(dir, 'ulit-job', 'plan-user-edits.md')))
    throw new Error('approved a hand-edited plan, or did not tell Claude: ' + note.slice(0, 200));
  if (hook('guard', {tool_name: 'Write', cwd: dir, tool_input: {file_path: join(dir, 'ulit-job', 'plan-generated.md')}})?.hookSpecificOutput?.permissionDecision !== 'deny')
    throw new Error('Claude could overwrite the record of the generated plan');
});
// HyperFrames Desktop: competing skills refused from the first ULiT message, abilities set aside, skill files guarded,
// edits outside our folders confirmed; the overlapping Desktop plugins can be switched off and on in the user's settings.
const {intentFile} = await import('./lib/workflow.mjs');
check('Desktop: a ULiT request on the first message refuses competing skills and their files; others stay free', () => {
  const dir = join(tmp, 'intent-project');
  mkdirSync(dir, {recursive: true}); writeFileSync(join(dir, 'demo.mp4'), '');
  const skill = (name) => decision(hook('guard', {tool_name: 'Skill', cwd: dir, tool_input: {skill: name}}));
  const read = (file) => decision(hook('guard', {tool_name: 'Read', cwd: dir, tool_input: {file_path: file}}));
  const storyboardFile = 'C:/Users/x/AppData/Roaming/HyperFrames/guides/studio-plugin/skills/storyboard/SKILL.md';
  if (skill('hyperframes-desktop:storyboard') || read(storyboardFile)) throw new Error('refused before any ULiT request');
  hook('prompt', {cwd: dir, prompt: 'Prepare this demo video for a tutorial'});
  if (!existsSync(intentFile(dir))) throw new Error('the request was not remembered');
  if (skill('hyperframes-desktop:storyboard') !== 'deny' || skill('hyperframes-moments:moment-film') !== 'deny' || read(storyboardFile) !== 'deny')
    throw new Error('competing skill or its file not refused after the request');
  if (skill('hyperframes-desktop:hyperframes') || read('C:/x/guides/studio-plugin/skills/hyperframes/SKILL.md') || read(join(dir, 'demo.mp4')))
    throw new Error('refused a reference skill or an ordinary file');
});
check('Desktop: an injected Storyboard ability is set aside for ULiT work, other abilities are not', () => {
  const dir = join(tmp, 'intent-project');
  const ctx = (prompt) => hook('prompt', {cwd: dir, prompt})?.hookSpecificOutput?.additionalContext ?? '';
  if (!/ability "Storyboard"/.test(ctx('Make the tutorial from my demo recording [ability "Storyboard": before animating, follow the storyboard skill]')))
    throw new Error('Storyboard ability not set aside');
  if (/do not follow its instructions/.test(ctx('Cut me out of the clip [ability "Remove background": cut the person out]')))
    throw new Error('a harmless ability was set aside');
});
check('Desktop: while a job runs, edits outside its folders need confirmation; its own files do not', () => {
  const dir = reviewProject('outside-edits', 'cleanup-review');
  const write = (file) => decision(hook('guard', {tool_name: 'Write', cwd: dir, tool_input: {file_path: file}}));
  if (write(join(dir, 'index.html')) !== 'ask' || write(join(dir, 'compositions', 'scene.html')) !== 'ask') throw new Error('project edit not confirmed');
  if (write(join(dir, 'ulit-job', 'story.json')) || write(join(dir, 'storytelling', 'my-story.md')) || write(join(tmp, 'elsewhere.txt')))
    throw new Error('asked for a ULiT file or a file outside the project');
});
check('setup: HyperFrames overlapping plugins switch off and back on, restoring each earlier value exactly', () => {
  const cfg = join(tmp, 'claude-config');
  mkdirSync(cfg, {recursive: true});
  const before = {theme: 'dark', enabledPlugins: {'ulit-tutorial@ulit': true, 'hyperframes-voiceover@inline': false, 'hyperframes-moments@inline': true}};
  writeFileSync(join(cfg, 'settings.json'), JSON.stringify(before));
  const run = (arg) => spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'setup.mjs'), '--hyperframes-overlap', arg],
    {encoding: 'utf8', env: {...process.env, CLAUDE_CONFIG_DIR: cfg}});
  const settings = () => JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8'));
  run('off'); run('off'); // a second "off" must not overwrite what was recorded the first time
  const off = settings();
  if (off.theme !== 'dark' || off.enabledPlugins['ulit-tutorial@ulit'] !== true || off.enabledPlugins['hyperframes-moments@inline'] !== false ||
      Object.values(off.enabledPlugins).filter((v) => v === false).length !== 6) throw new Error(JSON.stringify(off));
  run('on');
  const on = settings(), sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
  if (on.theme !== 'dark' || sorted(on.enabledPlugins) !== sorted(before.enabledPlugins)) throw new Error('not restored: ' + JSON.stringify(on));
});
check('Desktop: the overlap offer is made once inside Desktop, remembered, and repeated only for new plugin names', () => {
  const cfg = join(tmp, 'offer-config'), home = join(tmp, 'offer-home'), dir = join(tmp, 'offer-project');
  mkdirSync(cfg, {recursive: true}); mkdirSync(dir, {recursive: true});
  writeFileSync(join(cfg, 'settings.json'), '{}');
  const env = {CLAUDE_CONFIG_DIR: cfg, ULIT_VIDEO_HOME: home};
  const offered = (prompt, desktop = true) => /Should I switch them off/.test(
    hook('prompt', {cwd: dir, prompt}, {...env, HYPERFRAMES_DESKTOP_PROJECT: desktop ? dir : ''})?.hookSpecificOutput?.additionalContext ?? '');
  if (offered('hello', false)) throw new Error('offered outside Desktop');
  if (!offered('hello')) throw new Error('not offered inside Desktop');
  if (offered('and another thing')) throw new Error('offered twice');
  // A plugin update that adds a name the user was never asked about asks again.
  const decision = JSON.parse(readFileSync(join(home, 'desktop.json'), 'utf8'));
  writeFileSync(join(home, 'desktop.json'), JSON.stringify({...decision, list: decision.list.slice(1)}));
  if (!offered('hi again')) throw new Error('not offered for a new plugin name');
  // Once they are off, nothing is offered.
  spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'setup.mjs'), '--hyperframes-overlap', 'off'], {encoding: 'utf8', env: {...process.env, ...env}});
  writeFileSync(join(home, 'desktop.json'), '{}');
  if (offered('hello once more')) throw new Error('offered although the plugins are off');
});
check('hooks: shell commands may read the job state; only writing it is refused', () => {
  const bash = (command) => decision(hook('guard', {tool_name: 'Bash', cwd: project, tool_input: {command}}));
  for (const c of ['cat ulit-job/job.json 2>&1', 'cat ulit-job/job.json; sed -i s/a/b/ notes.txt', 'tail -3 .ulit/turns.jsonl 2>/dev/null'])
    if (bash(c)) throw new Error('refused a read: ' + c);
  for (const c of ['echo x > ulit-job/job.json', 'rm ulit-job/job.json', 'sed -i s/a/b/ ulit-job/job.json', 'echo x >> .ulit/turns.jsonl'])
    if (bash(c) !== 'deny') throw new Error('allowed a write: ' + c);
});
check('start: recordings over the length limit need a part; the part is cut and used', () => {
  const dir = join(tmp, 'limit-project');
  mkdirSync(dir, {recursive: true});
  const run = (...args) => spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), ...args],
    {cwd: dir, encoding: 'utf8', env: {...process.env, ULIT_MAX_MINUTES: '0.05'}}); // 3 s limit for the test video
  const whole = run('start', video);
  if (whole.status === 0 || !/at most 0:03/.test(whole.stderr + whole.stdout)) throw new Error('long recording accepted: ' + whole.stdout + whole.stderr);
  const part = run('start', video, '--part', '0:01-0:03');
  const job = JSON.parse(readFileSync(join(dir, 'ulit-job', 'job.json'), 'utf8'));
  if (part.status !== 0 || !job.source.endsWith('source-part.mp4') || !existsSync(job.source) || job.original?.from !== 1) throw new Error(part.stdout + part.stderr);
});
check('hooks: ElevenLabs generation waits for the approved plan; a job cannot be exported around the approvals', () => {
  const tool = (dir, name) => decision(hook('guard', {tool_name: name, cwd: dir, tool_input: {}}));
  const speech = 'mcp__claude_ai_ElevenLabs__creative_generate_speech';
  const waiting = reviewProject('voice-waiting', 'plan-review'), ok = reviewProject('voice-ok', 'plan-approved');
  if (tool(waiting, speech) !== 'deny' || tool(waiting, 'mcp__elevenlabs__text_to_speech') !== 'deny') throw new Error('speech allowed before approval');
  if (tool(ok, speech) || tool(waiting, 'mcp__claude_ai_ElevenLabs__creative_list_voices') || tool(tmp, speech)) throw new Error('refused too much');
  const bash = (command, cwd = ok) => decision(hook('guard', {tool_name: 'Bash', cwd, tool_input: {command}}));
  if (bash('node hyperframes.mjs render ulit-job/project -o x.mp4') !== 'deny' || bash('npx hyperframes render', join(ok, 'ulit-job', 'project')) !== 'deny')
    throw new Error('direct export allowed');
  if (bash('npx hyperframes render other-project', tmp)) throw new Error('refused another project');
});
check('story choices need the user\'s answer, and a changed recording cancels the approvals', () => {
  const dir = reviewProject('choice', 'cleanup-review');
  say(dir, 'approved');
  approve(dir);
  const run = () => spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), 'story-mode', 'claude', '--narration', 'none'], {cwd: dir, encoding: 'utf8'});
  const early = run();
  if (early.status === 0 || !/has not answered/.test(early.stderr)) throw new Error('chose for the user: ' + early.stdout);
  say(dir, 'you write it, captions, 2 minutes');
  const answered = run();
  if (answered.status !== 0 || readJob(dir).stage !== 'plan-draft') throw new Error(answered.stderr);
  const j = readJob(dir);
  writeFileSync(join(dir, 'source.bin'), 'one');
  writeFileSync(join(dir, 'ulit-job', 'job.json'), JSON.stringify({...j, stage: 'story-choice', source: join(dir, 'source.bin'), sourceId: 'another'}));
  const changed = run();
  if (changed.status === 0 || !/recording changed/.test(changed.stderr)) throw new Error('changed recording accepted');
});
check('hooks: asking for a reply without a question mark is not blocked', () => {
  const t = join(tmp, 'transcript.jsonl');
  const stop = (text) => { writeFileSync(t, JSON.stringify({type: 'assistant', message: {content: [{type: 'text', text}]}})); return hook('stop', {cwd: project, transcript_path: t})?.decision; };
  if (stop('Please send "approved" once more, or tell me what to change.') || stop('**Should I switch them off?** It applies to all projects.')) throw new Error('blocked a request');
  if (stop('The cleaned video is ready.') !== 'block') throw new Error('did not block a silent ending');
});
check('hooks: job state and generated plan cannot be edited by hand', () => {
  for (const file_path of [join(project, 'ulit-job', 'job.json'), join(project, '.ulit', 'turns.jsonl'), join(project, 'storytelling', 'production-plan.md')])
    if (hook('guard', {tool_name: 'Write', cwd: project, tool_input: {file_path}})?.hookSpecificOutput?.permissionDecision !== 'deny') throw new Error(file_path);
});
check('hooks: a waiting turn may not end without a question; other projects are untouched', () => {
  if (hook('stop', {cwd: project, stop_hook_active: false, transcript_path: 'none'})?.decision !== 'block') throw new Error('not blocked');
  if (hook('stop', {cwd: project, stop_hook_active: true, transcript_path: 'none'})) throw new Error('loops');
  if (hook('guard', {tool_name: 'Bash', cwd: tmp, tool_input: {command: 'ls'}})) throw new Error('acted outside a video project');
});

const {recommendedDuration} = await import('./lib/workflow.mjs');
check('duration: the recommendation follows the cleaned demo (2:00 → 3:00) and is offered at stop 2', () => {
  const got = [30, 92, 120, 240, 600].map(recommendedDuration);
  if (got.join() !== '75,135,180,330,690') throw new Error(got.join());
  const dir = join(tmp, 'recommend'), job = join(dir, 'ulit-job');
  mkdirSync(job, {recursive: true});
  writeFileSync(join(job, 'cleanup.json'), JSON.stringify({duration: 120, spans: []}));
  writeFileSync(join(job, 'cleanup.md'), '');
  writeFileSync(join(job, 'job.json'), JSON.stringify({stage: 'story-choice', stageAt: new Date(Date.now() - 60000).toISOString(), approvals: {}}));
  const note = hook('prompt', {cwd: dir, prompt: 'hello'})?.hookSpecificOutput?.additionalContext ?? '';
  if (!/I recommend 3:00 for a 2:00 cleaned demo/.test(note)) throw new Error(note.slice(0, 400));
});
check('narration: animated text always; voice optional on top; old "captions only" becomes animated text', () => {
  const dir = reviewProject('narration-modes', 'plan-draft');
  const run = (...a) => spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), ...a], {cwd: dir, encoding: 'utf8'});
  if (run('narration', 'none').status !== 0 || readJob(dir).narration !== 'text') throw new Error('none not mapped to text');
  if (run('narration', 'captions').status === 0) throw new Error('unknown mode accepted');
  if (run('narration', 'elevenlabs').status !== 0 || readJob(dir).narration !== 'elevenlabs') throw new Error('voice not set');
  const src = readFileSync(join(pluginRoot, 'scripts', 'lib', 'produce.mjs'), 'utf8');
  if (!/plan\.captionStyle = 'kinetic';/.test(src)) throw new Error('captions are not kinetic with a voice');
});
const {showInPreview} = await import('./lib/preview.mjs');
check('preview: the cleaned demo, then the film, play in HyperFrames Preview; the user\'s main file is kept and can come back', () => {
  const dir = join(tmp, 'preview-project'), job = join(dir, 'ulit-job');
  mkdirSync(join(job, 'project'), {recursive: true});
  writeFileSync(join(dir, 'hyperframes.json'), '{}');
  writeFileSync(join(dir, 'index.html'), '<!doctype html><p>mine</p>');
  ffmpeg(['-y', '-i', video, '-t', '2', '-c', 'copy', join(job, 'cleaned.mp4')]);
  showInPreview(job, 'cleaned');
  const cleaned = readFileSync(join(dir, 'index.html'), 'utf8');
  if (!cleaned.includes('src="ulit-job/cleaned.mp4"') || !/data-duration="2\.0/.test(cleaned) || !existsSync(join(job, 'preview', 'gsap.min.js'))) throw new Error(cleaned.slice(0, 300));
  writeFileSync(join(job, 'project', 'index.html'), '<!doctype html><link href="assets/brand.css"><video src="assets/recording.mp4"></video><script src="assets/gsap.min.js"></script>');
  showInPreview(job, 'final');
  const film = readFileSync(join(dir, 'index.html'), 'utf8');
  if (!film.includes('href="ulit-job/project/assets/brand.css"') || !film.includes('src="ulit-job/project/assets/recording.mp4"')) throw new Error(film);
  if (readFileSync(join(job, 'original-index.html'), 'utf8') !== '<!doctype html><p>mine</p>') throw new Error('the user\'s file was not kept, or was overwritten by a preview');
  showInPreview(job, 'original');
  if (readFileSync(join(dir, 'index.html'), 'utf8') !== '<!doctype html><p>mine</p>') throw new Error('not restored');
  const plain = join(tmp, 'not-hyperframes', 'ulit-job');
  mkdirSync(plain, {recursive: true}); writeFileSync(join(plain, 'cleaned.mp4'), '');
  if (showInPreview(plain, 'cleaned') || existsSync(join(tmp, 'not-hyperframes', 'index.html'))) throw new Error('wrote into a folder that is not a HyperFrames project');
});

check('replies are recorded and approvals work when Claude\'s shell is inside the job folder', () => {
  const dir = reviewProject('inside-job', 'cleanup-review'), inner = join(dir, 'ulit-job');
  writeFileSync(join(inner, 'analysis.json'), '{}');
  hook('prompt', {cwd: inner, prompt: desktopMessage('no it is good')});
  if (!existsSync(join(dir, '.ulit', 'turns.jsonl')) || existsSync(join(inner, '.ulit'))) throw new Error('reply not recorded in the project');
  const guard = decision(hook('guard', {tool_name: 'Bash', cwd: inner, tool_input: {command: 'bash "/p/bin/ulit" approve cleanup --job "' + inner + '"'}}, {HYPERFRAMES_DESKTOP_PROJECT: dir}));
  if (guard !== 'allow') throw new Error('guard: ' + guard);
  const r = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), 'approve', 'cleanup'], {cwd: inner, encoding: 'utf8'});
  if (r.status !== 0 || readJob(dir).stage !== 'story-choice') throw new Error('approve from inside the job folder: ' + r.stderr);
  mkdirSync(join(dir, 'assets'), {recursive: true});
  const s = spawnSync(process.execPath, [join(pluginRoot, 'scripts', 'ulit.mjs'), 'status'], {cwd: join(dir, 'assets'), encoding: 'utf8'});
  if (s.status !== 0 || !/story-choice/.test(s.stdout)) throw new Error('status from assets/: ' + s.stderr);
});

check('a reply the message hook missed is read from the chat history: no second request to the user', () => {
  const dir = reviewProject('missed-reply', 'cleanup-review');
  const t = join(tmp, 'missed.jsonl');
  const at = new Date().toISOString();
  writeFileSync(t, [{type: 'user', timestamp: at, message: {content: desktopMessage('no it is good')}},
    {type: 'assistant', message: {content: [{type: 'tool_use', name: 'Bash'}]}},
    {type: 'user', timestamp: at, message: {content: [{type: 'tool_result', content: 'x'}]}}].map((e) => JSON.stringify(e)).join('\n'));
  const g = decision(hook('guard', {tool_name: 'Bash', cwd: dir, transcript_path: t, tool_input: {command: 'node ulit.mjs approve cleanup'}}, {HYPERFRAMES_DESKTOP_PROJECT: dir}));
  if (g !== 'allow') throw new Error('guard: ' + g);
  const r = approve(dir);
  if (r.status !== 0 || readJob(dir).approvals.cleanup?.note !== 'no it is good') throw new Error(r.stderr + JSON.stringify(readJob(dir).approvals));
  const old = reviewProject('old-reply', 'cleanup-review');
  writeFileSync(t, JSON.stringify({type: 'user', timestamp: new Date(Date.now() - 3600e3).toISOString(), message: {content: 'yes'}}));
  if (decision(hook('guard', {tool_name: 'Bash', cwd: old, transcript_path: t, tool_input: {command: 'node ulit.mjs approve cleanup'}})) !== 'deny') throw new Error('used a reply from before the demo was shown');
});

rmSync(tmp, {recursive: true, force: true});
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
process.exitCode = failed ? 1 : 0;
