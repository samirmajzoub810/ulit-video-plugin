#!/usr/bin/env node
// One entry point for the business workflow, with approval gates that cannot be skipped:
//   start → analyze → clean → [user approves cleaned demo] → story choice + film duration → plan → [user approves plan] → produce
// Phase 1 (clean) removes only what is not worth watching: its length follows from the content. Phase 2 fits the demo
// to the duration the user asks for (lib/fit.mjs), shown in the production plan before anything is produced.
// Approvals need the user's own words (recorded by the plugin's hooks) after the deliverable was presented.
// Usage: node ulit.mjs <command> [options]   (run `node ulit.mjs help`)
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { analyze } from './lib/analyze.mjs';
import { planCleanup, renderCleanup } from './lib/clean.mjs';
import { overview, produce, hashFile, actionList, quality, normalize, voiceLines, fitFor } from './lib/produce.mjs';
import { spawnSync } from 'node:child_process';
import { proposeFocus, proofSheets, setPoint, verify, loadFocus } from './lib/focus.mjs';
import { clock, parseRange } from './lib/vision.mjs';
import { tools, probe, ffmpeg } from './lib/tools.mjs';
import { contactSheet, evenly } from './lib/sheet.mjs';
import { actionTimeline } from './lib/actions.mjs';
import { STAGES, projectOf, approvalEvidence, storytellingDir, recordApproval, planFingerprint, settingsOf, planEdits, writePlanEdits, intentFile, fingerprint, turnsSince, projectDir, recommendedDuration, demoLength } from './lib/workflow.mjs';
import { videoInsets } from './lib/insets.mjs';
import { showInPreview } from './lib/preview.mjs';
const shown = (file, what) => { if (file) console.log(`Shown in HyperFrames Preview: the ${what} now plays as the project's main video (${file}).`); };
import { writePlan, USER_TEMPLATE } from './lib/plan.mjs';

// The command is the first word that is not an option or an option's value (options may come first).
const argv = process.argv.slice(2);
const VALUED = new Set(['--part', '--narration', '--set', '--verify', '--emphasis', '--job', '--focus', '--duration', '--restore', '--remove', '--by', '--note', '--copy-to']);
const commandIndex = argv.findIndex((v, i) => !v.startsWith('--') && !VALUED.has(argv[i - 1]));
const command = commandIndex >= 0 ? argv[commandIndex] : undefined;
const rest = argv.filter((_, i) => i !== commandIndex);
const flag = (name) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : undefined; };
const flags = (name) => rest.flatMap((v, i) => rest[i - 1] === '--' + name ? [v] : []);
const has = (name) => rest.includes('--' + name);
// Without --job: the project's ulit-job/, also when the shell is inside the job folder or another subfolder.
const jobDir = flag('job') ? resolve(flag('job')) : existsSync('job.json') && existsSync('analysis.json') ? resolve('.') : join(projectOf('.'), 'ulit-job');
const jobFile = join(jobDir, 'job.json');

const NEXT = Object.fromEntries(Object.entries(STAGES).map(([k, v]) => [k, v.next]));

