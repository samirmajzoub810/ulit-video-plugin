// Action timeline v2: what the user does on screen, where (a box, not a point) and when.
// Runs at ~640 px on the product area only, so typed characters and small buttons are visible.
//   typing   repeated small changes inside one field-sized box
//   click    one small localized change (button press, checkbox, menu item, hover result)
//   dialog   a medium change with a compact box (modal, popover, panel opening)
//   navigation / scroll   most of the screen changes (scroll = vertical translation)
import { grayFrames } from './tools.mjs';

const W = 640, FPS = 6, BLOCK = 8;
const IMPORTANCE = {typing: 3, dialog: 2.5, click: 2, navigation: 1.2, scroll: .6, pointer: .3, update: 1};

// Changed blocks → connected boxes (in block units).
function changedBoxes(prev, frame, width, height) {
  const bw = Math.ceil(width / BLOCK), bh = Math.ceil(height / BLOCK);
  const grid = new Uint8Array(bw * bh);
  let changed = 0;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    const i = y * width + x;
    if (Math.abs(prev[i] - frame[i]) >= 28) { const g = ((y / BLOCK) | 0) * bw + ((x / BLOCK) | 0); if (grid[g] < 255) grid[g]++; changed++; }
  }
  const boxes = [], seen = new Uint8Array(bw * bh);
  for (let g = 0; g < grid.length; g++) {
    if (grid[g] < 2 || seen[g]) continue;
    const stack = [g]; seen[g] = 1;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
    while (stack.length) {
      const c = stack.pop(), cx = c % bw, cy = (c / bw) | 0; n++;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]) {
        const nx = cx + dx, ny = cy + dy, ng = ny * bw + nx;
        if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && !seen[ng] && grid[ng] >= 2) { seen[ng] = 1; stack.push(ng); }
      }
    }
    boxes.push({x0: x0 * BLOCK / width, y0: y0 * BLOCK / height, x1: (x1 + 1) * BLOCK / width, y1: (y1 + 1) * BLOCK / height, n});
  }
  return {boxes, share: changed / ((width / 2) * (height / 2))};
}

function translation(prev, frame, width, height) {
  const err = (shift) => {
    let s = 0;
    for (let y = 40; y < height - 40; y += 6) for (let x = 0; x < width; x += 6) s += Math.abs(prev[(y + shift) * width + x] - frame[y * width + x]);
    return s;
  };
  const base = err(0);
  return Math.min(...[-30, -20, -12, -6, 6, 12, 20, 30].map(err)) < base * .55;
}

const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
const near = (a, b, pad = .03) => !(a.x1 + pad < b.x0 || b.x1 + pad < a.x0 || a.y1 + pad < b.y0 || b.y1 + pad < a.y0);
const union = (a, b) => ({x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1)});

