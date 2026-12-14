// Stage 1b: phase 1 of the edit. Remove only what is clearly not worth watching; the length follows from the content.
// No target duration and no speed changes here: fitting the film to a duration is phase 2 (lib/fit.mjs), decided with
// the user before the production plan. Every removal is recorded with its reason, so the user sees why and can restore.
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const total = (list) => list.reduce((n, [a, b]) => n + b - a, 0);

// The pace rule (measurable): the viewer never watches more than `maxStill` seconds of an unchanging screen, except
// the reading moment after a visible result, held long enough to read it. Waiting, loading and idle mouse movement
// beyond that are cut. A recording that already follows the rule passes through untouched.
export const PACE = {maxStill: 3, pre: .9, minSpan: 1.6};
const readingHold = (e) => e.kind === 'dialog' || e.kind === 'navigation' ? 2.4 : e.kind === 'typing' ? 1.4 : e.kind === 'update' ? 1.8 : 1.3;

// options: focus [[a,b]] (source seconds; default = where the product is shown), restore/remove [[a,b]].
// fine: action timeline (lib/actions.mjs) of the focus ranges.
export function planCleanup(analysis, options = {}, fine = []) {
  const {pre, maxStill, minSpan} = {...PACE, ...options.pace};
  const duration = analysis.probe.duration;
  const chosen = options.focus?.length ? options.focus : null;
  const focus = chosen ?? analysis.productSpans;
  const removed = [];
  // Outside the focus: product not on screen (meeting camera, desktop), or parts the workflow choice left out.
  for (const r of focus.reduce((rest, f) => rest.flatMap((x) => subtract([x], f)), [[0, duration]]))
    if (r[1] - r[0] > .3) removed.push({from: r[0], to: r[1], reason: chosen ? 'outside the chosen workflow' : 'product not on screen'});

  // Inside each focus range: activity windows (action + its reading moment), merged when the still gap is short.
  const meaningful = fine.filter((e) => e.importance >= 1.2);
  const events = (fine.length ? meaningful : analysis.events).sort((a, b) => a.at - b.at);
  let keep = [];
  for (const [fa, fb] of focus) {
    const inRange = events.filter((e) => e.at >= fa && e.at <= fb);
    if (!inRange.length) { removed.push({from: fa, to: fb, reason: 'no action on screen'}); continue; }
    const windows = union(inRange.map((e) => [Math.max(fa, e.at - pre), Math.min(fb, (e.end ?? e.at) + readingHold(e))]));
    // The range's own start and end count as edges: a short lead-in or ending is kept whole.
    const marks = [[fa, fa], ...windows, [fb, fb]];
    const merged = [];
    for (const w of marks) {
      const last = merged.at(-1);
      if (last && w[0] - last[1] <= maxStill) last[1] = Math.max(last[1], w[1]);
      else {
        if (last) removed.push({from: last[1], to: w[0], reason: w[0] - last[1] > 8 ? 'long wait or still screen' : 'still screen or waiting'});
        merged.push([...w]);
      }
    }
    keep.push(...merged.filter(([a, b]) => b - a > .05)
      .map(([a, b]) => b - a < minSpan ? [Math.max(fa, (a + b) / 2 - minSpan / 2), Math.min(fb, (a + b) / 2 + minSpan / 2)] : [a, b]));
  }
  // Black or paused screen share, with short glimpses (< 3 s) of other windows between them.
  const dark = [];
  for (const [a, b] of [...(analysis.dark ?? [])].sort((p, q) => p[0] - q[0])) {
    const last = dark.at(-1);
    if (last && a - last[1] < 3) last[1] = Math.max(last[1], b); else dark.push([a, b]);
  }
  for (const d of dark) if (keep.some(([a, b]) => d[0] < b && d[1] > a)) { keep = subtract(keep, d); removed.push({from: d[0], to: d[1], reason: 'blank or paused screen share'}); }
  for (const r of options.remove ?? []) { keep = subtract(keep, r); removed.push({from: r[0], to: r[1], reason: 'removed at your request'}); }

  // Minimal intervention: if the pauses that would be cut inside the focus are negligible, the focus is kept whole
  // (blank screens and the user's own removals still go).
  const pauses = removed.filter((r) => ['still screen or waiting', 'long wait or still screen', 'no action on screen'].includes(r.reason));
  const focusLength = total(focus);
  if (total(pauses.map((r) => [r.from, r.to])) <= Math.max(2, focusLength * .03)) {
    keep = focus.map(([a, b]) => [a, b]);
    for (const r of removed) if (!pauses.includes(r) && !['outside the chosen workflow', 'product not on screen'].includes(r.reason)) keep = subtract(keep, [r.from, r.to]);
    removed.splice(0, removed.length, ...removed.filter((r) => !pauses.includes(r)));
  }
  keep = union([...keep, ...(options.restore ?? [])]);
  for (const r of options.restore ?? []) removed.splice(0, removed.length, ...removed.flatMap((x) =>
    subtract([[x.from, x.to]], r).map(([from, to]) => ({...x, from, to}))));
  keep = keep.filter(([a, b]) => b - a >= .5).map(([a, b]) => [+Math.max(0, a).toFixed(2), +Math.min(duration, b).toFixed(2)]);

  let at = 0;
  const spans = keep.map(([a, b]) => { const s = {in: a, out: b, speed: 1, at: +at.toFixed(3)}; at += b - a; return s; });
  const toCleaned = (t) => { const s = spans.find((x) => t >= x.in && t <= x.out); return s ? +(s.at + (t - s.in) / s.speed).toFixed(2) : null; };
  const actions = fine.map((e) => ({...e, source: e.at, sourceEnd: e.end, at: toCleaned(e.at),
    end: toCleaned(Math.min(e.end, spans.find((x) => e.at >= x.in && e.at <= x.out)?.out ?? e.end))}))
    .filter((e) => e.at !== null && e.end !== null);
  const fullFrame = analysis.region.x === 0 && analysis.region.y === 0 && analysis.region.w === analysis.probe.width && analysis.region.h === analysis.probe.height;
  const cut = removed.filter((r) => r.to - r.from > .05).map((r) => ({from: +r.from.toFixed(2), to: +r.to.toFixed(2), reason: r.reason})).sort((a, b) => a.from - b.from)
    .filter((r, i, all) => !all.some((o, j) => j !== i && o.from <= r.from && o.to >= r.to && (o.to - o.from > r.to - r.from || j < i))); // one line per removed stretch
  const insideCut = total(cut.filter((r) => !['outside the chosen workflow', 'product not on screen'].includes(r.reason)).map((r) => [r.from, r.to]));
  const diagnosis = {
    verdict: !cut.length && fullFrame ? 'already clean' : insideCut <= Math.max(2, focusLength * .03) ? 'clean, only framed or trimmed to the workflow' : 'cleaned',
    cropped: !fullFrame, removedInside: +insideCut.toFixed(1), removedOutside: +(total(cut.map((r) => [r.from, r.to])) - insideCut).toFixed(1),
    actionsPerMinute: +(events.filter((e) => keep.some(([a, b]) => e.at >= a && e.at <= b)).length / Math.max(1, at / 60)).toFixed(1),
  };
  return {focus, spans, removed: cut, diagnosis, duration: +at.toFixed(2), rawDuration: +at.toFixed(2), sourceDuration: duration,
    region: analysis.region, actions, actionsKept: events.length, options: {pace: options.pace, restore: options.restore ?? [], remove: options.remove ?? [], ...(options.hideBars ? {hideBars: true} : {})}};
}

