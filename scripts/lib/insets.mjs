// Fixed bands of a screen recording (browser tabs and address bar at the top, operating-system taskbar at the bottom).
// The camera keeps its zooms between them. A band boundary is a horizontal line that spans most of the width and is
// there in almost every frame, while the page between the boundaries changes.
import { spawnSync } from 'node:child_process';
import { tools } from './tools.mjs';

const TOP = .16, BOTTOM = .12; // how far from the edge a band may reach

// frames: gray buffers of width×height. Returns the content area as fractions {top, bottom} of the height.
export function contentInsets(frames, width, height) {
  if (frames.length < 2) return {top: 0, bottom: 1};
  const persistent = (y) => {
    let hits = 0;
    for (const f of frames) {
      let edge = 0;
      for (let x = 0; x < width; x++) if (Math.abs(f[y * width + x] - f[(y - 1) * width + x]) > 6) edge++;
      if (edge > width * .7) hits++;
    }
    return hits >= frames.length * .85;
  };
  let top = 0, bottom = 1;
  // Top: the lowest persistent line near the top. Bottom: the highest persistent line near the bottom.
  for (let y = Math.floor(height * TOP); y >= 2; y--) if (persistent(y)) { top = y / height; break; }
  for (let y = Math.ceil(height * (1 - BOTTOM)); y < height - 1; y++) if (persistent(y)) { bottom = y / height; break; }
  return {top: +top.toFixed(4), bottom: +bottom.toFixed(4)};
}

// crop: look only inside this area of the recording (the product region).
export function videoInsets(file, duration, {width = 640, height = 360, samples = 20, crop = null} = {}) {
  const inside = crop ? `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},` : '';
  const r = spawnSync(tools().ffmpeg, ['-v', 'error', '-i', file, '-vf', inside + `fps=${(samples / Math.max(1, duration)).toFixed(5)},scale=${width}:${height},format=gray`,
    '-f', 'rawvideo', '-'], {maxBuffer: width * height * (samples + 4)});
  if (r.status !== 0 || !r.stdout?.length) return {top: 0, bottom: 1};
  const size = width * height;
  const frames = Array.from({length: Math.floor(r.stdout.length / size)}, (_, i) => r.stdout.subarray(i * size, (i + 1) * size));
  return contentInsets(frames, width, height);
}
