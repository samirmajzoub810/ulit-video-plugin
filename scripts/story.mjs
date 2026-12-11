// Compiles an authored storytelling scene (elements + beats of timed actions) into HyperFrames HTML
// and a list of absolute-time animation operations that the template replays on one seekable GSAP
// timeline. Nothing here knows any particular story: the elements are vocabulary, the plan is the story.

const FPS = 30;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fail = (message) => { throw new Error(message); };
const num = (value, fallback) => (Number.isFinite(value) ? value : fallback);

const ICONS = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4.5 5-6 8-6s6.5 1.5 8 6"/>',
  coffee: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/>',
};
const icon = (name, color = '#0d9aa5') => {
  if (!ICONS[name]) fail('Unknown icon "' + name + '". Use one of: ' + Object.keys(ICONS).join(', '));
  return '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:' + color + '">' + ICONS[name] + '</svg>';
};

// Accent: the phrase rendered in the logo gradient (GradientText). Words wrapped for the word rise.
function headlineHtml(text, accent) {
  const value = String(text ?? '').trim();
  if (!value) fail('A headline needs text');
  if (accent && !value.includes(accent)) fail('Headline accent "' + accent + '" must be a phrase from "' + value + '"');
  const start = accent ? value.indexOf(accent) : -1;
  const words = [];
  let index = 0;
  for (const word of value.split(/\s+/)) {
    const at = value.indexOf(word, index);
    index = at + word.length;
    const accented = start >= 0 && at >= start && at < start + accent.length;
    words.push('<span class="w"><span' + (accented ? ' class="accent"' : '') + '>' + esc(word) + '</span></span>');
  }
  return words.join(' ');
}

function waveformSvg(width, height, seed, played) {
  const step = 14, bar = 7, count = Math.max(4, Math.floor(width / step));
  let s = seed || 7;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  let bars = '';
  for (let i = 0; i < count; i++) {
    const envelope = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.21 + seed) * Math.cos(i * 0.047));
    const h = Math.max(8, height * (0.18 + 0.82 * rand()) * envelope);
    bars += '<rect x="' + (i * step + 3) + '" y="' + ((height - h) / 2).toFixed(1) + '" width="' + bar + '" height="' + h.toFixed(1) + '" rx="3.5"/>';
  }
  const fill = played ? 'url(#wg-' + seed + ')' : '#c5dbd6';
  const defs = played ? '<defs><linearGradient id="wg-' + seed + '" x1="0" x2="1"><stop offset="0" stop-color="#C9DA33"/><stop offset=".45" stop-color="#66C57B"/><stop offset="1" stop-color="#04B4BB"/></linearGradient></defs>' : '';
  return '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' + defs + '<g fill="' + fill + '">' + bars + '</g></svg>';
}

const formatValue = (value, format) => {
  if (format === 'clock') {
    const t = Math.max(0, Math.round(value));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0');
  }
  if (format === 'percent') return Math.round(value) + '%';
  return String(Math.round(value));
};

