// Phase 2 of the edit: fit the cleaned demo to the film duration the user asked for, without losing what matters.
// Input: the phase-1 cleanup (kept spans at real speed, in original-video seconds), the plan's steps (what the film
// explains, with the time their narration or caption needs) and the time left for the demo.
// Order, stopping as soon as the demo fits:
//   1. waiting and mouse travel faster (up to 2.5×)   2. long waits shortened to a glimpse (cut, not fast-forward)
//   3. waiting up to 4×   4. clicks and page changes up to 1.5×   5. typing up to 1.25×
// Never: removing an action, speeding a step past its narration, or anything beyond these limits. When the target is
// below that minimum, the result says so and the user decides (shorter opening, leave a chapter out, or a longer film).
export const LIMITS = {travel: 4, travelFirst: 2.5, action: 1.5, typing: 1.25, longWait: 6, glimpse: [.8, .6]};

const union = (list) => {
  const out = [];
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

// Pieces of the kept footage by activity: typing (2), other actions (1), travel / waiting (0). Original-video seconds.
function piecesOf(cleanup, stepWindows) {
  const acts = cleanup.actions.filter((a) => a.source !== undefined);
  const win = (a) => a.kind === 'navigation' ? [a.source - .15, a.source + 1.2] : [a.source - .35, (a.sourceEnd ?? a.source) + (a.kind === 'typing' ? 1 : .9)];
  const typing = union(acts.filter((a) => a.kind === 'typing').map(win));
  const other = union(acts.filter((a) => a.importance >= 1.2 && !['typing', 'scroll'].includes(a.kind)).map(win));
  const inside = (list, t) => list.some(([x, y]) => t >= x && t < y);
  const marks = [...new Set([...typing, ...other, ...stepWindows].flat())].sort((x, y) => x - y);
  const pieces = [];
  for (const s of cleanup.spans) {
    const cuts = [s.in, ...marks.filter((m) => m > s.in && m < s.out), s.out];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2;
      if (b - a < .01) continue;
      const level = inside(typing, mid) ? 2 : inside(other, mid) ? 1 : 0;
      const last = pieces.at(-1);
      const essential = inside(stepWindows, mid);
      if (last && last.level === level && last.essential === essential && Math.abs(last.out - a) < .01) last.out = b;
      else pieces.push({in: a, out: b, level, essential});
    }
  }
  // Very short travel between actions is not worth a speed change.
  for (const p of pieces) if (p.level === 0 && p.out - p.in < .7) p.level = 1;
  return pieces;
}

