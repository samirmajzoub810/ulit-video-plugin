// Shared workflow rules: stages, where things live in the user's project, and evidence of the user's approval.
// Used by ulit.mjs and by the plugin hooks (scripts/hooks/*), so both apply exactly the same rules.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const STAGES = {
  started: {next: 'Run: analyze'},
  analyzed: {next: 'Choose what the video should show (topics.md, one contact sheet), then run: clean --focus start-end ...'},
  'cleanup-review': {review: 'cleanup', waiting: 'the user\'s review of the cleaned demo (cleaned.mp4, cleanup.md)',
    next: 'Present cleaned.mp4 (length, what it shows, what was left out) and ask for changes or approval. Feedback: adjust --restore/--remove. Approval: a clear yes is recorded by the plugin on its own. If their reply means yes but was not recorded, run "approve cleanup". Never ask them to type a particular word or command.'},
  'story-choice': {ask: true, waiting: 'the user\'s choices: who writes the storytelling, voice or captions, and how long the final film should be',
    next: 'Ask the user three things: "Do you want to write the storytelling and narration yourself, or should I create it from the video?", "How should the narration come across: a voice (ElevenLabs), animated text (no voice), or plain captions?" and "How long should the final video be? (the cleaned demo is <length>; or keep its natural length)". Then: story-mode claude|user --narration elevenlabs|text|none --duration <m:ss|natural>. If voice: voice-status (only then is ElevenLabs checked).'},
  'plan-draft': {next: 'Write the plan (product-context.md, story.json with concept/chapters/steps; ulit-story-concept skill), verify elements with focus, then: plan. If the user writes it: wait for storytelling/my-story.md, then convert it.'},
  'plan-review': {review: 'story', waiting: 'the user\'s review of the production plan (storytelling/production-plan.md)',
    next: 'Present the production plan (scenario, the duration budget and what is sped up or shortened to fit, opening, chapters, narration) and ask for changes or approval. If the target cannot be reached without losing steps, present the options from the plan and let the user choose (duration <m:ss>, shorter opening, or leaving a chapter out). Feedback: edit story.json, run plan again (a new version is kept). Approval: when the user approves the current version in their own words, the plugin records it automatically — no command (approve story is only a fallback without hooks).'},
  'plan-approved': {next: 'Narration (if voice): voice-lines, then produce. Captions only: produce.'},
  done: {next: 'Show the user final.mp4. Changes: edit story.json → plan → approval → produce.'},
};

export const projectDir = (jobDir) => dirname(jobDir);
export const evidenceFile = (project) => join(project, '.ulit', 'turns.jsonl');
export const storytellingDir = (jobDir) => basename(jobDir) === 'ulit-job' ? join(dirname(jobDir), 'storytelling') : join(dirname(jobDir), 'storytelling', basename(jobDir));

// Job folders in a project: ./ulit-job and any ./<name>/job.json one level down.
export function findJobs(project) {
  const out = [];
  try {
    for (const d of readdirSync(project, {withFileTypes: true})) {
      if (d.isDirectory() && existsSync(join(project, d.name, 'job.json'))) out.push(join(project, d.name));
    }
  } catch { /* unreadable */ }
  return out;
}

export function loadJob(jobDir) {
  try { return {...JSON.parse(readFileSync(join(jobDir, 'job.json'), 'utf8')), dir: jobDir}; } catch { return null; }
}

export const activeJobs = (jobs) => jobs.filter((j) => j.stage !== 'done');

// --- Other video skills (HyperFrames Desktop) --------------------------------------------------------------------------
// HyperFrames Desktop always loads its own skills next to ours. These plan or edit a whole video their own way; while a
// ULiT job is in progress they would take the recording away from the guided workflow. Reference skills (hyperframes,
// hyperframes-cli, hyperframes-registry, media-use, figma) stay allowed. Matched on the skill name, whatever the plugin.
export const COMPETING_SKILLS = ['moment-film', 'moment-harvest', 'storyboard', 'reverse-any-video', 'style-sampling', 'slideshow',
  'viral-clone', 'vox-explainer', 'visual-planning', 'hyperclipper', 'channel-style', 'talking-head-recut', 'product-launch-video',
  'general-video', 'pr-to-video', 'faceless-explainer', 'workflow-recipes'];
