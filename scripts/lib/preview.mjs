// Shows the job's latest video in HyperFrames Desktop's Preview, so a business user never has to look for files.
// Preview plays the project's main composition (<project>/index.html) and Desktop reloads it when the file changes.
// After the cleanup it becomes a simple player for cleaned.mp4; after production, the finished film itself (the built
// HyperFrames project, with its media read from ulit-job/project/), so it stays editable and Desktop's draw-and-ask works.
// The user's own index.html is kept once, in ulit-job/original-index.html, and "show original" puts it back.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { probe, pluginRoot } from './tools.mjs';

const MARK = '<!-- ulit-preview: written by the ULiT plugin; your own version is in ulit-job/original-index.html -->';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);

export const isOurs = (html) => html.includes('<!-- ulit-preview:');

function keepOriginal(entry, jobDir) {
  const backup = join(jobDir, 'original-index.html');
  if (existsSync(entry) && !existsSync(backup) && !isOurs(readFileSync(entry, 'utf8'))) copyFileSync(entry, backup);
}

// The cleaned demo as a one-clip composition (its own sound kept: the user reviews what was said too).
function cleanedComposition(jobDir) {
  const rel = basename(jobDir);
  const dir = join(jobDir, 'preview');
  mkdirSync(dir, {recursive: true});
  copyFileSync(join(pluginRoot, 'skills', 'ulit-hyperframes-production', 'assets', 'media', 'gsap.min.js'), join(dir, 'gsap.min.js'));
  const d = probe(join(jobDir, 'cleaned.mp4')).duration.toFixed(3);
  return `<!DOCTYPE html>
${MARK}
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=1920, height=1080">
<title>Cleaned demo (for review)</title>
<style>
  html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #f4f8f3; }
  #main { position: relative; width: 1920px; height: 1080px; }
  #cleaned { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
</style>
<script src="${rel}/preview/gsap.min.js"></script>
</head>
<body>
<div id="main" data-composition-id="main" data-start="0" data-duration="${d}" data-width="1920" data-height="1080">
  <video id="cleaned" class="clip" data-start="0" data-duration="${d}" data-media-start="0" data-track-index="0" data-has-audio="true" data-volume="1" playsinline src="${esc(rel)}/cleaned.mp4"></video>
</div>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({paused: true});
  tl.set({}, {}, ${d});
  window.__timelines.main = tl;
</script>
</body>
</html>
`;
}

// The finished film: the built project's composition, its relative media paths pointed into ulit-job/project/.
function finalComposition(jobDir) {
  const base = basename(jobDir) + '/project/';
  const html = readFileSync(join(jobDir, 'project', 'index.html'), 'utf8')
    .replace(/(\s(?:src|href)=")(assets\/)/g, `$1${base}$2`);
  return html.replace(/^<!doctype html>/i, (m) => m + '\n' + MARK);
}

// what: "cleaned" | "final" | "original". Returns the file written, or null when there was nothing to show.
export function showInPreview(jobDir, what) {
  const project = dirname(jobDir), entry = join(project, 'index.html');
  if (!existsSync(join(project, 'hyperframes.json')) && !existsSync(entry)) return null; // not a HyperFrames project
  if (what === 'original') {
    const backup = join(jobDir, 'original-index.html');
    if (!existsSync(backup)) return null;
    copyFileSync(backup, entry);
    return entry;
  }
  const html = what === 'final' ? (existsSync(join(jobDir, 'project', 'index.html')) ? finalComposition(jobDir) : null)
    : existsSync(join(jobDir, 'cleaned.mp4')) ? cleanedComposition(jobDir) : null;
  if (!html) return null;
  keepOriginal(entry, jobDir);
  writeFileSync(entry, html);
  return entry;
}