// steps: [{source, need}] — original-video second of the step and the seconds its narration/caption needs on screen.
export function fitTimeline(cleanup, {budget, steps = [], limits = {}} = {}) {
  const L = {...LIMITS, ...limits};
  const ordered = [...steps].filter((s) => Number.isFinite(s.source)).sort((a, b) => a.source - b.source);
  const stepWindows = union(ordered.map((s) => [s.source - .5, s.source + 1.5]));
  const pieces = piecesOf(cleanup, stepWindows);
  for (const p of pieces) { p.speed = 1; p.short = false; p.locked = false; }
  const out = (p) => p.short ? L.glimpse[0] + L.glimpse[1] : (p.out - p.in) / p.speed;
  const length = () => pieces.reduce((n, p) => n + out(p), 0);
  const natural = length();
  const cap = (p) => p.level === 2 ? L.typing : p.level === 1 || p.essential ? L.action : L.travel;
  // A step's narration must fit between it and the next step: such stretches are locked at their current pace.
  const outBetween = (a, b) => pieces.reduce((n, p) => {
    const x = Math.max(a, p.in), y = Math.min(b, p.out);
    return y > x ? n + (p.short ? out(p) * (y - x) / (p.out - p.in) : (y - x) / p.speed) : n;
  }, 0);
  const endOf = (i) => ordered[i + 1]?.source ?? cleanup.spans.at(-1).out;
  const guard = () => {
    let ok = true;
    ordered.forEach((s, i) => {
      if (outBetween(s.source, endOf(i)) + 1e-6 >= s.need) return;
      ok = false;
      for (const p of pieces) if (p.out > s.source && p.in < endOf(i)) { p.speed = 1; p.short = false; p.locked = true; }
    });
    return ok;
  };
  const target = Number.isFinite(budget) ? budget : Infinity;
  const stages = [
    {name: 'travel', pick: (p) => p.level === 0 && !p.essential, to: L.travelFirst},
    {name: 'shorten', pick: (p) => p.level === 0 && !p.essential && p.out - p.in > L.longWait},
    {name: 'travel', pick: (p) => p.level === 0 && !p.essential, to: L.travel},
    {name: 'action', pick: (p) => p.level === 1 || (p.level === 0 && p.essential), to: L.action},
    {name: 'typing', pick: (p) => p.level === 2, to: L.typing},
  ];
  const run = (goal) => {
    for (const st of stages) {
      if (length() <= goal) break;
      if (st.name === 'shorten') {
        // Longest waits first, one at a time.
        for (const p of pieces.filter((x) => st.pick(x) && !x.locked).sort((a, b) => (b.out - b.in) - (a.out - a.in))) {
          if (length() <= goal) break;
          p.short = true;
          guard(); // a wait inside a step's narration is restored and locked
        }
        continue;
      }
      // Raise the pace in small steps (never lowering what an earlier stage set); when the narration guard locks a
      // stretch, try again with the pieces that are still free.
      for (let round = 0; round < 6; round++) {
        for (let s = 1.05; s <= st.to + 1e-9 && length() > goal; s = +(s + .05).toFixed(2))
          for (const p of pieces) if (st.pick(p) && !p.locked && !p.short) p.speed = Math.max(p.speed, Math.min(s, cap(p), st.to));
        if (guard() || length() <= goal) break;
      }
    }
  };
  run(target);
  // The minimum, for the user: everything at its limit (computed on a copy).
  const saved = pieces.map((p) => ({...p}));
  run(0);
  const minimum = length();
  pieces.forEach((p, i) => Object.assign(p, saved[i]));

  // The fitted timeline: same shape as a cleanup (spans in original seconds, speed, output time).
  const spans = [];
  const shortened = [];
  for (const p of pieces) {
    if (p.short) {
      shortened.push({from: +(p.in + L.glimpse[0]).toFixed(2), to: +(p.out - L.glimpse[1]).toFixed(2), reason: 'long wait shortened for the target duration'});
      spans.push({in: p.in, out: p.in + L.glimpse[0], speed: 1}, {in: p.out - L.glimpse[1], out: p.out, speed: 1});
    } else spans.push({in: p.in, out: p.out, speed: +p.speed.toFixed(2)});
  }
  const merged = [];
  for (const s of spans) {
    const last = merged.at(-1);
    if (last && last.speed === s.speed && Math.abs(last.out - s.in) < .01) last.out = s.out; else merged.push({...s});
  }
  let at = 0;
  for (const s of merged) { s.in = +s.in.toFixed(2); s.out = +s.out.toFixed(2); s.at = +at.toFixed(3); at += (s.out - s.in) / s.speed; }
  const fitted = timelineFrom(cleanup, merged);
  const speeds = (lvl, pred = () => true) => Math.max(1, ...pieces.filter((p) => p.level === lvl && pred(p) && !p.short).map((p) => p.speed));
  fitted.removed = [...(cleanup.removed ?? []), ...shortened];
  fitted.fit = {budget: Number.isFinite(budget) ? +budget.toFixed(1) : null, natural: +natural.toFixed(1), fitted: +fitted.duration.toFixed(1),
    minimum: +minimum.toFixed(1), fits: fitted.duration <= target + .5,
    changes: {waiting: speeds(0), actions: speeds(1), typing: speeds(2), shortenedWaits: shortened.length,
      shortenedSeconds: +shortened.reduce((n, r) => n + r.to - r.from, 0).toFixed(1)},
    locked: pieces.filter((p) => p.locked).length, unchanged: merged.every((s) => s.speed === 1) && !shortened.length};
  return fitted;
}

// A timeline in the shape the builder uses, with actions mapped to its output time.
export function timelineFrom(cleanup, spans) {
  const map = (t) => { const s = spans.find((x) => t >= x.in - 1e-6 && t <= x.out + 1e-6); return s ? +(s.at + (t - s.in) / s.speed).toFixed(2) : null; };
  const actions = cleanup.actions.filter((a) => a.source !== undefined).map((a) => {
    const at = map(a.source);
    const span = spans.find((x) => a.source >= x.in - 1e-6 && a.source <= x.out + 1e-6);
    const end = span ? map(Math.min(a.sourceEnd ?? a.source, span.out)) : null;
    return {...a, at, end};
  }).filter((a) => a.at !== null && a.end !== null);
  const duration = spans.reduce((n, s) => n + (s.out - s.in) / s.speed, 0);
  return {...cleanup, spans, actions, duration: +duration.toFixed(2), base: {spans: cleanup.spans}};
}

// Original-video second of a time in a timeline, and the reverse (nearest kept moment for times that were cut).
export function toSource(timeline, t) {
  const s = timeline.spans.find((x) => t >= x.at - 1e-6 && t <= x.at + (x.out - x.in) / x.speed + 1e-6) ?? timeline.spans.at(-1);
  return s.in + Math.max(0, t - s.at) * s.speed;
}
export function toTimeline(timeline, src) {
  const s = timeline.spans.find((x) => src >= x.in && src <= x.out) ?? timeline.spans.find((x) => x.in >= src);
  return s ? +(s.at + (Math.max(src, s.in) - s.in) / s.speed).toFixed(2) : timeline.duration;
}
