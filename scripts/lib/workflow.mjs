// Shared workflow rules: stages, where things live in the user's project, and evidence of the user's approval.
// Used by ulit.mjs and by the plugin hooks (scripts/hooks/*), so both apply exactly the same rules.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const STAGES = {
  started: {next: 'Run: analyze'},
  analyzed: {next: 'Choose what the video should show (topics.md, one contact sheet), then run: clean --focus start-end ...'},
  'cleanup-review': {review: 'cleanup', waiting: 'the user\'s review of the cleaned demo (cleaned.mp4, cleanup.md)',
    next: 'Present cleaned.mp4 (length, what it shows, what was left out) and ask for changes or approval. Feedback: adjust --restore/--remove. Approval: approve cleanup (only after the user says so).'},
  'story-choice': {ask: true, waiting: 'the user\'s choice: write the storytelling themselves, or let Claude write it',
    next: 'Ask the user: "Do you want to write the storytelling and narration yourself, or should I create it from the video?" Then: story-mode claude | story-mode user.'},
  'plan-draft': {next: 'Write the plan (product-context.md, story.json with concept/chapters/steps; ulit-story-concept skill), verify elements with focus, then: plan. If the user writes it: wait for storytelling/my-story.md, then convert it.'},
  'plan-review': {review: 'story', waiting: 'the user\'s review of the production plan (storytelling/production-plan.md)',
    next: 'Present the production plan (scenario, durations, opening, chapters, narration) and ask for changes or approval. Feedback: edit story.json, run plan again (a new version is kept). Approval: approve story (only after the user says so).'},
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
