// Shared workflow rules: stages, where things live in the user's project, and evidence of the user's approval.
// Used by ulit.mjs and by the plugin hooks (scripts/hooks/*), so both apply exactly the same rules.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const STAGES = {
  started: {next: 'Run: analyze'},
  analyzed: {next: 'Choose what the video should show (topics.md, one contact sheet), then run: clean --focus start-end ...'},
  'cleanup-review': {review: 'cleanup', waiting: 'the user\'s review of the cleaned demo (cleaned.mp4, cleanup.md)',
    next: 'Present cleaned.mp4 (length, what it shows, what was left out) and ask for changes or approval. Feedback: adjust --restore/--remove. Approval: approve cleanup (only after the user says so).'},
  'story-choice': {ask: true, waiting: 'the user\'s choices: who writes the storytelling, voice or captions, and how long the final film should be',
    next: 'Ask the user three things: "Do you want to write the storytelling and narration yourself, or should I create it from the video?", "Do you want a voice narration, or captions only?" and "How long should the final video be? (the cleaned demo is <length>; or keep its natural length)". Then: story-mode claude|user --narration none|elevenlabs --duration <m:ss|natural>. If voice: voice-status (only then is ElevenLabs checked).'},
  'plan-draft': {next: 'Write the plan (product-context.md, story.json with concept/chapters/steps; ulit-story-concept skill), verify elements with focus, then: plan. If the user writes it: wait for storytelling/my-story.md, then convert it.'},
  'plan-review': {review: 'story', waiting: 'the user\'s review of the production plan (storytelling/production-plan.md)',
    next: 'Present the production plan (scenario, the duration budget and what is sped up or shortened to fit, opening, chapters, narration) and ask for changes or approval. If the target cannot be reached without losing steps, present the options from the plan and let the user choose (duration <m:ss>, shorter opening, or leaving a chapter out). Feedback: edit story.json, run plan again (a new version is kept). Approval: approve story (only after the user says so).'},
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
  const asks = (SUBJECT.test(t) && (ACTION.test(t) || VIDEO.test(t))) || (VIDEO.test(t) && ACTION.test(t) && names);
  return asks && (names || projectVideos(project).length > 0);
}

// --- Evidence of the user's own words ------------------------------------------------------------------------------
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

const YES = /(^|\b)(approved?|approve it|i approve|yes|yep|ok(ay)?|looks? good|good to go|go ahead|perfect|great|validated?|confirm(ed)?|that's fine|fine by me|let'?s go|ship it|oui|d'accord|je valide|valid[ée]|parfait|c'est bon|ça me va|vas-y|go)\b/i;
const NOT = /\b(but|however|except|change|modify|remove|replace|instead|not yet|wait|no\b|don'?t|shorter|longer|add|fix|redo|mais|sauf|change[rz]?|modifie[rz]?|retire[rz]?|ajoute[rz]?|pas encore|non\b)/i;

// A short, clear reply ("approved", "yes, go ahead", "je valide"), judged without code, commands and paths: an
// instruction that merely mentions "approve" in a command is not the user's approval.
export function looksLikeApproval(text) {
  const t = String(text).trim();
  if (/^\/ulit[-\w]*:approve\b/i.test(t)) return true;
  const plain = t.replace(/```[\s\S]*?```|`[^`]*`/g, ' ').replace(/\S*[\\/]\S*/g, ' ').replace(/\b\S+\.(mjs|js|json|md|mp4)\b/gi, ' ')
    .replace(/\bapprove\s+(cleanup|story)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > 0 && plain.length <= 160 && YES.test(plain) && !NOT.test(plain);
}

// The user's approval for the current review: a real user message after the deliverable was presented (stage entered),
// that reads as approval, not already used for an earlier approval.
// hooksActive: called from a hook (the hooks are certainly running), so a missing evidence file means "no answer yet".
export function approvalEvidence(job, {hooksActive = false} = {}) {
  const project = projectDir(job.dir);
  const since = [job.stageAt, job.lastApprovalTurnAt].filter(Boolean).sort().at(-1);
  const turns = turnsSince(project, since) ?? (hooksActive ? [] : null);
  if (turns === null) return {hooks: false};
  const last = turns.at(-1);
  return {hooks: true, turn: last && looksLikeApproval(last.text) ? last : null, latest: last ?? null};
}
