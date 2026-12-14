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

// Kinetic words: every letter is its own span, so a word can act out its meaning (stretch, fall, sag, multiply…).
// Letters rest with a slight hand-made tilt and baseline jitter. Brand words colour each letter along the logo gradient.
const BRAND_STOPS = [[0x8C, 0xC1, 0x3F], [0x66, 0xC5, 0x7B], [0x31, 0xBC, 0x9D], [0x04, 0xB4, 0xBB]];
const TONE_COLOR = {ink: 'var(--ink)', problem: 'var(--problem)', muted: 'var(--grey)', teal: 'var(--teal-deep)'};
const brandAt = (p) => {
  const f = Math.max(0, Math.min(1, p)) * (BRAND_STOPS.length - 1), i = Math.min(BRAND_STOPS.length - 2, Math.floor(f)), k = f - i;
  return '#' + BRAND_STOPS[i].map((c, j) => Math.round(c + (BRAND_STOPS[i + 1][j] - c) * k).toString(16).padStart(2, '0')).join('');
};
export const seeded = (key) => { let s = 0; for (const c of String(key)) s = (s * 31 + c.charCodeAt(0)) % 233280; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); };
const letterColor = (el, i, n) => el.tone === 'brand' ? brandAt(n > 1 ? i / (n - 1) : .5) : TONE_COLOR[el.tone ?? ROLES[el.role]?.tone ?? 'ink'] ?? 'var(--ink)';
// Type scale: every role has one size, weight, tracking and default colour (brand.css .role-*), so the hierarchy of a
// story never depends on hand-picked sizes. Jitter (hand-made tilt) only for the expressive hero word, and subtle.
export const ROLES = {
  kicker: {size: 28, jitter: 0, gap: 22, tone: 'teal'},
  hero: {size: 150, jitter: .5, gap: 30},
  title: {size: 92, jitter: 0, gap: 28},
  lead: {size: 50, jitter: 0, gap: 26, lineHeight: 1.22},
  note: {size: 34, jitter: 0, gap: 20, tone: 'muted', lineHeight: 1.25},
};
const roleOf = (el) => ROLES[el.role] ?? {size: 140, jitter: 1, gap: 28};
const wordSize = (el) => num(el.size, roleOf(el).size);
// Estimated height for stacking (line-height 1, or the role's, times the wrapped lines).
function wordHeight(el) {
  const size = wordSize(el), lh = roleOf(el).lineHeight ?? 1.05;
  const lines = el.width ? Math.max(1, Math.ceil(String(el.text).length * size * .5 / el.width)) : 1;
  return size * lh * lines;
}
// The room an element takes (centre x/y, or left edge for left-aligned words), with a small margin.
const MAX_COPIES = 8;
function boxOf(el) {
  const word = el.type === 'word', size = word ? wordSize(el) : 0;
  const w = word ? Math.min(el.width ?? Infinity, String(el.text).length * size * .56) : num(el.width, 420);
  const h = word ? wordHeight(el) : num(el.height, 160);
  const x0 = num(el.x, 960) - (word && el.align === 'left' ? 0 : w / 2), y = num(el.y, 540);
  return {x0: x0 - 16, x1: x0 + w + 16, y0: y - h / 2 - 10, y1: y + h / 2 + 10};
}
function wordHtml(el) {
  const letters = [...String(el.text ?? '')];
  if (!letters.length) fail('A word needs text');
  const visible = letters.filter((c) => c !== ' ').length;
  let v = 0, html = '<span class="wd">';
  letters.forEach((c, i) => {
    // Words are groups that never break inside; real spaces between them let a lead line wrap.
    if (c === ' ') { html += '</span> <span class="wd">'; return; }
    const color = letterColor(el, v++, visible);
    html += '<span class="l" data-i="' + i + '" style="color:' + color + '">' + esc(c) + '</span>';
    if (el._stretch?.letter === i) for (let k = 0; k < el._stretch.count; k++)
      html += '<span class="l x" data-k="' + k + '" style="color:' + color + ';max-width:0">' + esc(c) + '</span>';
  });
  return html + '</span>';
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
    case 'word':
      return open((el.role ? 'role-' + el.role : '') + (el.align === 'left' ? ' align-left' : '') + (el.width ? ' wrap' : ''),
        (el.size ? ';font-size:' + el.size + 'px' : '') + (el.weight ? ';font-weight:' + el.weight : '')) + wordHtml(el) + '</div>';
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

  // Kinetic words: some behaviours need markup prepared in advance (extra letters to stretch, copies to multiply).
  const authored = (scene.elements ?? []).map((el) => ({...el}));
  // Text stacks: a word "under" another sits below it on the same alignment, separated by the role's gap, so a
  // kicker → hero → lead block keeps one rhythm without hand-placed y values.
  const byId = new Map(authored.map((el) => [el.id, el]));
  for (const el of authored) {
    if (!el.under) continue;
    const ref = byId.get(el.under);
    if (!ref || ref.type !== 'word' || ref.under === el.id) fail(id + ': "under" must name another word element (' + el.id + ')');
    if (ref.under && !Number.isFinite(ref._y)) fail(id + ': stack "' + ref.id + '" before "' + el.id + '"');
    const refY = Number.isFinite(ref._y) ? ref._y : num(ref.y, 540);
    el._y = refY + wordHeight(ref) / 2 + num(el.gap, roleOf(el).gap) + wordHeight(el) / 2;
    el.y = Math.round(el._y);
    el.x ??= ref.x;
    el.align ??= ref.align;
    el.layer ??= ref.layer;
  }
  const extra = [];
  for (const beat of scene.beats) for (const a of beat.actions ?? []) {
    if (a.do !== 'act') continue;
    const el = authored.find((e) => e.id === a.target);
    if (el?.type !== 'word') fail(id + ': act needs a word element (' + a.target + ')');
    if (a.style === 'stretch') {
      const letters = [...el.text];
      const letter = Number.isInteger(a.letter) ? a.letter : letters.findIndex((c, i) => i > 0 && /[aeiouy]/i.test(c));
      if (!(letter >= 0 && letter < letters.length)) fail(id + ': stretch needs a letter index in "' + el.text + '"');
      el._stretch = {letter, count: num(a.count, 4)};
    }
    if (a.style === 'multiply') {
      // A few small copies spread over an area (default: the safe area). Never on top of each other, of the original or
      // of what the same beat shows: fewer copies rather than a pile.
      const rand = seeded(el.id + 'copies'), n = Math.min(MAX_COPIES, num(a.count, 6)), size = wordSize(el);
      const scale = Math.min(.5, num(a.scale, .4));
      const area = {x0: 180, y0: 120, x1: 1740, y1: 940, ...(a.area ?? {})};
      const taken = [el, ...(beat.actions ?? []).map((b) => authored.find((e) => e.id === b.target)).filter((e) => e && e !== el)].map(boxOf);
      for (let k = 0, tries = 0; k < n && tries < 600; tries++) {
        const copy = {type: 'word', text: el.text, size: Math.round(size * scale * (.8 + rand() * .4)),
          x: Math.round(area.x0 + rand() * (area.x1 - area.x0)), y: Math.round(area.y0 + rand() * (area.y1 - area.y0))};
        const box = boxOf(copy);
        if (box.x0 < 40 || box.x1 > 1880 || taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue;
        taken.push(box);
        extra.push({...copy, id: el.id + '-copy' + k, tone: el.tone, jitter: 0, rotate: Math.round((rand() - .5) * 16), layer: el.layer, _copyOf: el.id});
        k++;
      }
    }
  }
  const letterState = new Map();
  const letterSel = (target, i) => sel(target) + ' .l[data-i="' + i + '"]';

  // Elements and their initial state.
  const worldHtml = [], screenHtml = [];
  for (const el of [...authored, ...extra]) {
    if (!el || typeof el.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(el.id)) fail(id + ': element ids must be lowercase words');
    if (elements.has(el.id)) fail(id + ': duplicate element "' + el.id + '"');
    elements.set(el.id, el);
    const html = elementHtml(el, id + '-' + el.id);
    (el.layer === 'screen' ? screenHtml : worldHtml).push(html);
    const s = {x: num(el.x, 960), y: num(el.y, 540), scale: num(el.scale, 1), rotation: num(el.rotate, 0),
      opacity: el.visible ? 1 : 0, scaleX: 1, gray: 0, glow: 0, value: num(el.value, 0), played: 0};
    state.set(el.id, s);
    const left = el.type === 'word' && el.align === 'left';
    const origin = el.type === 'waveform' || el.type === 'line' || el.origin === 'left' || left ? '0% 50%' : '50% 50%';
    ops.push({op: 'init', sel: sel(el.id), vars: {x: s.x, y: s.y, xPercent: left ? 0 : -50, yPercent: -50, scale: s.scale,
      rotation: s.rotation, opacity: s.opacity, transformOrigin: origin}});
    if (el.type === 'word') {
      // Resting pose of each letter: a little tilt and baseline jitter, like hand lettering.
      const rand = seeded(el.id), size = wordSize(el), jitter = num(el.jitter, roleOf(el).jitter);
      let w = 0;
      const rest = [...el.text].map((c, i) => ({i, w: c === ' ' ? w++ : w, space: c === ' ', x: 0, y: Math.round((rand() - .5) * size * .06 * jitter),
        rotation: Math.round((rand() - .5) * 8 * jitter * 10) / 10, scale: 1, opacity: 1}));
      letterState.set(el.id, {rest, now: rest.map((r) => ({...r})), size});
      for (const r of rest) if (!r.space && (r.y || r.rotation)) ops.push({op: 'init', sel: letterSel(el.id, r.i), vars: {y: r.y, rotation: r.rotation}});
    }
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
        subtitles.push({text: page, at: t, duration: Math.max(.4, end - t), emphasis: beat.voice.emphasis, mood: beat.voice.mood});
        t += share;
      }
    }
    if (Number.isFinite(beat.length)) length = beat.length;
    length = Math.ceil(length * FPS) / FPS;
    // clear: the previous beat leaves in one consistent move (words letter by letter, other elements lift away),
    // except the elements named in keep.
    const keep = new Set(beat.clear?.keep ?? []);
    const clearing = beat.clear ? [...elements.values()].filter((e) => !e._copyOf && !keep.has(e.id) && state.get(e.id).opacity > 0)
      .map((e, k) => ({at: num(beat.clear?.at, 0) + k * .03, do: 'exit', target: e.id, to: e.type === 'word' ? 'letters' : 'up', dur: .35})) : [];
    const actions = [...clearing, ...(beat.actions ?? [])].sort((a, b) => num(a.at, 0) - num(b.at, 0));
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
          // A multiplied word leaves with its copies.
          for (const c of elements.values()) {
            const cs = c._copyOf === target ? state.get(c.id) : null;
            if (!cs?.opacity) continue;
            tween(c.id, {opacity: cs.opacity, scale: cs.scale}, {opacity: 0, scale: cs.scale * .6}, at, num(action.dur, .4), ease ?? 'power2.in');
            cs.opacity = 0;
          }
          if (style === 'letters') {
            // A word leaves letter by letter (lifting and fading), then the element is hidden.
            const L = letterState.get(target);
            if (!L) fail(id + ': exit "letters" needs a word element');
            const d = num(action.dur, .35), live = L.now.filter((l) => !l.space && l.opacity > 0);
            live.forEach((l, k) => {
              const from = {x: l.x, y: l.y, rotation: l.rotation, scale: l.scale, opacity: l.opacity};
              l.y -= L.size * .3; l.opacity = 0;
              ops.push({op: 'fromTo', sel: letterSel(target, l.i), from, to: {...from, y: l.y, opacity: 0}, at: at + k * .015, dur: d, ease: ease ?? 'power2.in'});
            });
            tween(target, {opacity: s.opacity}, {opacity: 0}, at + d + live.length * .015, .01, 'none');
            s.opacity = 0;
            // Letters return to rest (invisible) so the word can enter again later.
            for (const l of L.now) Object.assign(l, L.rest[l.i], {opacity: 1});
            for (const l of L.now) if (!l.space) ops.push({op: 'fromTo', sel: letterSel(target, l.i), from: {y: L.rest[l.i].y - L.size * .3, opacity: 0},
              to: {x: 0, y: L.rest[l.i].y, rotation: L.rest[l.i].rotation, scale: 1, opacity: 1}, at: at + d + live.length * .015 + .02, dur: .01, ease: 'none'});
            break;
          }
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
        case 'act': {
          // A word acts out its meaning. Every letter tween carries explicit from/to values, so any frame can be sought.
          const L = letterState.get(target);
          const letters = L.now.filter((l) => !l.space);
          const rand = seeded(target + action.style + at.toFixed(2));
          const show = () => { if (s.opacity < 1) { tween(target, {opacity: s.opacity}, {opacity: 1}, at, .01, 'none'); s.opacity = 1; } };
          const go = (l, to, when, d, e) => {
            const from = {x: l.x, y: l.y, rotation: l.rotation, scale: l.scale, opacity: l.opacity};
            Object.assign(l, to);
            ops.push({op: 'fromTo', sel: letterSel(target, l.i), from, to: {x: l.x, y: l.y, rotation: l.rotation, scale: l.scale, opacity: l.opacity}, at: when, dur: d, ease: e});
          };
          const rest = (l) => L.rest[l.i];
          const style = action.style;
          show(); // every behaviour is something the viewer must see
          if (style === 'draw') {
            // Written letter by letter, each landing with a small overshoot.
            const step = num(action.dur, .08 * letters.length) / letters.length;
            for (const [k, l] of letters.entries()) {
              const r = rest(l);
              go(l, {x: 0, y: r.y + L.size * .25, rotation: r.rotation - 25, scale: .3, opacity: 0}, at, .01, 'none');
              go(l, {...r}, at + k * step, .32, ease ?? 'back.out(2.4)');
            }
          } else if (style === 'rise') {
            // The calm default: word by word, letters rise into place from under a soft mask of opacity.
            const stagger = num(action.stagger, .07);
            for (const l of letters) {
              const r = rest(l);
              go(l, {...r, y: r.y + L.size * .45, opacity: 0}, at, .01, 'none');
              go(l, {...r}, at + .01 + l.w * stagger + (l.i % 3) * .008, num(action.dur, .55), ease ?? 'power3.out');
            }
          } else if (style === 'assemble') {
            // Scattered letters fly together into the word.
            for (const [k, l] of letters.entries()) {
              const r = rest(l);
              go(l, {x: (rand() - .5) * 1400, y: (rand() - .5) * 700, rotation: (rand() - .5) * 360, scale: .6 + rand(), opacity: 0}, at, .01, 'none');
              go(l, {...r}, at + .01 + k * .03, num(action.dur, .9), ease ?? 'power3.out');
            }
          } else if (style === 'jumble') {
            // Each letter goes its own way: size, tilt, height.
            const amount = num(action.amount, 1);
            for (const l of letters) go(l, {y: rest(l).y + (rand() - .5) * L.size * .5 * amount, rotation: (rand() - .5) * 50 * amount,
              scale: 1 + (rand() - .4) * .7 * amount}, at + rand() * .12, num(action.dur, .45), ease ?? 'back.out(2)');
          } else if (style === 'settle') {
            for (const l of letters) go(l, {...rest(l)}, at, num(action.dur, .5), ease ?? 'power3.inOut');
          } else if (style === 'drop') {
            // One letter falls off the word (something missed, lost, forgotten).
            const i = Number.isInteger(action.letter) ? action.letter : letters.at(-1).i;
            const l = L.now[i];
            if (!l || l.space) fail(id + ': drop needs a letter index in the word');
            go(l, {y: l.y - L.size * .12, rotation: l.rotation - 8}, at, .18, 'power2.out');
            go(l, {y: 1100, rotation: 75 + rand() * 40, x: l.x + 60}, at + .18, num(action.dur, 1), ease ?? 'power2.in');
          } else if (style === 'sag') {
            // The word bends under its own weight.
            // A word with a line stacked under it may bend only into the gap between them.
            const below = authored.find((e) => e.under === target);
            const n = letters.length, amount = Math.min(num(action.amount, L.size * .35), below ? num(below.gap, roleOf(below).gap) * .6 : Infinity);
            for (const [k, l] of letters.entries()) go(l, {y: rest(l).y + amount * Math.sin(Math.PI * (k + .5) / n)},
              at + Math.abs(k - (n - 1) / 2) * .02, num(action.dur, .9), ease ?? 'bounce.out');
          } else if (style === 'wobble') {
            // Letters bob out of phase: doubt, a question, a search.
            const amp = num(action.amount, L.size * .12), cycles = num(action.cycles, 4), d = num(action.dur, 1.2) / (cycles + 1);
            for (const [k, l] of letters.entries()) {
              for (let c = 0; c < cycles; c++) go(l, {y: rest(l).y + amp * ((c + k) % 2 ? 1 : -1), rotation: rest(l).rotation + ((c + k) % 2 ? 6 : -6)}, at + c * d, d, 'sine.inOut');
              go(l, {y: rest(l).y, rotation: rest(l).rotation}, at + cycles * d, d, 'sine.out');
            }
          } else if (style === 'stretch') {
            // A vowel repeats and the word grows longer: "looooong", "slooow".
            const {count} = elements.get(target)._stretch;
            const step = num(action.dur, .9) / count;
            for (let k = 0; k < count; k++) ops.push({op: 'fromTo', sel: sel(target) + ' .x[data-k="' + k + '"]', from: {maxWidth: 0},
              to: {maxWidth: Math.round(L.size * .8)}, at: at + k * step, dur: step * 1.4, ease: ease ?? 'power2.out'});
          } else if (style === 'squeeze') {
            // The word is pressed narrow, then shivers: no room, no time.
            const k = num(action.amount, .55);
            tween(target, {scaleX: s.scaleX}, {scaleX: k}, at, num(action.dur, .5), ease ?? 'power3.in');
            s.scaleX = k;
            const x = s.x, seq = [10, -8, 6, -3, 0];
            seq.forEach((dx, i) => tween(target, {x: x + (i ? seq[i - 1] : 0)}, {x: x + dx}, at + num(action.dur, .5) + i * .05, .05, 'none'));
          } else if (style === 'multiply') {
            // Copies of the word pop up all over the screen: "hundreds of…".
            const copies = [...elements.values()].filter((e) => e._copyOf === target);
            const spread = num(action.dur, 1.1);
            copies.forEach((c, k) => {
              const cs = state.get(c.id);
              cs.opacity = .9;
              tween(c.id, {opacity: 0, scale: 0}, {opacity: .9, scale: cs.scale}, at + spread * k / copies.length, .35, 'back.out(2.2)');
            });
          } else fail(id + '/' + beatId + ': unknown act style "' + style + '" (rise, draw, assemble, jumble, settle, drop, sag, wobble, stretch, squeeze, multiply)');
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
      if (el && s.opacity > 0) el._shown = true;
    }
    cursor += length;
  }
  // Everything the scene declares must be seen: a word or card that never appears is a hole in the story.
  const hidden = authored.filter((e) => !e.visible && !elements.get(e.id)._shown);
  if (hidden.length) fail(id + ': never appears on screen: ' + hidden.map((e) => '"' + e.id + '"' + (e.text || e.title ? ' (' + (e.text ?? e.title) + ')' : '')).join(', ') +
    '. Give each an "enter" (or an "act" for a word), or remove it.');
  const lengthFrames = Math.round(cursor * FPS) - start;
  const html = '<section class="clip scene" id="' + id + '" data-start="' + (start / FPS).toFixed(6) + '" data-duration="' + (lengthFrames / FPS).toFixed(6) +
    '" data-track-index="0"><div class="world" id="' + id + '-world">' + worldHtml.join('') + '</div>' +
    '<div class="screen-layer" id="' + id + '-screen">' + screenHtml.join('') + '</div></section>';
  return {html, ops, voices, sfx, subtitles, length: lengthFrames, elements, state, camera};
}
