// Finds the exact UI element around a point (button, field, radio/checkbox with its label, link) on one frame.
// Pixel changes tell *when* something happened; they do not tell *which element* was used. This module gets the
// element's real edges from the image itself, starting from a point (the detected action, or a point Claude chose
// when verifying the proof sheet).
import { ffmpeg, probe } from './tools.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';

export function grayFrame(file, at, width, height) {
  const dir = mkdtempSync(join(os.tmpdir(), 'ulit-frame-'));
  try {
    const out = join(dir, 'f.gray');
    ffmpeg(['-y', '-ss', String(Math.max(0, at)), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:${height},format=gray`, '-f', 'rawvideo', out]);
    return readFileSync(out);
  } finally { rmSync(dir, {recursive: true, force: true}); }
}

// Region of "the same surface" around the point: flood fill with a tolerance, so text inside a field or button
// does not stop it but the element's border or background change does.
function flood(g, w, h, px, py, tol) {
  const seen = new Uint8Array(w * h);
  // Seed colour: the most common light level near the point (ignores the text pixels under the pointer).
  const hist = new Uint32Array(256);
  for (let y = Math.max(0, py - 6); y <= Math.min(h - 1, py + 6); y++) for (let x = Math.max(0, px - 10); x <= Math.min(w - 1, px + 10); x++) hist[g[y * w + x]]++;
  let seed = 0; for (let v = 1; v < 256; v++) if (hist[v] > hist[seed]) seed = v;
  const stack = [];
  for (let y = Math.max(0, py - 6); y <= Math.min(h - 1, py + 6); y++) for (let x = Math.max(0, px - 10); x <= Math.min(w - 1, px + 10); x++) if (Math.abs(g[y * w + x] - seed) <= tol) { seen[y * w + x] = 1; stack.push(y * w + x); }
  let x0 = px, x1 = px, y0 = py, y1 = py, n = 0;
  const limit = w * h * .3;
  while (stack.length && n < limit) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0; n++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    for (const j of [i - 1, i + 1, i - w, i + w]) {
      if (j < 0 || j >= w * h || seen[j]) continue;
      if ((j % w === 0 && i % w === w - 1) || (i % w === 0 && j % w === w - 1)) continue;
      if (Math.abs(g[j] - seed) <= tol) { seen[j] = 1; stack.push(j); }
    }
  }
  return {x0, y0, x1: x1 + 1, y1: y1 + 1, n, seed, leaked: n >= limit};
}

// Connected text/ink near the point (labels, links): dark pixels dilated into words and lines.
function inkCluster(g, w, h, px, py, bg, radius = 260) {
  const x0 = Math.max(0, px - radius), x1 = Math.min(w, px + radius), y0 = Math.max(0, py - 40), y1 = Math.min(h, py + 40);
  const ink = (x, y) => Math.abs(g[y * w + x] - bg) > 55;
  const clusters = [];
  const seen = new Set();
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    if (!ink(x, y) || seen.has(y * w + x)) continue;
    const stack = [[x, y]]; seen.add(y * w + x);
    let a = x, b = x, c = y, d = y, n = 0;
    while (stack.length && n < 20000) {
      const [cx, cy] = stack.pop(); n++;
      a = Math.min(a, cx); b = Math.max(b, cx); c = Math.min(c, cy); d = Math.max(d, cy);
      for (let dy = -4; dy <= 4; dy += 2) for (let dx = -8; dx <= 8; dx += 2) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < x0 || ny < y0 || nx >= x1 || ny >= y1 || seen.has(ny * w + nx) || !ink(nx, ny)) continue;
        seen.add(ny * w + nx); stack.push([nx, ny]);
      }
    }
    if (d - c < 70) clusters.push({x0: a, x1: b + 1, y0: c, y1: d + 1, dist: Math.max(0, a - px, px - b) + Math.max(0, c - py, py - d) * 3});
  }
  let best = clusters.sort((p, q) => p.dist - q.dist)[0];
  if (!best || best.dist >= 120) return null;
  // Join the rest of the same line (a control and its label, words of one label) when the gap is small.
  for (let grew = true; grew;) {
    grew = false;
    for (const c of clusters) {
      if (c === best || c.used) continue;
      const overlap = Math.min(best.y1, c.y1) - Math.max(best.y0, c.y0);
      const gap = Math.max(c.x0 - best.x1, best.x0 - c.x1);
      if (overlap >= .5 * Math.min(best.y1 - best.y0, c.y1 - c.y0) && gap <= 40) {
        best = {...best, x0: Math.min(best.x0, c.x0), x1: Math.max(best.x1, c.x1), y0: Math.min(best.y0, c.y0), y1: Math.max(best.y1, c.y1)};
        c.used = true; grew = true;
      }
    }
  }
  return best;
}

// point: normalized {x, y} in the frame. Returns a normalized box around the element, or null.
export function elementAt(file, at, point, {width, height} = {}) {
  if (!width) { const p = probe(file); width = p.width; height = p.height; }
  const g = grayFrame(file, at, width, height);
  const px = Math.round(point.x * width), py = Math.round(point.y * height);
  let box = null;
  for (const tol of [10, 18]) {
    const r = flood(g, width, height, px, py, tol);
    const bw = r.x1 - r.x0, bh = r.y1 - r.y0;
    if (r.leaked || bw > width * .6 || bh > height * .35) continue; // the point is on the page background
    if (bw >= 14 && bh >= 10) { box = r; break; }
  }
  // Background = the most common shade around the point (a pointer on a radio's border must not count as background).
  const hist = new Uint32Array(256);
  for (let y = Math.max(0, py - 20); y <= Math.min(height - 1, py + 20); y++) for (let x = Math.max(0, px - 60); x <= Math.min(width - 1, px + 60); x++) hist[g[y * width + x]]++;
  let local = 0; for (let v = 1; v < 256; v++) if (hist[v] > hist[local]) local = v;
  const bg = box?.seed ?? local;
  // Small controls (radio, checkbox, icon) take their label; a background point takes the nearest text.
  if (!box || (box.x1 - box.x0) * (box.y1 - box.y0) < 1400) {
    const text = inkCluster(g, width, height, px, py, local);
    if (text) box = box ? {x0: Math.min(box.x0, text.x0), y0: Math.min(box.y0, text.y0), x1: Math.max(box.x1, text.x1), y1: Math.max(box.y1, text.y1)} : text;
  }
  if (!box) return null;
  const pad = 6;
  return {x0: +Math.max(0, (box.x0 - pad) / width).toFixed(4), y0: +Math.max(0, (box.y0 - pad) / height).toFixed(4),
    x1: +Math.min(1, (box.x1 + pad) / width).toFixed(4), y1: +Math.min(1, (box.y1 + pad) / height).toFixed(4)};
}
