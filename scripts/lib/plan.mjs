// The production plan: one Markdown document in <project>/storytelling/ that describes the whole video, generated from
// story.json (the plan data the builder uses), the cleanup and the focus layer. Every regeneration that changes the
// content keeps the previous version in storytelling/versions/. The user discusses this document; Claude edits story.json.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { compileScene } from '../story.mjs';
import { clock } from './vision.mjs';
import { loadFocus } from './focus.mjs';
import { storytellingDir, turnsSince, projectDir, generatedPlanCopy } from './workflow.mjs';

const ROLE_NAMES = {context: 'Business context', problem: 'The problem', stakes: 'Why it matters', solution: 'The solution', bridge: 'Into the demo'};
const words = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean).length;
const estimate = (text) => words(text) / 2.6 + .3;

function describeElement(el) {
  if (!el) return 'the scene';
  const label = el.text ?? el.title ?? el.name ?? el.label ?? el.id;
  const kind = {headline: 'headline', card: 'card', chip: 'label', bubble: 'speech bubble', avatar: 'person', stamp: 'stamp', counter: 'counter',
    waveform: 'waveform', playhead: 'playhead', dot: 'marker', icon: 'icon', line: 'line', logo: 'logo', rule: 'gradient rule', text: 'text'}[el.type] ?? el.type;
  return `${kind} "${label}"`;
}

function describeAction(a, els) {
  const el = els.get(a.target);
  const what = describeElement(el);
  switch (a.do) {
    case 'enter': return ({pop: `${what} pops in`, left: `${what} slides in from the left`, right: `${what} slides in from the right`, down: `${what} drops in`,
      rise: `${what} rises in`, fade: `${what} fades in`, grow: `${what} draws in`, stamp: `${what} stamps down`, words: `${what} appears word by word`})[a.from ?? 'rise'] ?? `${what} appears`;
    case 'exit': return `${what} leaves`;
    case 'move': return `${what} moves`;
    case 'camera': return a.scale && a.scale < 1 ? 'camera pulls back' : a.scale && a.scale > 1 ? 'camera pushes in' : 'camera pans';
    case 'count': return `${what} counts up to ${a.to}`;
    case 'type': return `${what} types out`;
    case 'text': return `${what} changes to "${a.text}"`;
    case 'pulse': return `${what} pulses`;
    case 'shake': return `${what} shakes`;
    case 'glow': return `${what} glows`;
    case 'dim': return `${what} fades back`;
    case 'freeze': return 'freeze-frame (record scratch)';
    case 'unfreeze': return 'action resumes';
    case 'fade': return a.target === 'world' ? 'the scene fades away' : `${what} fades`;
    case 'progress': return `${what} plays`;
    default: return null;
  }
}

function onScreenTexts(scene) {
  const els = new Map((scene.elements ?? []).map((e) => [e.id, e]));
  return {els, texts: (scene.elements ?? []).filter((e) => ['headline', 'chip', 'card', 'stamp', 'bubble', 'text', 'counter'].includes(e.type))
    .map((e) => e.text ?? e.title ?? e.label).filter(Boolean)};
}

function sceneSection(scene, {withRoles}) {
  const {els} = onScreenTexts(scene);
  return (scene.beats ?? []).map((b, i) => {
    // What appears or changes on screen in this beat (not what leaves).
    const shown = (b.actions ?? []).filter((a) => ['enter', 'text', 'count', 'type'].includes(a.do) && els.has(a.target));
    const texts = shown.map((a) => {
      const e = els.get(a.target);
      if (!['headline', 'chip', 'card', 'stamp', 'bubble', 'text', 'counter'].includes(e.type)) return null;
      if (a.do === 'text') return `**${a.text}**`;
      if (e.type === 'headline') return `**${e.text}**` + (e.accent ? ` (accent: *${e.accent}*)` : '');
      if (e.type === 'counter') return `${e.label} counter`;
      return e.text ?? e.title;
    }).filter(Boolean);
    const motion = (b.actions ?? []).map((a) => describeAction(a, els)).filter(Boolean);
    const sec = Math.max(b.min ?? 0, b.voice ? estimate(b.voice.text) + .6 : 0);
    return `### ${i + 1}. ${withRoles ? (ROLE_NAMES[b.role] ?? b.role ?? b.id) : (b.id ?? 'Beat ' + (i + 1))} · about ${Math.round(sec)} s\n\n` +
      (b.voice ? `- **Narration / caption:** "${b.voice.text}"\n` : '') +
      (texts.length ? `- **On screen:** ${[...new Set(texts)].join(' · ')}\n` : '') +
      (motion.length ? `- **Animation:** ${[...new Set(motion)].join('; ')}.\n` : '');
  }).join('\n');
}

