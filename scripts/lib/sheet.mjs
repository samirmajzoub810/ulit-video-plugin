// Contact sheets: one small image that shows many moments (cheap for an agent to look at, easy for a user to scan).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { ffmpeg } from './tools.mjs';
import { clock } from './vision.mjs';

const FONT = ['C:/Windows/Fonts/arial.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(existsSync);

export function contactSheet(file, times, out, {crop, columns = 6, tileWidth = 384, labels} = {}) {
  const dir = mkdtempSync(join(os.tmpdir(), 'ulit-sheet-'));
  try {
    times.forEach((t, i) => {
      const label = (labels?.[i] ?? clock(t)).replace(/:/g, '\\:');
      const filters = [crop ? `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}` : null, `scale=${tileWidth}:-2`,
        FONT ? `drawtext=fontfile='${FONT.replace(':', '\\:')}':text='${label}':x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=4` : null].filter(Boolean);
      ffmpeg(['-y', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', filters.join(','), join(dir, String(i).padStart(3, '0') + '.png')]);
    });
    const rows = Math.ceil(times.length / columns);
    ffmpeg(['-y', '-i', join(dir, '%03d.png'), '-vf', `tile=${columns}x${rows}:padding=4:color=white`, '-frames:v', '1', out]);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
  return out;
}

export function evenly(spans, count) {
  const total = spans.reduce((n, [a, b]) => n + (b - a), 0);
  const times = [];
  for (let i = 0; i < count; i++) {
    let target = (i + .5) * total / count;
    for (const [a, b] of spans) { if (target <= b - a) { times.push(a + target); break; } target -= b - a; }
  }
  return times;
}