// Renders the demo of a timeline (cleanup or fitted): each span is cut with a fast seek, cropped, retimed, then joined.
// A timeline that is the untouched original (one span, full frame, H.264) is copied, not re-encoded.
export function renderTimeline(job, timeline, file, log = console.log) {
  const {x, y, w, h} = timeline.region;
  const info = probe(job.source);
  const s0 = timeline.spans[0];
  if (timeline.spans.length === 1 && s0.speed === 1 && s0.in <= .05 && s0.out >= info.duration - .05 && x === 0 && y === 0 &&
      w === info.width && h === info.height && info.codec === 'h264' && /\.mp4$/i.test(job.source)) {
    copyFileSync(job.source, file);
    return probe(file);
  }
  const dir = mkdtempSync(join(os.tmpdir(), 'ulit-clean-'));
  try {
    const list = [];
    timeline.spans.forEach((s, i) => {
      const part = join(dir, String(i).padStart(4, '0') + '.mp4');
      ffmpeg(['-y', '-ss', String(s.in), '-t', String(s.out - s.in), '-i', job.source, '-an',
        '-vf', `crop=${w}:${h}:${x}:${y},setpts=PTS/${s.speed},fps=30,format=yuv420p`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-g', '30', part]);
      list.push("file '" + part.replace(/\\/g, '/') + "'");
      if ((i + 1) % 20 === 0) log(`  cut ${i + 1}/${timeline.spans.length}`);
    });
    writeFileSync(join(dir, 'list.txt'), list.join('\n'));
    ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', file]);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
  return probe(file);
}

export function renderCleanup(job, cleanup, log = console.log) {
  const file = join(job.dir, 'cleaned.mp4');
  const real = renderTimeline(job, cleanup, file, log);
  cleanup.duration = +real.duration.toFixed(2);
  contactSheet(file, evenly([[0, real.duration]], 18), join(job.dir, 'cleaned-sheet.png'), {columns: 6});
  writeFileSync(join(job.dir, 'cleanup.json'), JSON.stringify(cleanup, null, 1));
  writeFileSync(join(job.dir, 'cleanup.md'), cleanupSummary(cleanup));
  return cleanup;
}

const VERDICT = {
  'already clean': 'Your recording is already clean and well paced: nothing was cut or changed.',
  'clean, only framed or trimmed to the workflow': 'The recording itself is clean and well paced: only its frame or the parts outside the chosen workflow were removed. Nothing inside was cut.',
  cleaned: 'Pauses, waiting and parts without the product were removed. Every action is kept at its real speed.',
};
export function cleanupSummary(c) {
  const d = c.diagnosis ?? {};
  return `# Cleaned demo — please review\n\n` +
    `**${clock(c.sourceDuration)} → ${clock(c.duration)}.** ${VERDICT[d.verdict] ?? ''}` +
    (d.cropped ? ' The picture is framed on the product (meeting window, desktop or camera tiles removed).' : '') +
    `\n\nNothing is sped up here: the length follows from the content. The final film's duration is chosen with you in the next step.\n\n` +
    `Watch \`cleaned.mp4\` (or scan \`cleaned-sheet.png\`). Reply with what to change, for example:\n` +
    `- "restore 31:40-32:10" (times from the original video)\n- "remove 35:00-35:45"\n- "looks good" to continue to the story.\n\n` +
    (c.removed?.length ? `## What was removed, and why\n\n| Original video | Length | Reason |\n|---|---|---|\n` +
      c.removed.map((r) => `| ${clock(r.from)}–${clock(r.to)} | ${clock(r.to - r.from)} | ${r.reason} |`).join('\n') + '\n\n' : '## What was removed\n\nNothing.\n\n') +
    `## What is kept\n\n| # | Original video | In the cleaned demo |\n|---|---|---|\n` +
    c.spans.map((s, i) => `| ${i + 1} | ${clock(s.in)}–${clock(s.out)} | ${clock(s.at)} |`).join('\n') + '\n';
}