// The time budget (phase 2): what the target duration means for each part, what is sped up or shortened, and — when
// the target is below what the demo needs — the honest minimum and the user's options. Nothing essential is cut.
function durationSection(fitted, draft, cleanup) {
  if (!fitted?.fit) return `## Duration\n\nNo target duration: the film keeps the natural length of its content (demo ${clock(cleanup.duration)}, every action at real speed).\n\n`;
  const f = fitted.fit, c = f.changes;
  const changes = [
    c.waiting > 1 && `waiting and mouse travel play up to ${c.waiting}× faster`,
    c.shortenedWaits && `${c.shortenedWaits} long wait(s) shortened to a glimpse (${clock(c.shortenedSeconds)} in total)`,
    c.actions > 1 && `clicks and page changes play up to ${c.actions}× faster`,
    c.typing > 1 && `typing plays up to ${c.typing}× faster (still readable)`,
  ].filter(Boolean);
  const total = f.opening + fitted.duration + f.ending;
  let md = `## Duration\n\n**Target: ${clock(f.target)}.** Budget: opening ${clock(f.opening)} + demo ${clock(Math.max(0, f.budget))} + ending ${clock(f.ending)}.\n\n` +
    `| | Demo |\n|---|---|\n| Cleaned demo (real speed) | ${clock(f.natural)} |\n| Planned demo | ${clock(fitted.duration)} |\n| Shortest possible without losing a step | ${clock(f.minimum)} |\n\n`;
  md += f.unchanged ? (f.natural < f.budget - 2 ? `The demo fits without any change. The film is ${clock(total)}, shorter than the target: nothing is padded.\n\n` : 'The demo fits without any change.\n\n')
    : `To fit: ${changes.join('; ')}. Every step and every action shown in the plan is kept${f.locked ? '; stretches where a step is explained keep the time their narration needs' : ''}.\n\n`;
  if (!f.fits) {
    const chapters = [...(draft.chapters ?? [])];
    md += `**The target cannot be reached without removing demo steps.** With every step kept, the shortest film is about ${clock(f.opening + f.minimum + f.ending)}. You decide:\n\n` +
      `1. Accept about ${clock(f.opening + f.minimum + f.ending)}.\n2. Shorten the opening (now ${clock(f.opening)}).\n` +
      (chapters.length > 1 ? `3. Leave out a chapter: ${chapters.map((ch) => '"' + ch.title + '"').join(', ')}.\n` : '') + '\n';
  }
  return md;
}