// ranges: [[start, end]] seconds of `file` to analyse (default: whole file). crop: {x,y,w,h} in source pixels.
export async function actionTimeline(file, {ranges, crop, duration}) {
  const height = Math.round(W * (crop ? crop.h / crop.w : 9 / 16) / 2) * 2;
  const filter = crop ? `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}` : '';
  const events = [];
  for (const [start, end] of ranges ?? [[0, duration]]) {
    let prev = null, open = null;
    const flush = () => { if (open) events.push(open); open = null; };
    await grayFrames(file, {fps: FPS, width: W, height, filter, start, duration: end - start}, (frame, i) => {
      const t = start + i / FPS;
      const old = prev; prev = Buffer.from(frame);
      if (!old) return;
      const {boxes, share} = changedBoxes(old, frame, W, height);
      if (share > .22) {
        const kind = translation(old, frame, W, height) ? 'scroll' : 'navigation';
        if (open && open.kind === kind && t - open.end <= .5) { open.end = t; return; }
        flush(); open = {kind, at: t, end: t, box: {x0: 0, y0: 0, x1: 1, y1: 1}}; return;
      }
      const real = boxes.filter((b) => b.n >= 2);
      if (!real.length) return;
      const big = real.reduce((a, b) => area(b) > area(a) ? b : a);
      // A modal/panel: one compact medium box.
      if (area(big) > .06 && area(big) < .7) {
        if (open && open.kind === 'dialog' && t - open.end <= .5) { open.end = t; open.box = union(open.box, big); return; }
        flush(); open = {kind: 'dialog', at: t, end: t, box: {...big}}; return;
      }
      const small = real.filter((b) => area(b) < .05).sort((a, b) => b.n - a.n)[0];
      if (!small) return;
      if (open && (open.kind === 'click' || open.kind === 'typing') && t - open.end <= .7 && near(open.box, small)) {
        open.end = t; open.box = union(open.box, small); open.updates++;
        if (open.updates >= 3 && open.end - open.at >= .5) open.kind = 'typing';
        return;
      }
      flush(); open = {kind: 'click', at: t, end: t, box: {x0: small.x0, y0: small.y0, x1: small.x1, y1: small.y1}, updates: 1};
    });
    flush();
  }
  // A "click" whose box grew wide like a text line is typing too; tiny lone flickers are dropped.
  // A click counts only if the screen responds (dialog, page, typing within 1.2 s) or the change persists;
  // otherwise it is pointer movement or a hover effect: kept as "pointer" (low importance, played fast).
  events.sort((a, b) => a.at - b.at);
  for (const e of events) {
    if (e.kind !== 'click') continue;
    const responded = events.some((o) => o !== e && o.kind !== 'click' && o.at > e.at && o.at - e.at <= 1.2);
    const persists = e.end - e.at > .3 && area(e.box) >= .002;
    if (!responded && !persists && !(e.updates >= 3 && (e.box.x1 - e.box.x0) > 2.5 * (e.box.y1 - e.box.y0))) e.kind = 'pointer';
  }
  // Only a newly opened dialog matters; later changes inside the same dialog are "updates".
  // Changes touching the very edge (taskbar, pointer at the border) are not actions.
  const iou = (a, b) => { const x = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), y = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)); return x * y / (area(a) + area(b) - x * y || 1); };
  let lastDialog = null;
  for (const e of events) {
    if (e.kind === 'dialog') {
      if (lastDialog && e.at - lastDialog.end <= 2.5 && (iou(e.box, lastDialog.box) > .25 || near(e.box, lastDialog.box, 0))) { e.kind = 'update'; lastDialog.end = e.end; }
      else lastDialog = e;
    } else if (e.kind === 'navigation') lastDialog = null;
    const cx = (e.box.x0 + e.box.x1) / 2, cy = (e.box.y0 + e.box.y1) / 2;
    if ((e.kind === 'click' || e.kind === 'pointer') && (cx < .025 || cx > .975 || cy > .965 || cy < .02)) e.kind = 'edge';
  }
  return events
    .filter((e) => e.kind !== 'edge')
    .map((e) => {
      const w = e.box.x1 - e.box.x0, h = e.box.y1 - e.box.y0;
      if (e.kind === 'click' && e.updates >= 3 && w > 2.5 * h) e.kind = 'typing';
      return e;
    })
    .filter((e) => !(e.kind === 'pointer' && e.updates === 1 && area(e.box) < .0004))
    .map(({updates, ...e}) => ({...e, at: +e.at.toFixed(2), end: +Math.max(e.end, e.at + .17).toFixed(2),
      box: Object.fromEntries(Object.entries(e.box).map(([k, v]) => [k, +Math.max(0, Math.min(1, v)).toFixed(4)])),
      importance: IMPORTANCE[e.kind]}));
}

// Words the presenter said around an action (meeting / narrated recordings): evidence for labels.
export function speechAround(words, at, before = 3, after = 2) {
  if (!words) return '';
  return words.filter((w) => w.start >= at - before && w.start <= at + after).map((w) => w.text).join(' ');
}
