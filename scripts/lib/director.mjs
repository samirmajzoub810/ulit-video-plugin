// Camera director: turns the action timeline into intentional camera moves.
// Grammar (per action kind)
//   typing  push in hard on the field (it fills ~55 % of the view), arrive before the first key, hold through + 1.5 s
//   click   medium push on the control, hold 1.2 s, then follow the response
//   dialog  frame the dialog
//   navigation / scroll   pull back wide to show the new page
// Rules: every hold ≥ 1.5 s; at most one zoom change per 1.2 s; nearby actions are joined by a pan instead of a
// zoom-out/zoom-in; no zoom without an action. Times are seconds of the cleaned demo.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (p) => (p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const WIDE = {x: .5, y: .5, scale: 1};

export function maxScaleFor(sourceWidth, frameWidth = 1600) {
  // Keep at least ~0.42 source pixels per screen pixel: sharper sources allow stronger zooms.
  return +clamp(sourceWidth / (frameWidth * .42), 2.0, 2.6).toFixed(2);
}

function framing(action, maxScale, aspect) {
  let {x0, y0, x1, y1} = action.box;
  if (action.kind === 'typing') { x1 = Math.max(x1, x0 + .24); y0 -= .025; y1 += .025; x0 -= .02; }
  if (action.kind === 'click') { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; x0 = Math.min(x0, cx - .07); x1 = Math.max(x1, cx + .07); y0 = Math.min(y0, cy - .05); y1 = Math.max(y1, cy + .05); }
  const bw = x1 - x0, bh = (y1 - y0);
  const fill = {typing: .55, click: .32, dialog: .88}[action.kind] ?? .5;
  // The view at scale s shows 1/s of the width and 1/s of the height.
  let scale = Math.min(fill / bw, (fill * 1.05) / bh);
  scale = clamp(scale, action.kind === 'dialog' ? 1 : action.kind === 'typing' ? 1.7 : 1.4, action.kind === 'click' ? Math.min(1.85, maxScale) : maxScale);
  // Keep the view inside the recording (a field at the edge is framed against that edge).
  const half = .5 / scale;
  return {x: +clamp((x0 + x1) / 2, half, 1 - half).toFixed(4), y: +clamp((y0 + y1) / 2, half, 1 - half).toFixed(4), scale: +scale.toFixed(3)};
}

const visible = (pose, point, margin = .08) => Math.abs(point.x - pose.x) < .5 / pose.scale - margin && Math.abs(point.y - pose.y) < .5 / pose.scale - margin;

export function direct(actions, {duration, maxScale = 2.2, lead = .6, minHold = 1.5, gapForWide = 2.2} = {}) {
  const targets = actions.filter((a) => ['typing', 'click', 'dialog'].includes(a.kind) && a.importance >= 2)
    .map((a) => ({...a, pose: framing(a, maxScale)})).filter((a) => !(a.kind === 'dialog' && a.pose.scale < 1.15));
  const navs = actions.filter((a) => a.kind === 'navigation').map((a) => a.at);
  const shots = [];
  for (const t of targets) {
    const post = {typing: 1.5, click: 1.2, dialog: 1.6}[t.kind];
    const shot = {pose: t.pose, start: Math.max(0, t.at - lead), arrive: Math.max(.3, t.at - .05), until: Math.max(t.end + post, t.at + minHold), kind: t.kind, at: t.at, importance: t.importance};
    const last = shots.at(-1);
    if (last && shot.start < last.until) {
      if (visible(last.pose, shot.pose) && Math.abs(Math.log(shot.pose.scale / last.pose.scale)) < .25) { last.until = Math.max(last.until, shot.until); continue; }
      // Change target only after the current one was held long enough, and only for an equal or more important action.
      if (shot.importance < last.importance && shot.at < last.arrive + minHold) continue;
      const switchAt = Math.max(shot.start, last.arrive + minHold);
      if (switchAt >= shot.until - .5) continue;
      last.until = switchAt;
      shot.start = switchAt; shot.arrive = Math.max(switchAt + .7, shot.arrive);
      shot.until = Math.max(shot.until, shot.arrive + minHold);
    }
    shots.push(shot);
  }
  // A page change ends the shot (pull back to show the response), once the hold is long enough.
  for (const s of shots) {
    const nav = navs.find((n) => n > s.arrive + minHold && n < s.until);
    if (nav !== undefined) s.until = nav + .15;
  }
  const keys = [{at: 0, ...WIDE}];
  const push = (at, pose) => { const last = keys.at(-1); if (at > last.at + .05) keys.push({at: +at.toFixed(3), ...pose}); };
  shots.forEach((s, i) => {
    const prev = shots[i - 1], next = shots[i + 1];
    const fromWide = !prev || s.start - prev.until >= gapForWide;
    if (fromWide) push(s.start, WIDE);
    push(s.arrive, s.pose);
    push(s.until, s.pose);
    if (!next || next.start - s.until >= gapForWide) push(Math.min(duration, s.until + .85), WIDE);
  });
  push(duration, keys.at(-1).scale === 1 ? WIDE : keys.at(-1));
  if (keys.at(-1).at < duration) keys.push({at: duration, ...WIDE});
  return {keys, shots};
}