export function writePlan(job, draft, cleanup, fitted) {
  const dir = storytellingDir(job.dir);
  mkdirSync(join(dir, 'versions'), {recursive: true});
  const est = (s) => s && {...s, beats: s.beats.map((b) => b.voice ? {...b, voice: {text: b.voice.text}} : b)};
  const story = compileScene(est(draft.story), {id: 'story', start: 0, assetName: (x) => x});
  const outro = draft.outro ? compileScene(est(draft.outro), {id: 'outro', start: 0, assetName: (x) => x}) : {length: 0};
  const demoLength = fitted?.duration ?? cleanup.duration;
  const total = story.length / 30 + demoLength + outro.length / 30;
  const focus = loadFocus(job.dir);
  const chapters = [...(draft.chapters ?? [])].sort((a, b) => a.at - b.at);
  const steps = [...(draft.steps ?? [])].sort((a, b) => a.at - b.at);
  const narrated = job.narration === 'elevenlabs'; // a voice; "text" and "none" are read on screen
  const allLines = [...(draft.story?.beats ?? []).filter((b) => b.voice).map((b) => b.voice.text), ...steps.filter((s) => s.voice).map((s) => s.voice.text),
    ...(draft.outro?.beats ?? []).filter((b) => b.voice).map((b) => b.voice.text)];

  const demo = chapters.map((c, i) => {
    const next = chapters[i + 1]?.at ?? Infinity;
    const rows = steps.filter((s) => s.at >= c.at && s.at < next).map((s) => {
      const f = focus.steps.find((x) => x.label === s.label);
      const emphasis = !f ? 'not checked yet' : f.emphasis === 'zoom' ? 'camera zooms on the element' : f.emphasis === 'ring' ? 'ring around the element, camera still' : 'explanation only';
      return `| ${clock(s.at)} | **${s.label}**${s.why ? `<br>${s.why}` : ''} | ${s.voice ? '"' + s.voice.text + '"' : '—'} | ${emphasis}${f?.verified ? ' ✓' : ''} |`;
    });
    return `### Chapter ${i + 1}: ${c.title} (from ${clock(c.at)})\n\nChapter card "Part ${i + 1} of ${chapters.length} · ${c.title}", then:\n\n` +
      `| Time in demo | On-screen explanation | ${narrated ? 'Narration' : 'Caption'} | Emphasis |\n|---|---|---|---|\n` + rows.join('\n');
  }).join('\n\n');

  // Feedback rounds: the user's own messages since the plan was first written.
  const turns = turnsSince(projectDir(job.dir), job.planStartedAt) ?? [];
  const versions = readdirSync(join(dir, 'versions')).filter((f) => /^production-plan-v\d+\.md$/.test(f)).length;
  const body = `# Production plan: ${draft.title}

> Generated from the plan data (story.json). To change it, tell Claude what you want; Claude updates the plan and
> regenerates this document (earlier versions are kept in \`versions/\`). Reply **"approved"** when it is right.

## 1. Summary

**Scenario:** ${draft.scenario ?? '(missing)'}

${draft.concept ? `**Storytelling concept:** ${draft.concept}\n\n` : ''}${draft.audience ? `**Audience:** ${draft.audience}\n\n` : ''}| Part | Duration |
|---|---|
| Opening (story) | ${clock(story.length / 30)} |
| Product demo | ${clock(demoLength)} |
| Ending | ${clock(outro.length / 30)} |
| **Final video** | **${clock(total)}** |

**Narration:** ${narrated ? `voice (ElevenLabs "${draft.voice ?? 'Daniel'}"), about ${allLines.join(' ').length} characters` : job.narration === 'text' ? 'animated text (no voice): every line below appears as a kinetic caption; the key words in its "emphasis" carry its mood (tension, relief, neutral), and the opening shows its key words as animated typography' : 'captions only (no voice); every line below appears as an on-screen caption'}.
**Format:** 1920×1080, 30 fps, light ULiT / négoptim style.

${(draft.sensitive ?? []).length ? `**Check before sharing: visible in the recording and in the video**

${draft.sensitive.map((s) => '- ' + s).join('\n')}

Approving this plan accepts that these stay visible. To remove them, say so.

` : '**Check before sharing:** nothing sensitive was spotted on screen.\n\n'}${durationSection(fitted, draft, cleanup)}## 2. Opening: business context, problem, solution

${sceneSection(draft.story, {withRoles: true})}

## 3. Demo, chapter by chapter

The real recording (cleaned, ${clock(demoLength)}) in a framed screen. Explanations appear beside each action;
the camera stays wide unless a step needs a zoom (typing, small text).

${demo}

## 4. Ending

${draft.outro ? sceneSection(draft.outro, {withRoles: false}) : '(none)'}

## 5. Full ${narrated ? 'narration script' : 'caption script'}

${allLines.map((l, i) => `${i + 1}. ${l}`).join('\n')}

## 6. Visual style and effects

- Light ULiT backdrop (lime → teal tint, dot grid, faint « O » rings); Quicksand; headlines in ink with the key words in
  the logo gradient; white cards with a thin tint border.
- Opening animations as described per beat; sound effects: soft pops on entrances, whoosh on camera moves, pluck on cards,
  chime on the logo.
- Demo: numbered step callouts with a short "why", lime ring on the exact element, chapter cards, captions in the dark
  teal pill${narrated ? ' synchronised with the voice' : ''}.
- End card: logo, one sentence, gradient rule, held at least 3 seconds.

## 7. Feedback and versions

${versions ? `Earlier versions: ${versions} (in \`versions/\`).` : 'First version.'}
${turns.length ? turns.map((t) => `- ${t.at.slice(0, 16).replace('T', ' ')}: "${t.text.replace(/\s+/g, ' ').slice(0, 300)}"`).join('\n') : ''}
`;
  const file = join(dir, 'production-plan.md');
  const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
  let kept = versions;
  if (existsSync(file)) {
    const old = readFileSync(file, 'utf8');
    const strip = (s) => s.replace(/## 7\. Feedback and versions[\s\S]*$/, '');
    if (hash(strip(old)) !== hash(strip(body))) copyFileSync(file, join(dir, 'versions', `production-plan-v${++kept}.md`));
  }
  writeFileSync(file, body);
  writeFileSync(generatedPlanCopy(job.dir), body); // exact copy of what the plugin wrote: detects the user's own edits
  return {file, total, version: kept + 1};
}

export const USER_TEMPLATE = `# My storytelling for this video

Fill in what you want (short notes are fine); leave a section empty to let Claude propose it. When you are done, tell
Claude "my story is ready". Claude turns it into a production plan for your approval.

## Who will watch, and what should they remember?


## Business context (what process is this, in one or two sentences?)


## The problem (what is painful today?)


## Why it matters (deadline, cost, risk, time...)


## The solution (what does the product change?)


## The demo: parts and key moments to explain
1.
2.
3.

## Narration or captions you already want (optional)


## Ideas, tone, things to avoid
`;