function load() {
  if (!existsSync(jobFile)) fail('No video job here. Start one with: node ulit.mjs start "<video.mp4>"');
  const job = JSON.parse(readFileSync(jobFile, 'utf8'));
  return {...job, dir: jobDir};
}
function save(job, stage) {
  if (stage && stage !== job.stage) job.stageAt = new Date().toISOString();
  if (stage) job.stage = stage;
  job.updated = new Date().toISOString();
  const {dir, ...data} = job;
  writeFileSync(jobFile, JSON.stringify(data, null, 1));
  console.log('\nStage: ' + job.stage + '\nNext: ' + NEXT[job.stage]);
}
// The project of the job folder: where the plugin's hooks keep the user's ULiT request (.ulit/intent.json).
function releaseIntent() { try { rmSync(intentFile(resolve(jobDir, '..')), {force: true}); } catch { /* none */ } }
// Recordings longer than this are not analysed whole (time and tokens): the user picks the part that shows the workflow.
const MAX_SECONDS = Number(process.env.ULIT_MAX_MINUTES ?? 9) * 60;
function fail(message) { console.error('\n✗ ' + message); process.exit(1); }
// "2:30", "150", "2 min", "natural" (= no target: the film keeps the length of its content).
function parseDuration(v) {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return undefined;
  if (/^(recommended|recommandée?)$/.test(t)) {
    const r = recommendedDuration(demoLength(jobDir));
    if (!r) fail('Run clean first: the recommendation follows from the cleaned demo.');
    return r;
  }
  if (/^(natural|none|auto|free)$/.test(t)) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(m|min|minutes?)$/.exec(t);
  const s = m ? Number(m[1]) * 60 : /^\d+(:\d{1,2}){0,2}$/.test(t) ? t.split(':').map(Number).reduce((a, p) => a * 60 + p, 0) : NaN;
  if (!(s >= 10)) fail('Give the film duration as 2:30, 150 (seconds), "3 min" or "natural".');
  return s;
}
// Animated text (kinetic typography) is always used; a voice (ElevenLabs) is optional on top of it. Asked at stop 2.
// Choosing a voice is the only moment the ElevenLabs connection is checked (voice-status); audio only after plan approval.
// "none" (plain captions, before 0.15.0) is read as "text".
function setNarration(job, mode) {
  if (mode === undefined) return;
  if (mode === 'none') mode = 'text';
  if (!['elevenlabs', 'text'].includes(mode)) fail('Narration must be text (animated text) or elevenlabs (animated text and a voice).');
  job.narration = mode;
  console.log('Narration: ' + (mode === 'text' ? 'animated text: narration lines appear as kinetic captions, key words carry the mood'
    : 'animated text and an ElevenLabs voice. Check the connection now with: voice-status (audio is made only after the plan is approved)'));
}
function setDuration(job, value) {
  const target = parseDuration(value);
  if (target === undefined) return;
  job.targetDuration = target;
  console.log('Film duration: ' + (target ? 'about ' + clock(target) + ' (the demo is fitted to it in the production plan)' : 'natural (the length of the content)'));
}
function gate(job, name, file) {
  if (job.sourceId && (!existsSync(job.source) || fingerprint(job.source) !== job.sourceId))
    fail('The recording changed (or moved) since this video was started, so the approvals no longer describe it. Start again: start "<video>" --new');
  const approval = job.approvals?.[name];
  if (!approval) fail(`The ${name === 'cleanup' ? 'cleaned demo' : 'story'} has not been approved by the user yet. Show it to them and run "approve ${name}" only after they agree.`);
  if (!existsSync(file) || approval.hash !== hashFile(file)) fail(`${basename(file)} changed after the user approved it. Show the new version and get approval again.`);
  const planFile = join(storytellingDir(job.dir), 'production-plan.md');
  if (name === 'story' && approval.planHash && (!existsSync(planFile) || approval.planHash !== hashFile(planFile)))
    fail('The production plan changed after the user approved it. Present the new version and get approval again.');
  if (name === 'story' && approval.settings && approval.settings !== settingsOf(job))
    fail('Voice/captions or the film duration changed after the user approved the plan. Run plan, present it again and get approval.');
}
const story = (job) => {
  const file = join(job.dir, 'story.json');
  if (!existsSync(file)) fail('Missing story.json. Write the story draft with the ulit-story-concept skill first.');
  return {file, draft: JSON.parse(readFileSync(file, 'utf8'))};
};

