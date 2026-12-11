// Focus stage: for every explained step, which UI element is meant, exactly where it is, and how to emphasise it.
//   proposal  → the nearest detected action gives a point and a moment; locate.mjs snaps it to the element's real edges
//   proof     → focus-N.png: the frame at that moment with a 10 % coordinate grid, the element box (green) and the point (red)
//   check     → Claude reads the sheets, corrects wrong points (`--set n=x,y`), then marks steps verified
//   emphasis  → zoom (typing, or element too small to read at normal size), ring (readable control), none
// The result (focus.json) is a technical layer: correcting it never changes the story the user approved.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { ffmpeg, probe } from './tools.mjs';
import { elementAt } from './locate.mjs';

const FONT = ['C:/Windows/Fonts/arial.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(existsSync);

export function loadFocus(dir) {
  const file = join(dir, 'focus.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {steps: []};
}

// Readable at normal size? Element height on the final 1600×900 frame (the recording fills the width).
function emphasisFor(kind, box, info) {
  if (!box) return 'none';
  const contentHeight = 1600 / (info.width / info.height);
  const heightOnScreen = (box.y1 - box.y0) * contentHeight;
  // Zoom only where it adds value: typing (the viewer must read what is entered) or text far too small to read.
  if (kind === 'typing') return 'zoom';
  return heightOnScreen < 12 ? 'zoom' : 'ring';
}

export function proposeFocus(job, steps, cleanup, {force = false} = {}) {
  const cleaned = join(job.dir, 'cleaned.mp4');
  const info = probe(cleaned);
  const previous = loadFocus(job.dir);
  const out = steps.map((st, i) => {
    const old = previous.steps.find((f) => f.label === st.label && Math.abs(f.stepAt - st.at) < 3);
    if (old && !force) return {...old, n: i + 1, stepAt: st.at};
    // The step's own moment: the nearest meaningful action (typing/click/dialog) within ±2 s.
    const near = cleanup.actions.filter((a) => a.importance >= 2 && Math.abs(a.at - st.at) <= 2)
      .sort((a, b) => Math.abs(a.at - st.at) - Math.abs(b.at - st.at))[0];
    const at = near ? near.at : st.at;
    // For a click the pointer is where the change starts; for typing, the first characters (start of the field).
    const point = near ? (near.kind === 'typing' ? {x: near.box.x0 + .01, y: (near.box.y0 + near.box.y1) / 2} : {x: (near.box.x0 + near.box.x1) / 2, y: (near.box.y0 + near.box.y1) / 2}) : null;
    const frameAt = Math.min(info.duration - .05, near?.kind === 'typing' ? near.end : at + .1);
    const box = point ? elementAt(cleaned, frameAt, point, info) : null;
    return {n: i + 1, label: st.label, stepAt: st.at, at: +at.toFixed(2), frameAt: +frameAt.toFixed(2), kind: near?.kind ?? 'none',
      point: point && {x: +point.x.toFixed(3), y: +point.y.toFixed(3)}, box, emphasis: st.focus ?? emphasisFor(near?.kind, box, info), verified: false};
  });
  return save(job, {video: {width: info.width, height: info.height}, steps: out});
}

export function setPoint(job, n, point, emphasis) {
  const focus = loadFocus(job.dir);
  const f = focus.steps.find((s) => s.n === n);
  if (!f) throw new Error('No step ' + n + ' in focus.json');
  const cleaned = join(job.dir, 'cleaned.mp4');
  if (point) { f.point = point; f.box = elementAt(cleaned, f.frameAt, point, focus.video); f.source = 'checked'; }
  if (emphasis) f.emphasis = emphasis;
  f.verified = false;
  return save(job, focus);
}

export function verify(job, list) {
  const focus = loadFocus(job.dir);
  for (const f of focus.steps) if (list === 'all' || list.includes(f.n)) f.verified = true;
  return save(job, focus);
}

function save(job, focus) {
  writeFileSync(join(job.dir, 'focus.json'), JSON.stringify(focus, null, 1));
  return focus;
}

// Proof sheets: 4 steps per image, each frame with a 10 % grid (labels 0–9), element box and point.
export function proofSheets(job, focus, {only} = {}) {
  const cleaned = join(job.dir, 'cleaned.mp4');
  const {width: W, height: H} = focus.video;
  const items = focus.steps.filter((f) => !only || only.includes(f.n));
  const dir = mkdtempSync(join(os.tmpdir(), 'ulit-proof-'));
  const files = [];
  try {
    items.forEach((f, i) => {
      const vf = [`drawgrid=w=iw/10:h=ih/10:t=1:c=red@0.45`];
      for (let k = 1; k < 10; k++) if (FONT) {
        vf.push(`drawtext=fontfile='${FONT.replace(':', '\\:')}':text='${k}':x=w*${k / 10}+3:y=3:fontsize=20:fontcolor=red`);
        vf.push(`drawtext=fontfile='${FONT.replace(':', '\\:')}':text='${k}':x=3:y=h*${k / 10}+3:fontsize=20:fontcolor=red`);
      }
      if (f.box) vf.push(`drawbox=x=${Math.round(f.box.x0 * W)}:y=${Math.round(f.box.y0 * H)}:w=${Math.round((f.box.x1 - f.box.x0) * W)}:h=${Math.round((f.box.y1 - f.box.y0) * H)}:color=lime@1:t=5`);
      if (f.point) vf.push(`drawbox=x=${Math.round(f.point.x * W) - 7}:y=${Math.round(f.point.y * H) - 7}:w=14:h=14:color=red@1:t=fill`);
      vf.push('scale=900:-2');
      const label = `${f.n}  ${f.label}  [${f.emphasis}${f.verified ? ', verified' : ''}]`.replace(/[:'%\\]/g, ' ');
      if (FONT) vf.push(`drawtext=fontfile='${FONT.replace(':', '\\:')}':text='${label}':x=8:y=h-34:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=6`);
      ffmpeg(['-y', '-ss', String(f.frameAt), '-i', cleaned, '-frames:v', '1', '-vf', vf.join(','), join(dir, String(i).padStart(3, '0') + '.png')]);
    });
    for (let s = 0; s < items.length; s += 4) {
      const name = `focus-${s / 4 + 1}.png`;
      ffmpeg(['-y', '-start_number', String(s), '-i', join(dir, '%03d.png'), '-vf', `tile=2x2:padding=6:color=white`, '-frames:v', '1', '-update', '1', join(job.dir, name)]);
      files.push(name);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
  return files;
}
