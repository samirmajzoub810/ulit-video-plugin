// Stage 1a: understand a recording of any length.
//  - where the product is on screen (crops away meeting chrome, camera tiles, letterboxing)
//  - when the product is actually shown (skips camera-only parts of a meeting recording)
//  - visual action candidates inside the product area (click, typing, scroll, navigation)
//  - optional transcript of the recording's own audio (local Parakeet/Whisper via HyperFrames)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ffmpeg, grayFrames, hyperframes, probe } from './tools.mjs';
import { actionDetector, brightRect, clock, percentile, spans } from './vision.mjs';
import { contactSheet, evenly } from './sheet.mjs';

export async function analyze(job, {transcript = true, log = console.log} = {}) {
  const source = job.source;
  const info = probe(source);
  log(`Video: ${clock(info.duration)} at ${info.width}×${info.height}.`);

  // Pass 1 (1 frame/s): find the light product rectangle in every frame.
  const W = 384, H = Math.round(384 * info.height / info.width / 2) * 2;
  const rects = [], grids = [];
  const GX = 24, GY = 14;
  await grayFrames(source, {fps: 1, width: W, height: H}, (frame) => {
    rects.push(brightRect(frame, W, H));
    // A coarse brightness map of the frame: the product's layout, used below to recognise it when dimmed.
    const g = new Float32Array(GX * GY), n = new Float32Array(GX * GY);
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const c = Math.min(GY - 1, Math.floor(y * GY / H)) * GX + Math.min(GX - 1, Math.floor(x * GX / W)); g[c] += frame[y * W + x]; n[c]++; }
    for (let c = 0; c < g.length; c++) g[c] /= n[c] || 1;
    grids.push(g);
  });
  const showing = rects.map((r) => !!r && r.area >= .18);
  let productSpans = spans(showing, 1, 25, 8);
  const good = rects.filter((r, i) => r && showing[i]);
  let region;
  if (!good.length) {
    region = {x: 0, y: 0, w: info.width, h: info.height, note: 'No light product area found (dark app?): the full frame is used.'};
    productSpans = [[0, info.duration]];
  } else {
    const k = info.width / W;
    const even = (v) => Math.max(0, Math.round(v / 2) * 2);
    // The product's outer extent that most frames agree on (dialogs with a dimmed backdrop shrink single frames).
    const x0 = percentile(good.map((r) => r.x0), .2) + 1, x1 = percentile(good.map((r) => r.x1), .8) - 1;
    const y0 = percentile(good.map((r) => r.y0), .2) + 1, y1 = percentile(good.map((r) => r.y1), .8) - 1;
    region = {x: even(x0 * k), y: even(y0 * k), w: even((x1 - x0) * k), h: even((y1 - y0) * k)};
    if (region.w > info.width * .96 && region.h > info.height * .9) region = {x: 0, y: 0, w: info.width, h: info.height};
    region.note = region.w === info.width ? 'The product fills the frame.' : 'Cropped to the product area (meeting chrome and camera tiles removed).';
  }
  // Dimmed product (a modal dialog's backdrop, a fade, a darker theme moment): not bright enough for the rectangle test,
  // but it keeps the product's layout. Frames whose brightness map inside the product area correlates with the product's
  // usual look count as showing it; a camera view, a desktop or another window has another layout.
  if (good.length) {
    const k = W / info.width;
    const cells = [];
    for (let c = 0; c < GX * GY; c++) {
      const cx = ((c % GX) + .5) * W / GX, cy = (Math.floor(c / GX) + .5) * H / GY;
      if (cx >= region.x * k && cx <= (region.x + region.w) * k && cy >= region.y * k && cy <= (region.y + region.h) * k) cells.push(c);
    }
    const shownIdx = showing.map((s, i) => s ? i : -1).filter((i) => i >= 0);
    const sample = shownIdx.filter((_, j) => j % Math.max(1, Math.floor(shownIdx.length / 300)) === 0);
    const ref = cells.map((c) => percentile(sample.map((i) => grids[i][c]), .5));
    const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
    const corr = (a, b) => { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0;
      for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
      return da && db ? n / Math.sqrt(da * db) : 0; };
    let recovered = 0;
    showing.forEach((s, i) => {
      if (s || !cells.length) return;
      const v = cells.map((c) => grids[i][c]);
      if (mean(v) >= mean(ref) * .3 && corr(v, ref) >= .55) { showing[i] = true; recovered++; }
    });
    if (recovered) { productSpans = spans(showing, 1, 25, 8); log(`Dimmed product moments (dialogs, fades): ${recovered} s recognised as product.`); }
  }
  const shown = productSpans.reduce((n, [a, b]) => n + b - a, 0);
  log(`Product on screen: ${productSpans.length} span(s), ${clock(shown)} in total. ${region.note}`);

  // Pass 2 (8 frames/s, product area only): action candidates.
  const aw = 192, ah = Math.max(54, Math.round(192 * region.h / region.w / 2) * 2);
  const detector = actionDetector(aw, ah, 8);
  const darkFlags = [];
  await grayFrames(source, {fps: 8, width: aw, height: ah, filter: `crop=${region.w}:${region.h}:${region.x}:${region.y}`}, (f, i) => {
    detector.push(f, i);
    let sum = 0;
    for (let p = 0; p < f.length; p += 7) sum += f[p];
    darkFlags.push(sum / Math.ceil(f.length / 7) < 40); // a blank, black or paused screen share
  });
  const dark = spans(darkFlags, 1 / 8, .3, .25).map(([a, b]) => [+(a - .15).toFixed(2), +(b + .15).toFixed(2)]);
  if (dark.length) log(`Blank or black moments: ${dark.length} (${clock(dark.reduce((n, [a, b]) => n + b - a, 0))}), excluded from the cleaned demo.`);
  const inside = (t) => productSpans.some(([a, b]) => t >= a && t <= b);
  const events = detector.result().filter((e) => inside(e.at));
  const kinds = events.reduce((m, e) => ({...m, [e.kind]: (m[e.kind] ?? 0) + 1}), {});
  log(`Actions found: ${events.length} (${Object.entries(kinds).map(([k, v]) => v + ' ' + k.replace('_candidate', '')).join(', ')}).`);

  // Optional transcript of the recording's own audio: meaning for long or meeting recordings.
  let words = null;
  const transcriptFile = join(job.dir, 'transcript.json');
  if (transcript && info.hasAudio) {
    if (!existsSync(transcriptFile)) {
      log('Transcribing the recording audio locally (this can take a few minutes for long videos)...');
      const audio = join(job.dir, 'audio.wav');
      if (!existsSync(audio)) ffmpeg(['-y', '-i', source, '-vn', '-ac', '1', '-ar', '16000', audio]);
      try {
        // Parakeet (multilingual, local) is far better than the English-only Whisper fallback: install it on first use.
        try {
          if (/parakeet[^\n]*not installed/i.test(hyperframes(['models', 'list']))) {
            log('First transcription on this computer: downloading the speech model (about 640 MB, once)...');
            hyperframes(['models', 'install', 'parakeet']);
          }
        } catch { log('The multilingual speech model could not be installed; using the default one.'); }
        hyperframes(['transcribe', audio, '-d', job.dir, '--json']);
      } catch (error) {
        log('Transcription was not available (' + String(error.message).split('\n')[0] + '). Continuing with visual analysis only.');
      }
    }
    words = loadWords(job.dir);
  }

  // A topic map per minute: what is said and how much happens, for choosing the story's workflow.
  const chapters = [];
  const step = info.duration > 900 ? 60 : info.duration > 240 ? 30 : 15;
  for (let t = 0; t < info.duration; t += step) {
    const text = words ? words.filter((w) => w.start >= t && w.start < t + step).map((w) => w.text).join(' ').replace(/\s+([,.!?])/g, '$1') : '';
    chapters.push({at: t, end: Math.min(info.duration, t + step), product: productSpans.some(([a, b]) => a < t + step && b > t),
      actions: events.filter((e) => e.at >= t && e.at < t + step).length, text});
  }
  const sheetTimes = evenly(productSpans, 24);
  contactSheet(source, sheetTimes, join(job.dir, 'overview-sheet.png'), {crop: region});

  const analysis = {source, probe: info, region, productSpans, dark, events, chapters, transcript: !!words};
  writeFileSync(join(job.dir, 'analysis.json'), JSON.stringify(analysis, null, 1));
  writeFileSync(join(job.dir, 'topics.md'), '# What happens in the recording\n\n' +
    `Length ${clock(info.duration)}. Product on screen: ${productSpans.map(([a, b]) => clock(a) + '–' + clock(b)).join(', ')}.\n` +
    `Contact sheet: overview-sheet.png (${sheetTimes.map(clock).join(', ')}).\n\n| Time | Product | Actions | Said |\n|---|---|---|---|\n` +
    chapters.map((c) => `| ${clock(c.at)} | ${c.product ? 'yes' : '—'} | ${c.actions} | ${c.text.slice(0, 600)} |`).join('\n') + '\n');
  return analysis;
}

// HyperFrames writes transcript.json (word list) into the project directory; accept the common shapes.
export function loadWords(dir) {
  const file = join(dir, 'transcript.json');
  if (!existsSync(file)) return null;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const list = Array.isArray(data) ? data : data.words ?? data.segments?.flatMap((s) => s.words ?? [s]) ?? [];
  return list.map((w) => ({start: Number(w.start ?? w.startTime ?? w.from ?? 0), end: Number(w.end ?? w.endTime ?? w.to ?? 0),
    text: String(w.text ?? w.word ?? '').trim()})).filter((w) => w.text);
}