export function competingSkill(skill) {
  const [plugin, name] = String(skill ?? '').includes(':') ? String(skill).split(':') : ['', String(skill ?? '')];
  return plugin !== 'ulit-tutorial' && COMPETING_SKILLS.includes(name) ? name : null;
}

// HyperFrames Desktop plugins whose job duplicates or redirects ours (whole plugins, switched off by "setup
// --hyperframes-overlap off" in the user's Claude Code settings). Desktop loads them with --plugin-dir, so their
// settings key is "<name>@inline". The core hyperframes-desktop plugin is never listed: Desktop needs it.
export const OVERLAP_PLUGINS = [
  {name: 'hyperframes-moments', why: 'moment-film makes product/demo launch videos: the same job as ULiT'},
  {name: 'hyperframes-workflow-language', why: 'redirects requests to HyperFrames workflows'},
  {name: 'hyperframes-workflow-recipes', why: 'opens HyperFrames recipe cards for whole jobs'},
  {name: 'hyperframes-hyperclipper', why: 'picks clips from long videos (our cleanup does this)'},
  {name: 'hyperframes-voiceover', why: 'a second narration path (HeyGen voices) next to ours'},
  {name: 'hyperframes-channel-style', why: 're-edits talking-head clips; not for product demos'},
];
export const overlapKey = (name) => name + '@inline';

// The one-time offer: the first time the plugin runs inside HyperFrames Desktop with those plugins still on, Claude asks
// the user once whether to switch them off. The answer (off / keep / on) is remembered per user in ~/.ulit-video/
// desktop.json; a plugin update that adds names to the list asks again, for the new ones only.
export const claudeSettingsFile = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
const offerFile = () => join(process.env.ULIT_VIDEO_HOME ?? join(homedir(), '.ulit-video'), 'desktop.json');
export function overlapStillOn() {
  let ep = {};
  try { ep = JSON.parse(readFileSync(claudeSettingsFile(), 'utf8')).enabledPlugins ?? {}; } catch { /* no settings */ }
  return OVERLAP_PLUGINS.map((p) => p.name).filter((n) => ep[overlapKey(n)] !== false);
}
export function overlapDecision() { try { return JSON.parse(readFileSync(offerFile(), 'utf8')); } catch { return null; } }
// The file also keeps "previous": what each settings entry was before ULiT switched it off (null = absent), so switching
// back on restores the user's own choices instead of deleting them.
export function saveOverlapDecision(answer, {previous} = {}) {
  const kept = overlapDecision() ?? {};
  const data = {...kept, answer, at: new Date().toISOString(), list: OVERLAP_PLUGINS.map((p) => p.name)};
  if (previous === null) delete data.previous; else if (previous) data.previous = previous;
  mkdirSync(dirname(offerFile()), {recursive: true});
  writeFileSync(offerFile(), JSON.stringify(data, null, 1));
}
export function shouldOfferOverlap() {
  if (!process.env.HYPERFRAMES_DESKTOP_PROJECT) return false; // only inside HyperFrames Desktop
  const on = overlapStillOn();
  if (!on.length) return false;
  const d = overlapDecision();
  return !d || on.some((n) => !(d.list ?? []).includes(n)); // never asked, or names the user was not asked about
}
export const OVERLAP_OFFER = 'Once, at a natural moment in your reply (for example together with your first question), ask the user: ' +
  '"HyperFrames Desktop has some built-in workflows that do the same job as ULiT or pull Claude in another direction ' +
  '(product launch videos, clip picking, its own narration and workflow routing). Should I switch them off? It applies to ' +
  'all your HyperFrames projects, and you can switch them back on any time." Yes → run ' +
  '`bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" setup --hyperframes-overlap off`; no → run the same with `--hyperframes-overlap keep` ' +
  '(remembered, never asked again). Do not ask again in this chat.';

