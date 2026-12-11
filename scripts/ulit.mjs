#!/usr/bin/env node
// One entry point for the business workflow, with approval gates that cannot be skipped:
//   start → analyze → clean → [user approves cleaned demo] → story choice → plan → [user approves plan] → produce
// Approvals need the user's own words (recorded by the plugin's hooks) after the deliverable was presented.
// Usage: node ulit.mjs <command> [options]   (run `node ulit.mjs help`)
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { analyze } from './lib/analyze.mjs';
import { planCleanup, renderCleanup } from './lib/clean.mjs';
import { overview, produce, hashFile, actionList, quality, normalize, voiceLines } from './lib/produce.mjs';
import { spawnSync } from 'node:child_process';
import { proposeFocus, proofSheets, setPoint, verify, loadFocus } from './lib/focus.mjs';
import { clock, parseRange } from './lib/vision.mjs';
import { tools } from './lib/tools.mjs';
import { actionTimeline } from './lib/actions.mjs';
import { STAGES, approvalEvidence, storytellingDir } from './lib/workflow.mjs';
import { writePlan, USER_TEMPLATE } from './lib/plan.mjs';

// The command is the first word that is not an option or an option's value (options may come first).
const argv = process.argv.slice(2);
const VALUED = new Set(['--narration', '--set', '--verify', '--emphasis', '--job', '--focus', '--target', '--restore', '--remove', '--by', '--note', '--copy-to']);
const commandIndex = argv.findIndex((v, i) => !v.startsWith('--') && !VALUED.has(argv[i - 1]));
const command = commandIndex >= 0 ? argv[commandIndex] : undefined;
const rest = argv.filter((_, i) => i !== commandIndex);
const flag = (name) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : undefined; };
const flags = (name) => rest.flatMap((v, i) => rest[i - 1] === '--' + name ? [v] : []);
const has = (name) => rest.includes('--' + name);
const jobDir = resolve(flag('job') ?? 'ulit-job');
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
function fail(message) { console.error('\n✗ ' + message); process.exit(1); }
function gate(job, name, file) {
  const approval = job.approvals?.[name];
  if (!approval) fail(`The ${name === 'cleanup' ? 'cleaned demo' : 'story'} has not been approved by the user yet. Show it to them and run "approve ${name}" only after they agree.`);
  if (!existsSync(file) || approval.hash !== hashFile(file)) fail(`${basename(file)} changed after the user approved it. Show the new version and get approval again.`);
  const planFile = join(storytellingDir(job.dir), 'production-plan.md');
  if (name === 'story' && approval.planHash && (!existsSync(planFile) || approval.planHash !== hashFile(planFile)))
    fail('The production plan changed after the user approved it. Present the new version and get approval again.');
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
    mkdirSync(jobDir, {recursive: true});
    tools();
    const narration = flag('narration') ?? 'none';
    if (!['none', 'elevenlabs'].includes(narration)) fail('--narration must be none or elevenlabs');
    save({source: resolve(video), created: new Date().toISOString(), approvals: {}, narration, dir: jobDir}, 'started');
    console.log('Narration: ' + (narration === 'none' ? 'captions only (no voice)' : 'ElevenLabs voice'));
    console.log('Job folder: ' + jobDir);
    break;
  }
  case 'analyze': {
    const job = load();
    await analyze(job, {transcript: !has('no-transcript')});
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
    if (flag('target')) options.target = Number(flag('target'));
    options.restore = [...(options.restore ?? []), ...flags('restore').map(parseRange)];
    options.remove = [...(options.remove ?? []), ...flags('remove').map(parseRange)];
    const focus = options.focus?.length ? options.focus : analysis.productSpans;
    const fineFile = join(job.dir, 'fine-actions.json');
    const key = JSON.stringify(focus);
    let fine = existsSync(fineFile) ? JSON.parse(readFileSync(fineFile, 'utf8')) : null;
    if (!fine || fine.key !== key) {
      console.log('Reading the actions in detail (typing, clicks, dialogs)...');
      fine = {key, events: await actionTimeline(job.source, {ranges: focus, crop: analysis.region})};
      writeFileSync(fineFile, JSON.stringify(fine));
    }
    const cleanup = renderCleanup(job, planCleanup(analysis, options, fine.events));
    delete job.approvals.cleanup; delete job.approvals.story;
    console.log(`Cleaned demo: ${clock(cleanup.sourceDuration)} → ${clock(cleanup.duration)} (${cleanup.spans.length} moments). Files: cleaned.mp4, cleaned-sheet.png, cleanup.md`);
    save(job, 'cleanup-review');
    break;
  }
  case 'approve': {
    const job = load();
    const what = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    const file = what === 'cleanup' ? join(job.dir, 'cleanup.json') : what === 'story' ? join(job.dir, 'story.json') : fail('approve cleanup | approve story');
    const expected = what === 'cleanup' ? 'cleanup-review' : 'plan-review';
    if (job.stage !== expected) fail(`Nothing is waiting for that approval (stage: ${job.stage}). ${NEXT[job.stage] ?? ''}`);
    if (what === 'story') gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    const planFile = join(storytellingDir(job.dir), 'production-plan.md');
    if (what === 'story' && !existsSync(planFile)) fail('Run plan and present the production plan before approving it.');
    if (!existsSync(file)) fail('Nothing to approve yet: ' + basename(file) + ' is missing.');
    // The user's own words, recorded by the plugin's hooks after the deliverable was presented.
    const ev = approvalEvidence(job);
    if (ev.hooks && !ev.turn) fail('The user has not approved it in their own words since it was presented' +
      (ev.latest ? ` (their last message: "${ev.latest.text.slice(0, 120)}")` : '') + '. Present it, ask, and wait for their answer.');
    job.approvals[what] = {at: new Date().toISOString(), by: flag('by') ?? 'user', note: ev.turn?.text ?? flag('note') ?? '',
      evidence: ev.hooks ? 'user message ' + ev.turn.at : 'no hooks (agent-reported)', hash: hashFile(file), ...(what === 'story' ? {planHash: hashFile(planFile)} : {})};
    if (ev.turn) job.lastApprovalTurnAt = ev.turn.at;
    if (what === 'cleanup') delete job.approvals.story;
    save(job, what === 'cleanup' ? 'story-choice' : 'plan-approved');
    break;
  }
  case 'story-mode': {
    // After the cleaned demo is approved: does the user write the storytelling, or does Claude?
    const job = load();
    gate(job, 'cleanup', join(job.dir, 'cleanup.json'));
    const mode = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['claude', 'user'].includes(mode)) fail('Use: story-mode claude | story-mode user');
    job.storyMode = mode;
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
    const q = quality(job, draft, cleanup);
    if (q.issues.length) fail('Fix these before showing the plan to the user:\n- ' + q.issues.join('\n- ') + '\n' + q.notes.join('\n'));
    if (!draft.concept) fail('story.json needs a "concept": two or three sentences describing the storytelling idea for the user.');
    job.planStartedAt ??= new Date().toISOString();
    const r = writePlan(job, draft, cleanup);
    console.log(`Production plan (version ${r.version}, about ${clock(r.total)}): ${r.file}\n` + q.notes.join('\n'));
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
    const q = quality(job, draft, cleanup);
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
    if (!has('draft')) {
      if (flag('copy-to')) copyFileSync(result.out, resolve(flag('copy-to')));
      save(job, 'done');
    } else save(job);
    break;
  }
  case 'narration': {
    // Voice or captions only; a production setting, so it does not change the approved story.
    const job = load();
    const mode = rest.find((v, i) => !v.startsWith('--') && !VALUED.has(rest[i - 1]));
    if (!['none', 'elevenlabs'].includes(mode)) fail('Use: narration none | narration elevenlabs');
    job.narration = mode;
    console.log('Narration: ' + (mode === 'none' ? 'captions only (no voice)' : 'ElevenLabs voice. Check the connection with: voice-status'));
    save(job);
    break;
  }
  case 'voice-status': {
    // Is Claude Code connected to ElevenLabs (hosted MCP), or is an API key set? Never blocks the captions-only path.
    let mcp = 'not found';
    const r = spawnSync('claude mcp list', {encoding: 'utf8', timeout: 60000, shell: true});
    const line = (r.stdout ?? '').split('\n').find((l) => /elevenlabs/i.test(l));
    if (line) mcp = /✓|connected/i.test(line) && !/needs auth|failed|✗/i.test(line) ? 'connected' : 'added, not signed in';
    else if (r.status !== 0) mcp = 'unknown (could not run "claude mcp list")';
    const {apiKey} = await import('./lib/voice.mjs');
    const key = apiKey() ? 'set' : 'not set';
    console.log(`ElevenLabs in Claude Code (MCP): ${mcp}\nElevenLabs API key: ${key}`);
    if (mcp === 'connected') console.log('\nReady: narrate with the ElevenLabs tools (after story approval: voice-lines).');
    else if (key === 'set') console.log('\nReady: the plugin will generate the narration with the API key at produce.');
    else console.log(`\nNot connected. A voice needs an ElevenLabs account. To connect Claude Code (no API key):
  1. claude mcp add --scope user --transport http elevenlabs https://api.elevenlabs.io/v1/mcp
  2. In Claude Code, type /mcp, choose elevenlabs and sign in with the ElevenLabs account.
Until then the video can be made with captions only: ulit.mjs narration none`);
    break;
  }
  case 'voice-lines': {
    const job = load();
    if (job.narration !== 'elevenlabs') fail('Narration is set to captions only. Use "narration elevenlabs" first if the user wants a voice.');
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
    console.log(`Video: ${job.source}\nNarration: ${job.narration ?? 'none'}\nStoryteller: ${job.storyMode ?? 'not chosen'}\nStage: ${job.stage}${STAGES[job.stage]?.waiting ? ' (waiting for ' + STAGES[job.stage].waiting + ')' : ''}\nPlan: ${join(storytellingDir(job.dir), 'production-plan.md')}\nApprovals: ${Object.entries(job.approvals).map(([k, v]) => k + ' (' + v.at.slice(0, 16) + ', ' + v.by + ')').join(', ') || 'none'}\nNext: ${NEXT[job.stage] ?? 'analyze'}`);
    break;
  }
  default:
    console.log(`Commands (all accept --job <folder>, default ./ulit-job):
  start "<video.mp4>" [--narration none|elevenlabs]   create a job (ask the user: voice or captions only?)
  narration none|elevenlabs      change the choice later
  voice-status                   is Claude Code connected to ElevenLabs (MCP) or is an API key set?
  voice-lines                    the narration lines to generate with ElevenLabs (after story approval)
  analyze [--no-transcript]      find the product area, actions and topics (any length)
  clean [--focus 30:10-43:40] [--target 210]   build cleaned.mp4 for the user to review
  adjust --restore a-b --remove a-b             apply the user's cleanup feedback
  approve cleanup|story          record the user's approval (refused unless the user approved in their own words after it was presented)
  actions                        list the important actions of the cleaned demo (for step labels)
  focus [--set n=x,y[,zoom|ring|none]] [--verify all|1,2] [--redo]   the exact element of each step + proof sheets
  qa                             automatic checks of camera, explanations, narration and story order
  story-mode claude|user         after cleanup approval: who writes the storytelling (user → storytelling/my-story.md template)
  plan                           write storytelling/production-plan.md (needs passing qa; keeps earlier versions)
  produce [--draft]              narration, build and render (needs both approvals)
  status                         where the job is and what comes next`);
}
