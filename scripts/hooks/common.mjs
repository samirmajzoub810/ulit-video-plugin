// Shared helpers for the plugin hooks. Hooks read one JSON object on stdin and must never break a session:
// any unexpected error ends the hook silently (exit 0).
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, isAbsolute } from 'node:path';
import { findJobs, loadJob, projectOf } from '../lib/workflow.mjs';

export async function input() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let data = {};
  try { data = JSON.parse(raw || '{}'); } catch { /* not JSON */ }
  // cwd = the user's project, wherever Claude's shell is inside it; shellCwd = the shell's own folder (relative paths).
  return {...data, shellCwd: data.cwd, cwd: projectOf(data.cwd)};
}
export const out = (obj) => { process.stdout.write(JSON.stringify(obj)); };
export function safe(fn) { fn().catch(() => process.exit(0)); }

// The video jobs of the project the session runs in.
export function jobsIn(cwd) {
  return findJobs(cwd || process.cwd()).map(loadJob).filter(Boolean);
}
// The job a ulit.mjs command line refers to (--job value, else the only/ default job of the project).
export function jobForCommand(command, cwd, project = projectOf(cwd)) {
  const m = /--job\s+("([^"]+)"|'([^']+)'|(\S+))/.exec(command);
  const p = m ? (m[2] ?? m[3] ?? m[4]) : null;
  if (p) { const dir = isAbsolute(p) ? p : resolve(cwd, p); return existsSync(join(dir, 'job.json')) ? loadJob(dir) : null; }
  const jobs = jobsIn(project);
  return jobs.find((j) => j.dir.endsWith('ulit-job')) ?? jobs[0] ?? null;
}
export function lastUserMessage(transcriptPath) {
  try {
    const lines = readFileSync(transcriptPath, 'utf8').split('\n').filter(Boolean).reverse();
    for (const l of lines) {
      const e = JSON.parse(l);
      if (e.type !== 'user' || e.isMeta || e.isSidechain) continue;
      const c = e.message?.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) && !c.some((x) => x.type === 'tool_result') ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '';
      if (text.trim()) return {at: e.timestamp ?? null, text};
    }
  } catch { /* no transcript */ }
  return null;
}
export function lastAssistantText(transcriptPath) {
  try {
    const lines = readFileSync(transcriptPath, 'utf8').split('\n').filter(Boolean).reverse();
    for (const l of lines) {
      const e = JSON.parse(l);
      if (e.type === 'user' && typeof e.message?.content === 'string') return '';
      if (e.type === 'assistant') {
        const text = (e.message?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
        if (text.trim()) return text;
      }
    }
  } catch { /* no transcript */ }
  return '';
}