// A competing skill's own files (SKILL.md, references) — reading them is the same as loading the skill.
export function competingSkillFile(path) {
  const m = /[\\/]skills[\\/]([\w-]+)[\\/]/i.exec(String(path ?? ''));
  return m && COMPETING_SKILLS.includes(m[1]) ? m[1] : null;
}

// Desktop "abilities" add their instructions to the user's message ([ability "Storyboard": …]).
// Abilities that replace our workflow are named here; others (remove background…) may serve the user's request.
export const CONFLICTING_ABILITIES = ['Storyboard'];
export const abilitiesIn = (text) => [...String(text ?? '').matchAll(/\[ability "([^"]+)"/g)].map((m) => m[1]);

// A ULiT request recorded before any job exists (from the first message), so competing skills are refused from the
// start. It lapses after 6 hours without a job, when a job starts, or with "release" (the user wants another video).
const INTENT_HOURS = 6;
export const intentFile = (project) => join(project, '.ulit', 'intent.json');
export function markIntent(project, text) {
  mkdirSync(join(project, '.ulit'), {recursive: true});
  writeFileSync(intentFile(project), JSON.stringify({at: new Date().toISOString(), text: String(text).slice(0, 300)}));
}
export function ulitIntent(project) {
  try {
    const i = JSON.parse(readFileSync(intentFile(project), 'utf8'));
    return Date.now() - Date.parse(i.at) < INTENT_HOURS * 3600e3 ? i : null;
  } catch { return null; }
}

// --- A request for a ULiT tutorial before any job exists ----------------------------------------------------------------
const VIDEO_FILE = /\.(mp4|mov|mkv|webm|m4v|avi)$/i;
// Video files in the project folder or one level down (Desktop keeps imported media in a subfolder); not our own outputs.
export function projectVideos(project) {
  const found = [];
  const look = (dir, depth) => {
    let entries = [];
    try { entries = readdirSync(dir, {withFileTypes: true}); } catch { return; }
    for (const e of entries) {
      if (e.isFile() && VIDEO_FILE.test(e.name)) found.push(join(dir, e.name));
      else if (e.isDirectory() && depth > 0 && !/^(\.|node_modules$|ulit-job$|storytelling$|renders?$|out$)/.test(e.name)) look(join(dir, e.name), depth - 1);
    }
  };
  look(project, 1);
  return found;
}
// "Prepare this demo for a tutorial", "nettoie mon enregistrement", "turn my recording into a video" … (English, French).
// Whole words, also with accents (\b only knows ASCII letters).
const words = (alternatives) => new RegExp(`(?<![\\p{L}\\d])(${alternatives})(?![\\p{L}\\d])`, 'iu');
const SUBJECT = words('demos?|démos?|recording|recorded|screen ?casts?|enregistrements?|enregistrée?s?|tuto(rial)?s?|walkthrough|meeting|réunion|teams');
const VIDEO = words('videos?|vidéos?|clips?|mp4');
const ACTION = words('prepare|clean|edit|fix|turn|make|produce|create|cut|trim|polish|tutorial|prépare[rz]?|nettoie[rz]?|monte[rz]?|fais|faire|crée[rz]?|transforme[rz]?|coupe[rz]?|retravaille[rz]?|améliore[rz]?');
export function looksLikeTutorialRequest(text, project) {
  const t = String(text ?? '');
  const names = t.split(/[\s"'`]+/).some((w) => VIDEO_FILE.test(w.replace(/[.,;:!?)]+$/, '')));
  // "clean this video", "prépare ça": after an upload into HyperFrames the message names no file.
  const asks = (SUBJECT.test(t) && (ACTION.test(t) || VIDEO.test(t))) || (VIDEO.test(t) && ACTION.test(t)) ||
    words('(clean|prepare) (it|this|that)|nettoie[- ](ça|le|la)|prépare[- ](ça|le|la)').test(t);
  return asks && (names || projectVideos(project).length > 0);
}

// --- Evidence of the user's own words ------------------------------------------------------------------------------
// HyperFrames Desktop adds its own text to what the user sends: an <app_context> block after their words (playhead,
// project; further notes may follow it), "Use these project files: …" for attachments, "[ability …]" chips and, for a
// message typed during a reply, "The person corrected the request…". Only what the user typed counts as their words.
// Desktop escapes these tags in typed text, so a block in this exact shape is Desktop's.
export const withoutDesktopContext = (text) => String(text ?? '').replace(/\r\n/g, '\n').replace(/(^|\n)<app_context>\n[\s\S]*$/, '').trim();
export const userWords = (text) => withoutDesktopContext(text)
  .replace(/\[ability "[^"]*"(?::[^\]]*)?\]/g, ' ')
  .replace(/(^|\n)Use these project files: [^\n]*$/, '')
  .replace(/^The person corrected the request\. Apply this on top of what you already did: /, '').trim();

// Turns Claude starts itself (task notifications, wake-ups, system reminders) are not user words.
export function isRealUserText(text) {
  const t = String(text ?? '').trim();
  return t.length > 0 && !/^<(task-notification|system-reminder|local-command|command-name|scheduled|bash-)/i.test(t) && !/^\[SYSTEM NOTIFICATION/i.test(t);
}

export function recordTurn(project, text) {
  mkdirSync(join(project, '.ulit'), {recursive: true});
  appendFileSync(evidenceFile(project), JSON.stringify({at: new Date().toISOString(), text: String(text).slice(0, 2000)}) + '\n');
}

export function turnsSince(project, iso) {
  const file = evidenceFile(project);
  if (!existsSync(file)) return null; // hooks not active (e.g. Codex): no evidence available
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((t) => t && (!iso || t.at > iso));
}

// Two levels. A clear approval is recorded by the message hook on its own. A reply that only reads as a yes ("ok",
// "that works, thanks a lot, nice job") is Claude's to judge, knowing what it asked: it may then run "approve", which is
// refused for refusals, change requests and questions. The user never has to type a particular word.
const YES = /(^|\b)(approved?|approve it|i approve|agreed?|yes|yeah|yep|sure|ok(ay)?|fine|good|great|nice|perfect|excellent|awesome|love|like|happy|works|validated?|confirm(ed)?|continue|proceed|go|ship it|oui|d'accord|je valide|valid[ée]e?|parfait|c'est bon|ça me va|ça marche|nickel|génial|vas-y)\b/i;
// "No changes needed" agrees: taken out before looking for change requests and negations.
const AGREED = /(?<![\p{L}])(no (more )?(changes?|edits?|modifications?)( (are )?(needed|required))?|nothing (else )?to (change|add|fix)|nothing else|no problems?|no need to change (it|anything)|don['’]?t change (a thing|anything)|rien [àa] (changer|modifier|ajouter|redire)|pas de (changements?|problèmes?|soucis?))(?![\p{L}])/giu;
// Change requests and any negation ("not approved", "I haven't", "never", "je ne valide pas") cancel an approval word.
const NOT = /(?<![\p{L}\p{N}])(but|however|except|change|modify|remove|replace|instead|not|never|nope|wait|no\b|\w+n['’]t|shorter|longer|add|fix|redo|reject|refuse|disapprove|trim|cut|shorten|delete|drop|speed|slow|move(?! on(?![\p{L}]))|put|restore|include|hide|zoom|rewrite|update|maybe|unsure|later|hmm+|mais|sauf|change[rz]?|modifie[rz]?|retire[rz]?|ajoute[rz]?|pas|ne|n['’]\w+|jamais|non\b|refuse[rz]?|coupe[rz]?|supprime[rz]?|enl[eè]ve[rz]?|raccourci[rstz]*|accélère[rz]?|déplace[rz]?|cache[rz]?|peut-être)(?![\p{L}\p{N}])/iu; // whole words only ("ne" is not "next")

// For automatic recording, the words must name the approval explicitly: a bare "ok" or "yes" may answer something else.
const EXPLICIT = /(^|\b)(approved?|i approve|approve it|agreed|go ahead|(looks?|sounds) (good|great|perfect|fine)|(it's |it is |all )good|good to go|works for me|that works|love it|i (like|love) it|ship it|validated?|je valide|valid[ée]e?|c'est bon|ça me va|ça marche|parfait|perfect|let'?s go|on y va)\b/i;
export const isExplicitApproval = (text) => looksLikeApproval(text) && EXPLICIT.test(userWords(text));
// The words to judge, or null when they cannot be a yes: nothing, too long, a question, a refusal or a change request.
function yesWords(text) {
  const plain = plainWords(text).replace(AGREED, ' ').replace(/\s+/g, ' ').trim();
  if (!plain || plain.length > 300 || !YES.test(plain) || NOT.test(plain)) return null;
  if (/\?/.test(plain) || /^(is|are|was|did|does|do|can|could|should|shall|will|would|have|has|what|why|how|where|when|which|est-ce|c'est-tu)\b/i.test(plain)) return null;
  return plain;
}
export const mayBeApproval = (text) => /^\/ulit[-\w]*:approve\b/i.test(userWords(text)) || yesWords(text) !== null;

// The words of a message without code, paths and commands (and without what Desktop added).
function plainWords(text) {
  return userWords(text).replace(/```[\s\S]*?```|`[^`]*`/g, ' ')
    .replace(/\S*[\\/]\S*/g, ' ').replace(/\b\S+\.(mjs|js|json|md|mp4)\b/gi, ' ').replace(/\bapprove\s+(cleanup|story)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}
// What an approval may consist of: approval words, polite fillers and the name of a deliverable — nothing else. A message
// with anything more ("approved, please trim the intro") is not a plain approval: Claude asks the user to confirm.
const APPROVAL_VOCAB = new Set((
  'yes yeah yep yup ok okay sure fine good great perfect nice cool super top excellent awesome brilliant ' +
  'thanks thank thx cheers please much a lot so very really now all set done ready and ' +
  'sounds sound works work love like liked happy agreed amazing wonderful job well it as of in be am are was just ' +
  'ça marche ' +
  'looks look approved approve approval confirm confirmed validate validated go ahead lets let\'s ship it to me for us i we ' +
  'this that the is it\'s everything version v ' +
  'cleaned demo cleanup clean video recording production plan story storytelling script ' +
  'oui d\'accord daccord je j\'ai valide validé validée valider approuve approuvé approuvée merci beaucoup c\'est bon ça va ' +
  'parfait très tres bien nickel génial le la les du de ce cette mon ma vidéo démo nettoyée nettoyage scénario ' +
  // carrying on: "approved, let's move on to the story", "c'est bon, on peut continuer"
  'continue proceed move on next step start with you can onward forward ' +
  'continuer continue continuons suite étape suivante passer passe passons on peut tu vous allons-y allons allez y à au aux et').split(' '));
export function looksLikeApproval(text) {
  const t = userWords(text);
  if (/^\/ulit[-\w]*:approve\b/i.test(t)) return true;
  const plain = yesWords(t);
  if (!plain) return false;
  const words = plain.toLowerCase().replace(/[’]/g, "'").split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
  return words.every((w) => APPROVAL_VOCAB.has(w) || /^v?\d+$/.test(w));
}

// Which deliverable a message names, if any: the cleaned demo, the production plan, both, or none (null).
export function approvalTarget(text) {
  const p = plainWords(text).toLowerCase();
  const cleanup = /\b(clean(ed|up)?|demo|démo|recording|nettoy\w*|enregistrement)\b/.test(p);
  const story = /\b(plan|production|story|storytelling|script|scénario)\b/.test(p);
  return cleanup && story ? 'both' : cleanup ? 'cleanup' : story ? 'story' : null;
}

// The user's approval for the current review: a real user message after the deliverable was presented (stage entered),
// that reads as approval, not already used for an earlier approval.
// hooksActive: called from a hook (the hooks are certainly running), so a missing evidence file means "no answer yet".
export const hashText = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
export const hashFile = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
// Identity of a recording without reading gigabytes: its size, first megabyte and last megabyte.
export function fingerprint(file) {
  const size = statSync(file).size, chunk = Math.min(size, 1 << 20), buf = Buffer.alloc(chunk), h = createHash('sha256').update(String(size));
  const fd = openSync(file, 'r');
  try { for (const at of [0, size - chunk]) { readSync(fd, buf, 0, chunk, at); h.update(buf); } } finally { closeSync(fd); }
  return h.digest('hex').slice(0, 16);
}

// --- Approvals: one rule set for the message hook (automatic) and the approve command (fallback) ----------------------
// What a production plan was generated from: the plan data and the production settings that change the film.
export const settingsOf = (job) => hashText(JSON.stringify({narration: job.narration ?? null, duration: job.targetDuration ?? null}));
export function planFingerprint(job) {
  const story = join(job.dir, 'story.json');
  return {story: existsSync(story) ? hashFile(story) : null, settings: settingsOf(job)};
}
export function saveJob(job, stage) {
  if (stage && stage !== job.stage) job.stageAt = new Date().toISOString();
  if (stage) job.stage = stage;
  job.updated = new Date().toISOString();
  const {dir, ...data} = job;
  writeFileSync(join(dir, 'job.json'), JSON.stringify(data, null, 1));
}
const REVIEW = {cleanup: {stage: 'cleanup-review', file: 'cleanup.json', next: 'story-choice', label: 'cleaned demo'},
  story: {stage: 'plan-review', file: 'story.json', next: 'plan-approved', label: 'production plan'}};
export const reviewOf = (stage) => Object.keys(REVIEW).find((k) => REVIEW[k].stage === stage) ?? null;

// --- The user's own edits to the plan document -----------------------------------------------------------------------
// production-plan.md is generated from story.json. The plugin keeps an exact copy of what it wrote (ulit-job/
// plan-generated.md); if the document differs, the user edited it by hand. Those edits must reach story.json before the
// plan is regenerated (or they would be overwritten) and before it is approved (or the video would not match it).
export const generatedPlanCopy = (jobDir) => join(jobDir, 'plan-generated.md');
export const planDocument = (jobDir) => join(storytellingDir(jobDir), 'production-plan.md');
function lineDiff(a, b) {
  // Longest common subsequence on lines; plans are a few hundred lines.
  const n = a.length, m = b.length, L = Array.from({length: n + 1}, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) out.push({kind: 'added', line: b[j], at: j + 1}), j++;
    else out.push({kind: 'removed', line: a[i], at: i + 1}), i++;
  }
  return out;
}
export function planEdits(jobDir) {
  const doc = planDocument(jobDir), copy = generatedPlanCopy(jobDir);
  if (!existsSync(doc) || !existsSync(copy) || hashFile(doc) === hashFile(copy)) return {edited: false, changes: []};
  const changes = lineDiff(readFileSync(copy, 'utf8').split(/\r?\n/), readFileSync(doc, 'utf8').split(/\r?\n/))
    .filter((c) => c.line.trim());
  return {edited: changes.length > 0, changes}; // line endings or blank lines alone are not edits
}
// Writes ulit-job/plan-user-edits.md (what the user changed, for Claude to carry into story.json) and returns its path.
export function writePlanEdits(jobDir, edits) {
  const file = join(jobDir, 'plan-user-edits.md');
  writeFileSync(file, '# Edits the user made by hand in production-plan.md\n\nCarry each change into story.json (the plan data), ' +
    'then run "plan --edits-applied". Lines prefixed + were added or rewritten by the user, - were removed or replaced.\n\n' +
    edits.changes.map((c) => (c.kind === 'added' ? '+ ' : '- ') + 'line ' + c.at + ': ' + c.line).join('\n') + '\n');
  return file;
}

// Why an approval of the current version cannot be recorded now (null = it can).
export function approvalBlock(job, what) {
  const r = REVIEW[what];
  if (!r) return 'unknown approval "' + what + '"';
  if (job.stage !== r.stage) return `nothing is waiting for that approval (stage: ${job.stage})`;
  const file = join(job.dir, r.file);
  if (!existsSync(file)) return r.file + ' is missing';
  if (what === 'story') {
    const c = job.approvals?.cleanup;
    if (!c || !existsSync(join(job.dir, 'cleanup.json')) || c.hash !== hashFile(join(job.dir, 'cleanup.json'))) return 'the cleaned demo is not approved in its current version';
    if (!existsSync(join(storytellingDir(job.dir), 'production-plan.md'))) return 'the production plan has not been written yet';
    if (planEdits(job.dir).edited) return 'the user edited production-plan.md by hand: carry those edits into story.json, regenerate the plan (plan --edits-applied) and present it again';
    const now = planFingerprint(job), was = job.planOf ?? {};
    if (was.story !== now.story) return 'the plan data changed after the production plan was written: regenerate the plan (plan) and present it again';
    if (was.settings !== now.settings) return 'voice/captions or the film duration changed after the production plan was written: regenerate the plan (plan) and present it again';
  }
  return null;
}

// A message that names a version ("v2", "version 3") approves that version: only the current one can be recorded.
export function versionMentioned(text) {
  const m = /\b(?:v|version|versión)\s*(\d+)\b/i.exec(userWords(text));
  return m ? Number(m[1]) : null;
}

// Records the approval of the current version in job.json and advances the stage. turn: the user's message (evidence).
export function recordApproval(job, what, {turn = null, by = 'user', note = '', evidence} = {}) {
  const block = approvalBlock(job, what);
  if (block) return {ok: false, reason: block};
  const r = REVIEW[what];
  const planFile = join(storytellingDir(job.dir), 'production-plan.md');
  job.approvals ??= {};
  job.approvals[what] = {at: new Date().toISOString(), by, note: turn?.text ?? note, evidence: evidence ?? (turn ? 'user message ' + turn.at : 'no hooks (agent-reported)'),
    hash: hashFile(join(job.dir, r.file)), ...(what === 'story' ? {planHash: hashFile(planFile), settings: settingsOf(job), planVersion: job.planVersion ?? null} : {})};
  if (turn) job.lastApprovalTurnAt = turn.at;
  if (what === 'cleanup') delete job.approvals.story;
  saveJob(job, r.next);
  return {ok: true, label: r.label, stage: r.next};
}

export function approvalEvidence(job, {hooksActive = false} = {}) {
  const project = projectDir(job.dir);
  const since = [job.stageAt, job.lastApprovalTurnAt].filter(Boolean).sort().at(-1);
  const turns = turnsSince(project, since) ?? (hooksActive ? [] : null);
  if (turns === null) return {hooks: false};
  const last = turns.at(-1);
  // The approval must be for what is waiting: "I approve the production plan" does not approve the cleaned demo.
  const target = last ? approvalTarget(last.text) : null;
  const fits = !target || target === reviewOf(job.stage);
  const named = last ? versionMentioned(last.text) : null;
  const current = named === null || reviewOf(job.stage) !== 'story' || named === job.planVersion;
  return {hooks: true, turn: last && mayBeApproval(last.text) && fits && current ? last : null, latest: last ?? null};
}
