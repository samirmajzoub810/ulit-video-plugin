// Pixel heuristics shared by the analyser: where the product is on screen, and which visual changes look like actions.

// Largest run of indices where values[i] >= threshold (gaps up to `bridge` tolerated).
function longestRun(values, threshold, bridge = 2) {
  let best = null, start = -1, lastGood = -1;
  for (let i = 0; i <= values.length; i++) {
    const good = i < values.length && values[i] >= threshold;
    if (good) { if (start < 0) start = i; lastGood = i; }
    else if (start >= 0 && i - lastGood > bridge) {
      if (!best || lastGood - start > best[1] - best[0]) best = [start, lastGood];
      start = -1;
    }
  }
  if (start >= 0 && (!best || lastGood - start > best[1] - best[0])) best = [start, lastGood];
  return best;
}

// The product window is the large light rectangle; meeting chrome and camera tiles are dark or small.
export function brightRect(frame, width, height, level = 200) {
  const cols = new Float32Array(width), rows = new Float32Array(height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (frame[y * width + x] >= level) { cols[x]++; rows[y]++; }
  const xr = longestRun(Array.from(cols, (c) => c / height), .22);
  if (!xr) return null;
  const rowsIn = new Float32Array(height);
  for (let y = 0; y < height; y++) for (let x = xr[0]; x <= xr[1]; x++) if (frame[y * width + x] >= level) rowsIn[y]++;
  const yr = longestRun(Array.from(rowsIn, (r) => r / (xr[1] - xr[0] + 1)), .22);
  if (!yr) return null;
  const area = ((xr[1] - xr[0] + 1) * (yr[1] - yr[0] + 1)) / (width * height);
  return {x0: xr[0], x1: xr[1] + 1, y0: yr[0], y1: yr[1] + 1, area};
}

export const percentile = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
export const median = (values) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Merge boolean samples (one per `step` seconds) into spans, bridging gaps shorter than `bridge` seconds.
export function spans(flags, step, bridge, minLength) {
  const out = [];
  flags.forEach((on, i) => {
    if (!on) return;
    const t = i * step, last = out.at(-1);
    if (last && t - last[1] <= bridge) last[1] = t + step; else out.push([t, t + step]);
  });
  return out.filter(([a, b]) => b - a >= minLength);
}

// Port of the v0.2 visual action detector (frames at `fps`, width×height grayscale, already cropped to the product).
export function actionDetector(width, height, fps) {
  let previous = null;
  const candidates = [];
  const block = Math.max(6, Math.round(width / 16));
  return {
    push(frame, index) {
      const old = previous; previous = Buffer.from(frame);
      if (!old) return;
      const blocks = new Map();
      let count = 0;
      for (let i = 0; i < frame.length; i++) {
        if (Math.abs(old[i] - frame[i]) >= 30) {
          const key = Math.floor((i % width) / block) + ',' + Math.floor(Math.floor(i / width) / block);
          blocks.set(key, (blocks.get(key) ?? 0) + 1);
          count++;
        }
      }
      if (count < 17) return;
      const time = index / fps;
      const share = count / frame.length;
      if (share > .035) {
        const error = (shift) => {
          let sum = 0;
          for (let y = 12; y < height - 12; y += 4) for (let x = 0; x < width; x += 4) sum += Math.abs(old[(y + shift) * width + x] - frame[y * width + x]);
          return sum;
        };
        const baseline = error(0);
        const translated = Math.min(...[-12, -8, -4, -2, 2, 4, 8, 12].map(error));
        const kind = translated < baseline * .56 ? 'scroll' : 'navigation';
        const last = candidates.at(-1);
        if (last && last.kind === kind && time - last.end <= .45) last.end = time;
        else candidates.push({kind, at: time, end: time});
        return;
      }
      let peakKey = null, peak = 0;
      for (const [k, v] of blocks) if (v > peak) { peak = v; peakKey = k; }
      if (peak < 9 || peak / count < .24) return;
      const [bx, by] = peakKey.split(',').map(Number);
      const x = Math.min(1, (bx + .5) * block / width), y = Math.min(1, (by + .5) * block / height);
      if (y > .97 || y < .02) return;
      const last = candidates.at(-1) ?? {};
      if ('x' in last && time - last.end <= .5 && Math.abs(last.x - x) <= .07 && Math.abs(last.y - y) <= .12) {
        last.end = time; last.changes++;
        if (last.changes >= 3 && time - last.at >= .25) last.kind = 'typing';
      } else candidates.push({kind: 'click_candidate', at: time, end: time, x: +x.toFixed(3), y: +y.toFixed(3), changes: 1});
    },
    result: () => candidates.map((c) => ({...c, at: +c.at.toFixed(3), end: +c.end.toFixed(3)})),
  };
}

export const clock = (t) => {
  const s = Math.max(0, t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s - h * 3600 - m * 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + r.toFixed(1).padStart(4, '0');
};
export const parseClock = (text) => {
  const parts = String(text).trim().split(':').map(Number);
  if (parts.some((p) => !Number.isFinite(p))) throw new Error('Not a time: ' + text);
  return parts.reduce((total, p) => total * 60 + p, 0);
};
export const parseRange = (text) => {
  const [a, b] = String(text).split(/\s*(?:-|–|to)\s*/);
  const range = [parseClock(a), parseClock(b)];
  if (!(range[1] > range[0])) throw new Error('Range must be start-end, e.g. 12:30-14:05: ' + text);
  return range;
};