function elementHtml(el, domId) {
  const size = [];
  if (el.width) size.push('width:' + el.width + 'px');
  if (el.height) size.push('height:' + el.height + 'px');
  const tone = el.tone ? ' tone-' + el.tone : '';
  const open = (cls, extra = '') => '<div id="' + domId + '" class="el el-' + el.type + tone + (cls ? ' ' + cls : '') + '" style="' + size.join(';') + extra + '">';
  switch (el.type) {
    case 'headline':
      return open('headline' + (el.align === 'left' ? ' align-left' : '')) +
        (el.kicker ? '<p class="kicker' + (el.kickerTone ? ' tone-' + el.kickerTone : '') + '">' + esc(el.kicker) + '</p>' : '') +
        '<h1' + (el.size ? ' style="font-size:' + el.size + 'px"' : '') + '>' + headlineHtml(el.text, el.accent) + '</h1>' +
        (el.sub ? '<p class="sub">' + esc(el.sub) + '</p>' : '') + '</div>';
    case 'text':
      return open('') + esc(el.text) + '</div>';
    case 'card': {
      const rows = (el.rows ?? []).map((row) => '<div class="row' + (row.highlight ? ' hl' : '') + '">' +
        (row.t ? '<span class="t">' + esc(row.t) + '</span>' : '') + '<span>' + esc(row.text) + '</span></div>').join('');
      return open('') + '<div class="card-head">' + (el.icon ? '<div class="icon">' + icon(el.icon) + '</div>' : '') +
        '<div><div class="card-title">' + esc(el.title) + '</div>' + (el.meta !== undefined ? '<div class="card-meta">' + esc(el.meta) + '</div>' : '') + '</div></div>' +
        (rows ? '<div class="card-body">' + rows + '</div>' : '') + '</div>';
    }
    case 'bubble':
      return open('side-' + (el.side === 'right' ? 'right' : 'left')) + (el.author ? '<div class="bubble-author">' + esc(el.author) + '</div>' : '') +
        '<div class="bubble-text">' + esc(el.text) + '</div></div>';
    case 'avatar':
      return open('') + '<div class="avatar-ring"><div class="avatar-face">' + esc(el.initials ?? String(el.name ?? '?').slice(0, 1)) + '</div></div>' +
        (el.name ? '<div class="avatar-name">' + esc(el.name) + '</div>' : '') + '</div>';
    case 'chip':
      return open('') + (el.icon ? '<span style="width:30px;height:30px;display:inline-block">' + icon(el.icon, el.tone === 'problem' ? '#e0362f' : '#0d9aa5') + '</span>' : '') +
        (el.t ? '<span class="t">' + esc(el.t) + '</span>' : '') + '<span class="label">' + esc(el.text) + '</span></div>';
    case 'stamp':
      return open('') + esc(el.text) + '</div>';
    case 'counter':
      return open('') + (el.label ? '<div class="counter-label">' + esc(el.label) + '</div>' : '') +
        '<div class="counter-value">' + esc((el.prefix ?? '') + formatValue(num(el.value, 0), el.format) + (el.suffix ?? '')) + '</div></div>';
    case 'waveform': {
      const w = num(el.width, 800), h = num(el.height, 120), seed = num(el.seed, 7);
      return open('', ';width:' + w + 'px;height:' + h + 'px') + '<div class="bars">' + waveformSvg(w, h, seed, false) + '</div>' +
        '<div class="played">' + waveformSvg(w, h, seed, true) + '</div></div>';
    }
    case 'icon':
      return open('', ';width:' + num(el.size, 80) + 'px;height:' + num(el.size, 80) + 'px') + icon(el.name, el.color) + '</div>';
    case 'dot': case 'logo': case 'rule': case 'line':
      return open('') + '</div>';
    case 'playhead':
      return open('', ';height:' + num(el.height, 200) + 'px') + '</div>';
    default:
      return fail('Unknown element type "' + el.type + '" on ' + el.id);
  }
}

const DEFAULT_SFX_VOLUME = {pop: .32, whoosh: .22, scratch: .42, stamp: .38, click: .3, sparkle: .26, chime: .2, pluck: .22};