export function poseAt(keys, t) {
  if (t <= keys[0].at) return {...keys[0]};
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.at) {
      const p = ease((t - a.at) / (b.at - a.at || 1));
      return {x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, scale: Math.exp(Math.log(a.scale) + (Math.log(b.scale) - Math.log(a.scale)) * p)};
    }
  }
  return {...keys.at(-1)};
}

// Split the global path into per-segment camera keys (source = cleaned-demo seconds), as the builder expects.
export function segmentKeys(keys, segment) {
  const inner = keys.filter((k) => k.at > segment.in + .02 && k.at < segment.out - .02);
  const r = (p) => ({x: +p.x.toFixed(4), y: +p.y.toFixed(4), scale: +p.scale.toFixed(4)});
  return [{at: segment.in, ...r(poseAt(keys, segment.in))}, ...inner.map((k) => ({at: k.at, ...r(k)})), {at: segment.out, ...r(poseAt(keys, segment.out))}];
}

// When the viewer's attention leaves a step's element: the first later action somewhere else (a click or typing in
// another place, a change elsewhere on the page) or a change of the whole screen (page, scroll, dialog). Typing, clicks and
// updates inside the element keep it; pointer moves never count. Returns a cleaned-demo time, or null.
const MARGIN = .03;
const inside = (a, box) => {
  const cx = (a.box.x0 + a.box.x1) / 2, cy = (a.box.y0 + a.box.y1) / 2;
  return cx >= box.x0 - MARGIN && cx <= box.x1 + MARGIN && cy >= box.y0 - MARGIN && cy <= box.y1 + MARGIN;
};
export function attentionLeaves(step, actions, {after = .25} = {}) {
  for (const a of [...actions].sort((x, y) => x.at - y.at)) {
    if (a.at <= step.at + after || a.kind === 'pointer') continue;
    if (['navigation', 'scroll', 'dialog'].includes(a.kind)) return a.at;
    if (!step.box || !a.box || !inside(a, step.box)) return a.at;
  }
  return null;
}

// v3: the camera follows the explained steps only. A step with emphasis "zoom" gets one push-in on its verified element;
// "ring" and "none" keep the camera wide and still. Typing holds until the typing in that field ends.
export function directSteps(focusSteps, actions, {duration, maxScale = 2.2, minHold = 1.6, insets = {top: 0, bottom: 1}} = {}) {
  const overlap = (a, b) => !(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0);
  const shots = [];
  for (const f of focusSteps.filter((s) => s.emphasis === 'zoom' && s.box).sort((a, b) => a.at - b.at)) {
    const b = f.box, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    const scale = clamp(Math.min(.45 / bw, .4 / bh), 1.35, maxScale);
    const half = .5 / scale;
    // The frame stays inside the page: never pull the taskbar or the browser bar into a zoom (unless the target is there).
    const cy = (b.y0 + b.y1) / 2, {top, bottom} = insets, inPage = cy >= top && cy <= bottom && bottom - top >= 2 * half;
    const pose = {x: +clamp((b.x0 + b.x1) / 2, half, 1 - half).toFixed(4), y: +clamp(cy, inPage ? top + half : half, inPage ? bottom - half : 1 - half).toFixed(4), scale: +scale.toFixed(3)};
    const typing = actions.filter((a) => a.kind === 'typing' && a.at >= f.at - 1 && a.at <= f.at + 10 && overlap(a.box, b));
    // Held through the typing in that field, but not past the moment the recording moves on to something else.
    const typed = typing.length ? Math.max(...typing.map((a) => a.end)) : f.at;
    const leaves = attentionLeaves({...f, at: typed}, actions);
    const end = Math.min(typing.length ? typed + 1.2 : f.at + 2.4, leaves ?? Infinity);
    const shot = {pose, start: Math.max(0, f.at - .75), arrive: Math.max(.3, f.at - .1), until: Math.min(duration - .2, Math.max(end, f.at + minHold)), kind: f.kind, at: f.at, n: f.n};
    const last = shots.at(-1);
    if (last && shot.start < last.until + 1.2) {
      if (visible(last.pose, shot.pose, .04) && Math.abs(Math.log(shot.pose.scale / last.pose.scale)) < .3) { last.until = Math.max(last.until, shot.until); continue; }
      last.until = Math.max(last.arrive + minHold, Math.min(last.until, shot.start));
      shot.start = last.until; shot.arrive = Math.max(shot.arrive, shot.start + .8); shot.until = Math.max(shot.until, shot.arrive + minHold);
      shot.pan = true;
    }
    shots.push(shot);
  }
  const keys = [{at: 0, ...WIDE}];
  const push = (at, pose) => { if (at > keys.at(-1).at + .05) keys.push({at: +at.toFixed(3), ...pose}); };
  shots.forEach((s, i) => {
    const next = shots[i + 1];
    if (!s.pan) push(s.start, WIDE);
    push(s.arrive, s.pose);
    push(s.until, s.pose);
    if (!next?.pan) push(Math.min(duration, s.until + .9), WIDE);
  });
  if (keys.at(-1).at < duration) keys.push({at: duration, ...WIDE});
  return {keys, shots};
}