switch (command) {
  case 'start': {
    const video = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!video || !existsSync(video)) fail('Give the path of the demo video: start "<video.mp4>"');
    if (existsSync(jobFile) && !has('new')) fail('A job already exists in ' + jobDir + '. Use --job <folder> for another video, or --new to restart.');
    tools();
    let info;
    try { info = probe(video); } catch { fail('This file is not a readable video. Give the path of the demo recording (MP4).'); }
    if (!(info.duration > 0)) fail('This video has no length (empty or damaged file).');
    let source = resolve(video), original = null;
    const part = flag('part') ? parseRange(flag('part')) : null;
    if (part) {
      const [a, b] = [Math.max(0, part[0]), Math.min(info.duration, part[1])];
      if (!(b - a >= 2)) fail('The part must last at least 2 seconds and lie inside the recording (' + clock(info.duration) + ').');
      if (b - a > MAX_SECONDS + .5) fail(`That part lasts ${clock(b - a)}; the limit is ${clock(MAX_SECONDS)}. Choose a shorter part.`);
      mkdirSync(jobDir, {recursive: true});
      source = join(jobDir, 'source-part.mp4');
      // Stream copy: fast, no quality loss (starts on the nearest keyframe, at most a second or two early).
      ffmpeg(['-y', '-ss', String(a), '-to', String(b), '-i', resolve(video), '-c', 'copy', '-avoid_negative_ts', 'make_zero', source]);
      original = {file: resolve(video), from: +a.toFixed(2), to: +b.toFixed(2)};
      console.log(`Using ${clock(a)}–${clock(b)} of the recording (${clock(b - a)}). Times in the cleanup refer to this part.`);
    } else if (info.duration > MAX_SECONDS + .5) {
      fail(`This recording lasts ${clock(info.duration)}. To keep the work fast and affordable, the plugin works on at most ${clock(MAX_SECONDS)} at a time. ` +
        'Ask the user which part shows the workflow to explain, then: start "<video>" --part 12:30-20:00. To help them choose: preview "<video>" ' +
        '(one picture with times). A meeting recording can also be split into several videos (--job <folder> for each).');
    }
    mkdirSync(jobDir, {recursive: true});
    // Voice or captions is a storytelling choice, asked at stop 2 (story-mode --narration), not here: cleanup uses neither.
    save({source, sourceId: fingerprint(source), ...(original ? {original} : {}), created: new Date().toISOString(), approvals: {}, dir: jobDir}, 'started');
    releaseIntent(); // the job itself now marks the project as ULiT work
    console.log(`Video: ${clock(original ? original.to - original.from : info.duration)} at ${info.width}×${info.height}. Job folder: ${jobDir}`);
    break;
  }
  case 'preview': {
    // One overview picture of a recording (24 frames with their times), to choose the part to use. No analysis, no job.
    const video = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!video || !existsSync(video)) fail('Give the path of the recording: preview "<video.mp4>"');
    tools();
    const info = probe(video);
    const times = evenly([[0, info.duration]], 24);
    const out = resolve('ulit-preview.png');
    contactSheet(video, times, out, {columns: 6, tileWidth: 320, labels: times.map(clock)});
    console.log(`Overview of ${clock(info.duration)}: ${out} (24 frames, each labelled with its time).`);
    break;
  }
  case 'analyze': {
    const job = load();
    await analyze(job, {transcript: !has('no-transcript')});
    // A new analysis means a new cleanup: earlier approvals no longer describe what would be produced.
    if (job.approvals.cleanup || job.approvals.story) console.log('The earlier approvals are cancelled: show the new cleaned demo again.');
    job.approvals = {};
    job.sourceId = fingerprint(job.source);
    save(job, 'analyzed');
    break;
  }
  case 'clean': case 'adjust': {
    const job = load();
    const analysis = JSON.parse(readFileSync(join(job.dir, 'analysis.json'), 'utf8'));
    const previous = command === 'adjust' && existsSync(join(job.dir, 'cleanup.json')) ? JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8')) : null;
    if (command === 'adjust' && !previous) fail('Run clean first.');
    const options = previous ? {...previous.options, focus: previous.focus} : {};
    if (flags('focus').length) options.focus = flags('focus').map(parseRange);
    options.restore = [...(options.restore ?? []), ...flags('restore').map(parseRange)];
    options.remove = [...(options.remove ?? []), ...flags('remove').map(parseRange)];
    // Browser tabs, address bar and taskbar: kept unless the user asks to hide them.
    if (has('hide-bars')) options.hideBars = true;
    if (has('show-bars')) delete options.hideBars;
    let region = analysis.region;
    if (options.hideBars) {
      const {x, y, w, h} = region;
      const bars = videoInsets(job.source, analysis.probe.duration, {crop: region});
      const top = 2 * Math.round(bars.top * h / 2), bottom = 2 * Math.round(bars.bottom * h / 2);
      region = {x, y: y + top, w, h: bottom - top};
      console.log(top || bottom < h ? `Hiding the bars: ${top} px at the top, ${h - bottom} px at the bottom.` : 'No fixed bars were found to hide.');
    }
    const focus = options.focus?.length ? options.focus : analysis.productSpans;
    const fineFile = join(job.dir, 'fine-actions.json');
    const key = JSON.stringify(options.hideBars ? [focus, region] : focus);
    let fine = existsSync(fineFile) ? JSON.parse(readFileSync(fineFile, 'utf8')) : null;
    if (!fine || fine.key !== key) {
      console.log('Reading the actions in detail (typing, clicks, dialogs)...');
      fine = {key, events: await actionTimeline(job.source, {ranges: focus, crop: region})};
      writeFileSync(fineFile, JSON.stringify(fine));
    }
    const cleanup = renderCleanup(job, planCleanup({...analysis, region}, options, fine.events));
    delete job.approvals.cleanup; delete job.approvals.story;
    const d = cleanup.diagnosis;
    console.log(`Cleaned demo: ${clock(cleanup.sourceDuration)} → ${clock(cleanup.duration)} (${cleanup.spans.length} part(s), all at real speed). ` +
      `Diagnosis: ${d.verdict}${d.cropped ? ', framed on the product' : ''}; removed ${clock(d.removedInside)} of pauses/blank screens inside the workflow and ${clock(d.removedOutside)} outside it. ` +
      'Files: cleaned.mp4, cleaned-sheet.png, cleanup.md (every removal with its reason)');
    shown(showInPreview(job.dir, 'cleaned'), 'cleaned demo');
    save(job, 'cleanup-review');
    break;
  }
  case 'approve': {
    // Claude runs this when the user's reply means yes. It records their exact words, and only for the current version
    // (lib/workflow.mjs recordApproval). Without hooks (e.g. Codex) the approval is marked "agent-reported".
    const job = load();
    const what = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['cleanup', 'story'].includes(what)) fail('approve cleanup | approve story');
    const file = join(job.dir, what === 'cleanup' ? 'cleanup.json' : 'story.json');
    const done = job.approvals?.[what];
    if (done && existsSync(file) && done.hash === hashFile(file) && job.stage !== (what === 'cleanup' ? 'cleanup-review' : 'plan-review')) {
      console.log(`Already approved by the user (${done.evidence}, "${String(done.note).slice(0, 80)}").`); save(job); break;
    }
    const ev = approvalEvidence(job);
    if (ev.hooks && !ev.turn) fail('The user has not replied since it was presented. Present it, ask, and wait for their answer.');
    const r = recordApproval(job, what, {turn: ev.turn, by: flag('by') ?? 'user', note: flag('note') ?? '', evidence: ev.hooks ? undefined : 'no hooks (agent-reported)'});
    if (!r.ok) fail('Cannot record the approval: ' + r.reason + '. ' + (NEXT[job.stage] ?? ''));
    console.log(`Approval of the ${r.label} recorded.`);
    save(job);
    break;
  }
  case 'story-mode': {
    // After the cleaned demo is approved: does the user write the storytelling, or does Claude?
    const job = load();
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    const mode = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['claude', 'user'].includes(mode)) fail('Use: story-mode claude | story-mode user');
    // The three choices are the user's: they must have answered after the question could be asked.
    // A long approving message may already hold the answers ("approved, you write it, with a voice, two minutes").
    let replies = turnsSince(projectDir(job.dir), job.stageAt);
    const said = String(job.approvals?.cleanup?.note ?? '');
    if (replies && !replies.length && said.length > 40) replies = [{text: said}];
    if (job.stage === 'story-choice' && replies && !replies.length)
      fail('The user has not answered yet. Ask who writes the storytelling, how the narration should come across and how long the film should be, then wait.');
    if (replies?.length) job.storyChoiceReply = replies.map((t) => t.text).join(' / ').slice(0, 300);
    job.storyMode = mode;
    setNarration(job, flag('narration'));
    setDuration(job, flag('duration'));
    const dir = storytellingDir(job.dir);
    mkdirSync(dir, {recursive: true});
    if (mode === 'user' && !existsSync(join(dir, 'my-story.md'))) writeFileSync(join(dir, 'my-story.md'), USER_TEMPLATE);
    console.log(mode === 'user' ? 'Template for the user: ' + join(dir, 'my-story.md') : 'Claude writes the storytelling plan.');
    save(job, 'plan-draft');
    break;
  }
  case 'plan': case 'overview': {
    // The complete production plan in <project>/storytelling/production-plan.md (a new version on every change).
    const job = load();
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    if (!['plan-draft', 'plan-review', 'plan-approved', 'done'].includes(job.stage)) fail('Ask the user first how the storytelling should be made: story-mode claude | story-mode user.');
    const {draft} = story(job);
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const fitted = fitFor(job, draft, cleanup);
    const q = quality(job, draft, fitted.timeline, {budget: fitted.fit?.budget});
    if (q.issues.length) fail('Fix these before showing the plan to the user:\n- ' + q.issues.join('\n- ') + '\n' + q.notes.join('\n'));
    if (!job.narration) fail('Ask the user first whether they want a spoken voice in addition to the animated text. Then: narration elevenlabs | narration text.');
    if (!draft.concept) fail('story.json needs a "concept": two or three sentences describing the storytelling idea for the user.');
    // The user's own edits to the document come first: never overwrite them before they are in story.json.
    const edits = planEdits(job.dir);
    if (edits.edited && !has('edits-applied'))
      fail(`The user edited production-plan.md by hand (${edits.changes.length} changed line(s), listed in ${writePlanEdits(job.dir, edits)}). ` +
        'Carry each change into story.json, then run "plan --edits-applied" (their edited document is kept in storytelling/versions/).');
    job.planStartedAt ??= new Date().toISOString();
    // The plan shows the demo as it will be: the fitted timeline (with its fit report), step times on that timeline.
    const shown = fitted.fit ? {...fitted.timeline, fit: fitted.fit} : null;
    const r = writePlan(job, normalize(draft, fitted.timeline), cleanup, shown);
    console.log(`Production plan (version ${r.version}, about ${clock(r.total)}): ${r.file}\n` + q.notes.join('\n'));
    if (fitted.fit) {
      const f = fitted.fit;
      console.log(`Duration: target ${clock(f.target)} = opening ${clock(f.opening)} + demo ${clock(f.budget)} + ending ${clock(f.ending)}. ` +
        `Demo ${clock(f.natural)} → ${clock(f.fitted)}${f.fits ? '' : ` — the target cannot be reached without losing steps (shortest demo ${clock(f.minimum)}): the plan lists the options for the user`}.`);
    }
    // What this document was generated from: only an approval of exactly this version can be recorded.
    job.planOf = planFingerprint(job);
    job.planVersion = r.version;
    delete job.approvals.story;
    job.stage = 'plan-draft';
    save(job, 'plan-review');
    break;
  }
  case 'actions': {
    const job = load();
    if (!existsSync(join(job.dir, 'cleanup.json'))) fail('Run clean first.');
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const r = actionList(job, cleanup);
    console.log(`${r.count} important actions listed in actions.md (pictures: actions-sheet.png).`);
    break;
  }
  case 'focus': {
    // Which element each step shows: propose → proof sheets → Claude corrects points → verify.
    const job = load();
    if (!existsSync(join(job.dir, 'cleanup.json'))) fail('Run clean first.');
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const steps = normalize(story(job).draft, cleanup).steps ?? [];
    let focus = has('redo') || !existsSync(join(job.dir, 'focus.json')) || flags('set').length === 0 && !flag('verify')
      ? proposeFocus(job, steps, cleanup, {force: has('redo')}) : loadFocus(job.dir);
    const changed = [];
    for (const item of flags('set')) {
      // --set 5=0.42,0.31  or  --set 5=ring  or  --set 5=0.42,0.31,zoom
      const [n, value] = item.split('=');
      const parts = value.split(',');
      const emphasis = parts.find((p) => ['zoom', 'ring', 'none'].includes(p));
      const nums = parts.filter((p) => !isNaN(Number(p))).map(Number);
      focus = setPoint(job, Number(n), nums.length === 2 ? {x: nums[0], y: nums[1]} : null, emphasis);
      changed.push(Number(n));
    }
    if (flag('verify')) focus = verify(job, flag('verify') === 'all' ? 'all' : flag('verify').split(',').map(Number));
    const sheets = proofSheets(job, focus, {only: changed.length ? changed : undefined});
    console.log(focus.steps.map((f) => `${f.n}. ${f.label} — ${f.emphasis}${f.box ? '' : ' (no element)'}${f.verified ? ' ✓' : ''}`).join('\n'));
    console.log('\nProof sheets: ' + sheets.join(', ') + ' (lime = element, red = point, grid every 10 %).');
    break;
  }
  case 'qa': {
    const job = load();
    if (!existsSync(join(job.dir, 'cleanup.json'))) fail('Run clean first.');
    const {draft} = story(job);
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const fitted = fitFor(job, draft, cleanup); // the same judgement as "plan": the demo as it will be, against its target
    const q = quality(job, draft, fitted.timeline, {budget: fitted.fit?.budget});
    console.log(q.notes.join('\n') + (q.issues.length ? '\n\nTo fix:\n- ' + q.issues.join('\n- ') : '\n\nAll checks passed.'));
    if (q.issues.length) process.exitCode = 2;
    break;
  }
  case 'produce': {
    const job = load();
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    gate(job, 'story', join(job.dir, 'story.json'));
    const {draft} = story(job);
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const result = await produce(job, draft, cleanup, {draftQuality: has('draft')});
    console.log(`\nVideo ready: ${result.out} (${clock(result.duration)})`);
    shown(showInPreview(job.dir, 'final'), has('draft') ? 'draft film' : 'finished film');
    if (!has('draft')) {
      if (flag('copy-to')) copyFileSync(result.out, resolve(flag('copy-to')));
      save(job, 'done');
    } else save(job);
    break;
  }
  case 'duration': {
    // The film's target duration (phase 2): asked at the story stop; it changes the plan, so it cancels the plan approval.
    const job = load();
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    const value = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!value) fail('Use: duration 2:30 | duration 150 | duration "3 min" | duration natural');
    setDuration(job, value);
    if (job.approvals.story) { delete job.approvals.story; console.log('The production plan must be shown again with the new duration (run plan).'); }
    save(job, ['plan-review', 'plan-approved', 'done'].includes(job.stage) ? 'plan-draft' : undefined);
    break;
  }
  case 'show': {
    // Puts a video in HyperFrames Preview by hand: cleaned | final | original (the user's own main file back).
    const job = load();
    const what = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['cleaned', 'final', 'original'].includes(what)) fail('Use: show cleaned | show final | show original');
    const file = showInPreview(job.dir, what);
    if (!file) fail(what === 'original' ? 'There is no earlier main file to put back.' : 'Nothing to show yet, or this is not a HyperFrames project.');
    console.log(what === 'original' ? 'The project\'s own main file is back in Preview.' : '');
    shown(what === 'original' ? null : file, what === 'cleaned' ? 'cleaned demo' : 'finished film');
    break;
  }
  case 'release': {
    // The user wants a different kind of video in this project (asked and confirmed): HyperFrames' own video skills
    // are no longer refused because of an earlier ULiT request. A job in progress still keeps them out.
    releaseIntent();
    console.log('The ULiT request is released for this project; HyperFrames\' own video skills may be used' +
      (existsSync(jobFile) && !['done'].includes(load().stage) ? ' once no ULiT job is in progress (one is).' : '.'));
    break;
  }
  case 'narration': {
    // Voice or captions only; a production setting, so it does not change the approved story.
    const job = load();
    const mode = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['none', 'elevenlabs', 'text'].includes(mode)) fail('Use: narration elevenlabs | narration text | narration none');
    setNarration(job, mode);
    save(job);
    break;
  }
  case 'voice-status': {
    // Is Claude Code connected to ElevenLabs (hosted MCP), or is an API key set? Never blocks the captions-only path.
    let mcp = 'not found';
    const r = spawnSync('claude mcp list', {encoding: 'utf8', timeout: 60000, shell: true});
    const {apiKey, connectorState, CONNECT_STEPS} = await import('./lib/voice.mjs');
    const state = connectorState(r.stdout);
    if (state !== 'missing') mcp = state === 'connected' ? 'connected' : 'added, not signed in';
    else if (r.status !== 0) mcp = 'unknown (could not run "claude mcp list")';
    const key = apiKey() ? 'set' : 'not set';
    console.log(`ElevenLabs in Claude Code (MCP): ${mcp}\nElevenLabs API key: ${key}`);
    if (mcp === 'connected') console.log('\nReady: narrate with the ElevenLabs tools (after story approval: voice-lines).');
    else if (key === 'set') console.log('\nReady: the plugin will generate the narration with the API key at produce.');
    else console.log(`\nNot connected. A voice needs an ElevenLabs account. Tell the user these steps:\n${CONNECT_STEPS}
(No ElevenLabs entry at all after step 1: claude mcp add --scope user --transport http elevenlabs https://api.elevenlabs.io/v1/mcp)
No voice needed meanwhile: "narration text" (animated text) or "narration none" (captions).`);
    break;
  }
  case 'voice-lines': {
    const job = load();
    if (job.narration !== 'elevenlabs') fail('Narration has no voice (animated text only). Use "narration elevenlabs" first if the user wants a voice.');
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    gate(job, 'story', join(job.dir, 'story.json'));
    const {draft} = story(job);
    const cleanup = JSON.parse(readFileSync(join(job.dir, 'cleanup.json'), 'utf8'));
    const list = voiceLines(job, draft, cleanup);
    const todo = list.lines.filter((l) => !l.done);
    console.log(`${list.lines.length} lines, ${list.characters} characters, voice "${list.voice}", model ${list.model}. ${todo.length} still to generate.`);
    for (const l of todo) console.log(`${l.n}\t${l.file}\t${l.text}`);
    console.log('\nSave each line as MP3 at the file shown (relative to ' + job.dir + '). Details and neighbouring lines: voice/lines.json');
    break;
  }
  case 'status': {
    const job = load();
    console.log(`Video: ${job.source}\nNarration: ${job.narration === 'elevenlabs' ? 'animated text and a voice (ElevenLabs)' : job.narration ? 'animated text' : 'not asked yet'}\nStoryteller: ${job.storyMode ?? 'not chosen'}\nFilm duration: ${job.targetDuration ? clock(job.targetDuration) : job.targetDuration === null ? 'natural' : 'not asked yet'}${recommendedDuration(demoLength(job.dir)) ? ' (recommended: ' + clock(recommendedDuration(demoLength(job.dir))) + ' for the ' + clock(demoLength(job.dir)) + ' cleaned demo)' : ''}\nStage: ${job.stage}${STAGES[job.stage]?.waiting ? ' (waiting for ' + STAGES[job.stage].waiting + ')' : ''}\nPlan: ${join(storytellingDir(job.dir), 'production-plan.md')}\nApprovals: ${Object.entries(job.approvals).map(([k, v]) => k + ' (' + v.at.slice(0, 16) + ', ' + v.by + ')').join(', ') || 'none'}\nNext: ${NEXT[job.stage] ?? 'analyze'}`);
    break;
  }
  default:
    console.log(`Commands (all accept --job <folder>, default ./ulit-job):
  start "<video.mp4>" [--part 12:30-20:00]   create a job (recordings over ${clock(MAX_SECONDS)}: choose a part)
  preview "<video.mp4>"          one overview picture with times, to choose the part of a long recording
  narration text|elevenlabs      animated text always; elevenlabs adds a spoken voice (asked at stop 2)
  voice-status                   is Claude Code connected to ElevenLabs (MCP) or is an API key set?
  voice-lines                    the narration lines to generate with ElevenLabs (after story approval)
  analyze [--no-transcript]      find the product area, actions and topics (any length)
  clean [--focus 30:10-43:40]    phase 1: cleaned.mp4 at real speed; only pauses, blank screens and off-workflow parts go
        [--hide-bars|--show-bars]  crop browser tabs, address bar and taskbar (only if the user asks)
  adjust --restore a-b --remove a-b             apply the user's cleanup feedback
  approve cleanup|story          record the user's approval, when their reply means yes (refused if they have not replied since it was presented)
  actions                        list the important actions of the cleaned demo (for step labels)
  focus [--set n=x,y[,zoom|ring|none]] [--verify all|1,2] [--redo]   the exact element of each step + proof sheets
  qa                             automatic checks of camera, explanations, narration and story order
  story-mode claude|user [--narration text|elevenlabs] [--duration 2:30|recommended|natural]   stop 2: who writes the story, voice or not, film duration
  duration 2:30|150|"3 min"|recommended|natural   phase 2: the film's target duration (the demo is fitted to it in the plan)
  plan [--edits-applied]         write storytelling/production-plan.md (needs passing qa; keeps earlier versions; stops if
                                 the user edited the document by hand until their edits are in story.json)
  produce [--draft]              narration, build and render (needs both approvals)
  status                         where the job is and what comes next
  show cleaned|final|original    put a video in HyperFrames Preview (done automatically after clean and produce)
  release                        the user wants another kind of video here: stop refusing HyperFrames' own video skills`);
}