// Split narration into subtitle phrases (one idea per page, kit Subtitles behaviour).
export function phrases(text) {
  const out = [];
  for (const sentence of String(text).match(/[^.!?…]+[.!?…]+["')]*|[^.!?…]+$/g) ?? []) {
    const s = sentence.trim();
    if (!/[\p{L}\p{N}]/u.test(s)) continue;
    if (s.length <= 64) { out.push(s); continue; }
    const parts = s.split(/(?<=[,;:])\s+/);
    let current = '';
    for (const part of parts) {
      if (current && (current + ' ' + part).length > 64) { out.push(current); current = part; }
      else current = current ? current + ' ' + part : part;
    }
    if (current) out.push(current);
  }
  return out;
}

export function compileScene(scene, {id, start, assetName}) {
  if (!scene || !Array.isArray(scene.beats) || !scene.beats.length) fail(id + ' needs at least one beat');
  const elements = new Map();
  const state = new Map();
  const ops = [];
  const voices = [];
  const sfx = [];
  const subtitles = [];
  const sel = (target) => {
    if (target === 'world' || target === 'screen') return '#' + id + '-' + target;
    if (!elements.has(target)) fail(id + ': action targets unknown element "' + target + '"');
    return '#' + id + '-' + target;
  };
  // Glow is a box-shadow and grey is a filter only while used: CSS filters force HyperFrames' slow capture path.
  const filterOf = (s) => s.gray ? 'grayscale(' + s.gray + ')' : 'grayscale(0)';
  const glowOf = (s) => s.glow ? '0 0 0 6px rgba(201,218,51,.55), 0 0 ' + s.glow * 1.6 + 'px ' + s.glow / 2 + 'px rgba(102,197,123,.55)' : '0 0 0 0px rgba(201,218,51,0), 0 0 0px 0px rgba(102,197,123,0)';

  // Elements and their initial state.
  const worldHtml = [], screenHtml = [];
  for (const el of scene.elements ?? []) {
    if (!el || typeof el.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(el.id)) fail(id + ': element ids must be lowercase words');
    if (elements.has(el.id)) fail(id + ': duplicate element "' + el.id + '"');
    elements.set(el.id, el);
    const html = elementHtml(el, id + '-' + el.id);
    (el.layer === 'screen' ? screenHtml : worldHtml).push(html);
    const s = {x: num(el.x, 960), y: num(el.y, 540), scale: num(el.scale, 1), rotation: num(el.rotate, 0),
      opacity: el.visible ? 1 : 0, scaleX: 1, gray: 0, glow: 0, value: num(el.value, 0), played: 0};
    state.set(el.id, s);
    const origin = el.type === 'waveform' || el.type === 'line' || el.origin === 'left' ? '0% 50%' : '50% 50%';
    ops.push({op: 'init', sel: sel(el.id), vars: {x: s.x, y: s.y, xPercent: -50, yPercent: -50, scale: s.scale,
      rotation: s.rotation, opacity: s.opacity, transformOrigin: origin}});
  }
  const worldState = {opacity: 1, gray: 0, bright: 1};
  state.set('world', worldState);
  state.set('screen', {opacity: 1});
  const camera = {x: num(scene.camera?.x, 960), y: num(scene.camera?.y, 540), scale: num(scene.camera?.scale, 1)};
  ops.push({op: 'camera-init', scene: id, to: {...camera}});

  const tween = (target, from, to, at, dur, ease) => ops.push({op: 'fromTo', sel: sel(target), from, to, at, dur, ease});
  let cursor = start / FPS;
  for (const [beatIndex, beat] of scene.beats.entries()) {
    const beatId = beat.id ?? 'beat-' + (beatIndex + 1);
    const voiceAt = num(beat.voiceAt, .15);
    let length = num(beat.min, 1.5);
    if (beat.voice) {
      const {text, file, duration} = beat.voice;
      if (typeof text !== 'string' || !text.trim()) fail(id + '/' + beatId + ': voice needs text');
      if (file && !(duration > 0)) fail(id + '/' + beatId + ': voice needs its measured duration');
      const spoken = num(duration, text.split(/\s+/).length / 2.5);
      length = Math.max(length, voiceAt + spoken + num(beat.pad, .45));
      if (file) voices.push({file, name: assetName(id + '-' + beatId), at: cursor + voiceAt, duration: spoken, text});
      const pages = beat.subtitles ?? phrases(text);
      const total = pages.reduce((n, p) => n + p.length, 0);
      let t = cursor + voiceAt;
      for (const [i, page] of pages.entries()) {
        const share = spoken * page.length / total;
        const end = i === pages.length - 1 ? Math.min(cursor + length - .05, t + share + .35) : t + share;
        subtitles.push({text: page, at: t, duration: Math.max(.4, end - t)});
        t += share;
      }
    }
    if (Number.isFinite(beat.length)) length = beat.length;
    length = Math.ceil(length * FPS) / FPS;
    const actions = [...(beat.actions ?? [])].sort((a, b) => num(a.at, 0) - num(b.at, 0));
    for (const action of actions) {
      const at = cursor + num(action.at, 0);
      if (num(action.at, 0) > length) fail(id + '/' + beatId + ': action at ' + action.at + ' s is after the beat ends (' + length.toFixed(2) + ' s)');
      const dur = num(action.dur, .6);
      const ease = action.ease;
      if (action.sfx) sfx.push({name: action.sfx, at: at + num(action.sfxAt, 0), volume: num(action.volume, DEFAULT_SFX_VOLUME[action.sfx] ?? .25)});
      if (action.do === 'camera') {
        const to = {x: num(action.x, camera.x), y: num(action.y, camera.y), scale: num(action.scale, camera.scale)};
        ops.push({op: 'camera', scene: id, from: {...camera}, to, at, dur: num(action.dur, 1.2), ease: ease ?? 'power2.inOut'});
        Object.assign(camera, to);
        continue;
      }
      if (action.do === 'sfx') continue;
      const target = action.do === 'freeze' || action.do === 'unfreeze' ? 'world' : action.target;
      const s = state.get(target);
      if (!s) sel(target);
      const el = elements.get(target);
      const pose = () => ({x: s.x, y: s.y, scale: s.scale, rotation: s.rotation, opacity: s.opacity});
      switch (action.do) {
        case 'enter': {
          const style = action.from ?? 'rise';
          s.opacity = 1;
          const to = pose();
          const from = {...to, opacity: 0};
          let e = ease ?? 'power3.out', d = dur;
          if (style === 'rise') from.y = s.y + 40;
          else if (style === 'pop') { from.scale = s.scale * .55; e = ease ?? 'back.out(1.9)'; d = num(action.dur, .5); }
          else if (style === 'left') from.x = s.x - 320;
          else if (style === 'right') from.x = s.x + 320;
          else if (style === 'down') { from.y = s.y - 260; e = ease ?? 'back.out(1.4)'; }
          else if (style === 'stamp') { from.scale = s.scale * 2.4; e = ease ?? 'power4.in'; d = num(action.dur, .22); }
          else if (style === 'grow') { from.opacity = 1; tween(target, {scaleX: 0}, {scaleX: 1}, at, d, ease ?? 'power2.inOut'); }
          else if (style === 'words') {
            from.opacity = 1;
            ops.push({op: 'words', sel: sel(target), at, stagger: num(action.stagger, .11), dur: num(action.dur, .62)});
          } else if (style !== 'fade') fail(id + '/' + beatId + ': unknown enter style "' + style + '"');
          tween(target, from, to, at, style === 'words' ? .01 : d, e);
          if (style === 'stamp') {
            const x = s.x, seq = [14, -10, 6, 0];
            seq.forEach((dx, i) => tween(target, {x: x + (i ? seq[i - 1] : 0)}, {x: x + dx}, at + d + i * .05, .05, 'none'));
          }
          break;
        }
        case 'exit': {
          const style = action.to ?? 'fade';
          const from = pose();
          s.opacity = 0;
          const to = {...from, opacity: 0};
          if (style === 'fall') to.y = s.y + 60;
          else if (style === 'up') to.y = s.y - 60;
          else if (style === 'shrink') to.scale = s.scale * .6;
          else if (style === 'left') to.x = s.x - 320;
          else if (style === 'right') to.x = s.x + 320;
          else if (style !== 'fade') fail(id + '/' + beatId + ': unknown exit style "' + style + '"');
          tween(target, from, to, at, num(action.dur, .4), ease ?? 'power2.in');
          break;
        }
        case 'move': {
          if (target === 'world' || target === 'screen') fail('Use camera to move the world');
          const from = pose();
          if (Number.isFinite(action.x)) s.x = action.x;
          if (Number.isFinite(action.y)) s.y = action.y;
          if (Number.isFinite(action.scale)) s.scale = action.scale;
          if (Number.isFinite(action.rotate)) s.rotation = action.rotate;
          if (Number.isFinite(action.opacity)) s.opacity = action.opacity;
          tween(target, from, pose(), at, dur, ease ?? 'power3.inOut');
          break;
        }
        case 'shake': {
          const x = s.x;
          const amp = num(action.amount, 16);
          const seq = [amp, -amp * .8, amp * .55, -amp * .3, 0];
          seq.forEach((dx, i) => tween(target, {x: x + (i ? seq[i - 1] : 0)}, {x: x + dx}, at + i * .06, .06, 'sine.inOut'));
          break;
        }
        case 'pulse': {
          const k = s.scale;
          tween(target, {scale: k}, {scale: k * num(action.amount, 1.12)}, at, .16, 'power2.out');
          tween(target, {scale: k * num(action.amount, 1.12)}, {scale: k}, at + .16, .3, 'back.out(2)');
          break;
        }
        case 'dim': case 'undim': case 'glow': case 'unglow': {
          if (target === 'world' || target === 'screen') fail('Use freeze to grey the world');
          const glow = action.do === 'glow' || action.do === 'unglow';
          const before = glow ? {boxShadow: glowOf(s)} : {opacity: s.opacity, filter: filterOf(s)};
          if (action.do === 'dim') { s.gray = 1; s.opacity = num(action.opacity, .35); }
          if (action.do === 'undim') { s.gray = 0; s.opacity = 1; }
          if (action.do === 'glow') s.glow = num(action.amount, 26);
          if (action.do === 'unglow') s.glow = 0;
          tween(target, before, glow ? {boxShadow: glowOf(s)} : {opacity: s.opacity, filter: filterOf(s)}, at, num(action.dur, .45), ease ?? 'power2.out');
          break;
        }
        case 'freeze': case 'unfreeze': {
          const world = '#' + id + '-world';
          const before = 'grayscale(' + worldState.gray + ') brightness(' + worldState.bright + ')';
          worldState.gray = action.do === 'freeze' ? 1 : 0;
          worldState.bright = action.do === 'freeze' ? 1.04 : 1;
          ops.push({op: 'fromTo', sel: world, from: {filter: before}, to: {filter: 'grayscale(' + worldState.gray + ') brightness(' + worldState.bright + ')'},
            at, dur: num(action.dur, action.do === 'freeze' ? .08 : .4), ease: 'none'});
          if (action.do === 'freeze' && action.sfx === undefined) sfx.push({name: 'scratch', at, volume: DEFAULT_SFX_VOLUME.scratch});
          break;
        }
        case 'fade': {
          const from = {opacity: s.opacity};
          s.opacity = num(action.opacity, 0);
          tween(target, from, {opacity: s.opacity}, at, dur, ease ?? 'power2.inOut');
          break;
        }
        case 'count': {
          if (el?.type !== 'counter' && el?.type !== 'card') fail(id + ': count needs a counter or card element');
          ops.push({op: 'count', sel: sel(target) + (el.type === 'card' ? ' .card-meta' : ' .counter-value'), from: s.value, to: action.to,
            format: action.format ?? el.format, prefix: el.prefix ?? '', suffix: el.suffix ?? '', at, dur: num(action.dur, 1.2), ease: ease ?? 'power1.inOut'});
          s.value = action.to;
          break;
        }
        case 'type': {
          const part = el.type === 'bubble' ? ' .bubble-text' : el.type === 'chip' ? ' .label' : el.type === 'text' ? '' : fail(id + ': type works on bubble, chip or text');
          ops.push({op: 'type', sel: sel(target) + part, text: action.text ?? el.text, at, dur: num(action.dur, String(action.text ?? el.text).length * .035)});
          break;
        }
        case 'text': {
          const part = el.type === 'headline' ? ' h1' : el.type === 'chip' ? ' .label' : el.type === 'bubble' ? ' .bubble-text' : el.type === 'card' ? ' .card-title' : '';
          const html = el.type === 'headline' ? headlineHtml(action.text, action.accent) : esc(action.text);
          ops.push({op: 'swap', sel: sel(target) + part, html, at, dur: num(action.dur, .4)});
          break;
        }
        case 'progress': {
          if (el?.type !== 'waveform') fail(id + ': progress needs a waveform');
          const to = Math.max(0, Math.min(1, num(action.to, 1)));
          ops.push({op: 'fromTo', sel: sel(target) + ' .played', from: {clipPath: 'inset(0% ' + ((1 - s.played) * 100).toFixed(2) + '% 0% 0%)'},
            to: {clipPath: 'inset(0% ' + ((1 - to) * 100).toFixed(2) + '% 0% 0%)'}, at, dur, ease: ease ?? 'none'});
          s.played = to;
          break;
        }
        default:
          fail(id + '/' + beatId + ': unknown action "' + action.do + '"');
      }
    }
    cursor += length;
  }
  const lengthFrames = Math.round(cursor * FPS) - start;
  const html = '<section class="clip scene" id="' + id + '" data-start="' + (start / FPS).toFixed(6) + '" data-duration="' + (lengthFrames / FPS).toFixed(6) +
    '" data-track-index="0"><div class="world" id="' + id + '-world">' + worldHtml.join('') + '</div>' +
    '<div class="screen-layer" id="' + id + '-screen">' + screenHtml.join('') + '</div></section>';
  return {html, ops, voices, sfx, subtitles, length: lengthFrames, elements, state, camera};
}
