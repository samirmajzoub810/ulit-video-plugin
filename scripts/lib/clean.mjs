// Stage 1b: turn the analysis into a cleaned, cropped demo that a business user can review.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { ffmpeg, probe } from './tools.mjs';
import { clock } from './vision.mjs';
import { contactSheet, evenly } from './sheet.mjs';

const subtract = (list, [a, b]) => list.flatMap(([x, y]) => (b <= x || a >= y) ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q - p > .05));
const union = (list) => {
  const out = [];
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

// options: focus [[a,b]] (source seconds; default = where the product is shown), restore/remove [[a,b]],
// target seconds (soft), pre/post roll around actions, maxIdle (longest still moment kept inside a span).
// fine: action timeline (lib/actions.mjs) of the focus ranges. Actions play at real speed; mouse travel, waiting
// and loading between them play 2.5–4× faster (speed ramps), so the demo stays lively without losing any action.
export function planCleanup(analysis, options = {}, fine = []) {
  const {pre = .9, post = 1.6, maxIdle = 2.2, minSpan = 1.6, target = 180} = options;
  const focus = options.focus?.length ? options.focus : analysis.productSpans;
  const within = (t) => focus.some(([a, b]) => t >= a && t <= b);
  // Spans come from meaningful actions only; pointer movement alone does not keep a moment.
  const meaningful = fine.filter((e) => e.importance >= 1.2);
  const events = (fine.length ? meaningful : analysis.events).filter((e) => within(e.at)).sort((a, b) => a.at - b.at);
  let keep = [];
  for (const e of events) {
    const a = e.at - pre, b = (e.end ?? e.at) + post;
    const last = keep.at(-1);
    if (last && a - last[1] <= maxIdle) last[1] = Math.max(last[1], b); else keep.push([a, b]);
  }
  keep = keep.flatMap(([a, b]) => focus.filter(([x, y]) => b > x && a < y).map(([x, y]) => [Math.max(a, x), Math.min(b, y)]))
    .map(([a, b]) => b - a < minSpan ? [Math.max(0, (a + b) / 2 - minSpan / 2), (a + b) / 2 + minSpan / 2] : [a, b]);
  keep = union([...keep, ...(options.restore ?? [])]);
  // Black / paused screen-share moments, including short glimpses (< 3 s) of other windows between them.
  const dark = [];
  for (const [a, b] of [...(analysis.dark ?? [])].sort((p, q) => p[0] - q[0])) {
    const last = dark.at(-1);
    if (last && a - last[1] < 3) last[1] = Math.max(last[1], b); else dark.push([a, b]);
  }
  for (const r of [...(options.remove ?? []), ...dark]) keep = subtract(keep, r);
  keep = keep.filter(([a, b]) => b - a >= .5).map(([a, b]) => [+Math.max(0, a).toFixed(2), +Math.min(analysis.probe.duration, b).toFixed(2)]);

  // Three paces: typing (readable, ≤ 1.25×), other actions (clicks, dialogs, page changes, ≤ 1.6×) and travel between
  // actions (mouse movement, waiting, loading: 2.5–4×). Typing wins where windows overlap.
  const win = (e) => e.kind === 'navigation' ? [e.at - .15, e.at + 1.2] : [e.at - .35, e.end + (e.kind === 'typing' ? 1.0 : .9)];
  const typingWin = union(fine.filter((e) => within(e.at) && e.kind === 'typing').map(win));
  const otherWin = union(fine.filter((e) => within(e.at) && e.importance >= 1.2 && !['typing', 'scroll'].includes(e.kind)).map(win));
  const levelAt = (t) => typingWin.some(([x, y]) => t >= x && t < y) ? 2 : otherWin.some(([x, y]) => t >= x && t < y) ? 1 : 0;
  const cuts = [...new Set([...typingWin, ...otherWin].flat())].sort((x, y) => x - y);
  const pieces = [];
  for (const [a, b] of keep) {
    const marks = [a, ...cuts.filter((c) => c > a && c < b), b];
    for (let i = 0; i < marks.length - 1; i++) if (marks[i + 1] - marks[i] > .01) pieces.push({in: marks[i], out: marks[i + 1], level: levelAt((marks[i] + marks[i + 1]) / 2)});
  }
  // Very short travel pieces are not worth a speed change.
  for (const p of pieces) if (p.level === 0 && p.out - p.in < .7) p.level = 1;
  const merged = [];
  for (const p of pieces) {
    const last = merged.at(-1);
    if (last && last.level === p.level && Math.abs(last.out - p.in) < .01) last.out = p.out; else merged.push({...p});
  }
  const pace = {0: 2.5, 1: 1, 2: 1};
  const length = () => merged.reduce((n, p) => n + (p.out - p.in) / pace[p.level], 0);
  while (length() > target && pace[0] < 4) pace[0] = +(pace[0] + .25).toFixed(2);
  while (length() > target && pace[1] < 1.6) pace[1] = +(pace[1] + .05).toFixed(2);
  while (length() > target && pace[2] < 1.25) pace[2] = +(pace[2] + .05).toFixed(2);
  let at = 0;
  const spans = merged.map((p) => {
    const speed = pace[p.level];
    const s = {in: +p.in.toFixed(2), out: +p.out.toFixed(2), speed, active: p.level > 0, at: +at.toFixed(3)};
    at += (s.out - s.in) / speed; return s;
  });
  const toCleaned = (t) => { const s = spans.find((x) => t >= x.in && t <= x.out); return s ? +(s.at + (t - s.in) / s.speed).toFixed(2) : null; };
  const actions = fine.map((e) => ({...e, source: e.at, at: toCleaned(e.at), end: toCleaned(Math.min(e.end, spans.find((x) => e.at >= x.in && e.at <= x.out)?.out ?? e.end))}))
    .filter((e) => e.at !== null && e.end !== null);
  const raw = keep.reduce((n, [a, b]) => n + b - a, 0);
  return {focus, spans, speed: {typing: pace[2], action: pace[1], travel: pace[0]}, duration: +at.toFixed(2), rawDuration: +raw.toFixed(2), sourceDuration: analysis.probe.duration,
    region: analysis.region, actions, actionsKept: events.length, options: {pre, post, maxIdle, minSpan, target,
      restore: options.restore ?? [], remove: options.remove ?? []}};
}

// Renders cleaned.mp4: each kept span is cut with a fast seek, cropped to the product, retimed, then joined.
export function renderCleanup(job, cleanup, log = console.log) {
  const dir = mkdtempSync(join(os.tmpdir(), 'ulit-clean-'));
  const {x, y, w, h} = cleanup.region;
  try {
    const list = [];
    cleanup.spans.forEach((s, i) => {
      const file = join(dir, String(i).padStart(4, '0') + '.mp4');
      ffmpeg(['-y', '-ss', String(s.in), '-t', String(s.out - s.in), '-i', job.source, '-an',
        '-vf', `crop=${w}:${h}:${x}:${y},setpts=PTS/${s.speed},fps=30,format=yuv420p`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-g', '30', file]);
      list.push("file '" + file.replace(/\\/g, '/') + "'");
      if ((i + 1) % 20 === 0) log(`  cut ${i + 1}/${cleanup.spans.length}`);
    });
    writeFileSync(join(dir, 'list.txt'), list.join('\n'));
    ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', join(job.dir, 'cleaned.mp4')]);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
  const real = probe(join(job.dir, 'cleaned.mp4'));
  cleanup.duration = +real.duration.toFixed(2);
  const times = evenly([[0, real.duration]], 18);
  contactSheet(join(job.dir, 'cleaned.mp4'), times, join(job.dir, 'cleaned-sheet.png'), {columns: 6});
  writeFileSync(join(job.dir, 'cleanup.json'), JSON.stringify(cleanup, null, 1));
  writeFileSync(join(job.dir, 'cleanup.md'), cleanupSummary(cleanup));
  return cleanup;
}

export function cleanupSummary(c) {
  const removed = c.sourceDuration - c.rawDuration;
  return `# Cleaned demo — please review\n\n` +
    `**${clock(c.sourceDuration)} → ${clock(c.duration)}.** Kept ${c.spans.length} moments with actions; removed ${clock(removed)} of pauses, waiting and off-topic parts` +
    `. Typing plays at ${c.speed.typing}×, other actions at ${c.speed.action}×, mouse travel and waiting at ${c.speed.travel}×.\n\n` +
    `Watch \`cleaned.mp4\` (or scan \`cleaned-sheet.png\`). Reply with what to change, for example:\n` +
    `- "restore 31:40-32:10" (times from the original video)\n- "remove 35:00-35:45"\n- "looks good" to continue to the story.\n\n` +
    `| # | Original video | In the cleaned demo |\n|---|---|---|\n` +
    c.spans.filter((s) => s.active).map((s, i) => `| ${i + 1} | ${clock(s.in)}–${clock(s.out)} | ${clock(s.at)} |`).join('\n') + '\n';
}
