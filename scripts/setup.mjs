#!/usr/bin/env node
// Checks what the ULiT video workflow needs and explains in plain words what is missing.
//   node scripts/setup.mjs           check (doctor)
//   node scripts/setup.mjs --voice   also check the ElevenLabs voice connection (only when the user wants a voice)
//   node scripts/setup.mjs --hyperframes-overlap off|on   switch HyperFrames Desktop's overlapping plugins off (or back on)
//   node scripts/setup.mjs --elevenlabs-key <key>   optional: store an ElevenLabs API key for this user (instead of the MCP connection)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { tools, hyperframes, dataDir, pluginRoot } from './lib/tools.mjs';
import { OVERLAP_PLUGINS, overlapKey, saveOverlapDecision, overlapDecision } from './lib/workflow.mjs';

const ok = (m) => console.log('  ✓ ' + m), bad = (m) => { console.log('  ✗ ' + m); problems++; }, info = (m) => console.log('  · ' + m);
let problems = 0;

console.log('ULiT video plugin: checking this computer\n');
const [major] = process.versions.node.split('.').map(Number);
major >= 20 ? ok('Node.js ' + process.versions.node + ' (' + process.execPath + ')') : bad('Node.js 20 or newer is needed (found ' + process.versions.node + '). HyperFrames Desktop includes one.');

let t = null;
try { t = tools(); ok('FFmpeg: ' + t.ffmpeg); } catch (e) { bad(e.message); }
if (t) {
  try { ok('HyperFrames CLI ' + hyperframes(['--version']).trim() + ' (' + (t.hyperframes.args[0] ?? t.hyperframes.command) + ')'); }
  catch { bad('HyperFrames CLI not found. Install HyperFrames Desktop: https://hyperframes.studio/download'); }
}

// Narration is optional and chosen at the storytelling stop: the voice connection is checked only when asked for.
const {apiKey, saveKey, subscription} = await import('./lib/voice.mjs');
const keyArg = process.argv.indexOf('--elevenlabs-key');
if (keyArg >= 0 && process.argv[keyArg + 1]) { saveKey(process.argv[keyArg + 1]); ok('ElevenLabs API key saved in ' + join(dataDir, 'config.json')); }
const checkVoice = process.argv.includes('--voice') || keyArg >= 0;
if (!checkVoice) info('Voice (optional): not checked. Videos can use captions only; a voice is chosen later, at the storytelling step.');
const mcp = checkVoice ? spawnSync('claude mcp list', {encoding: 'utf8', timeout: 60000, shell: true}) : {stdout: ''};
if (checkVoice) {
  const line = (mcp.stdout ?? '').split('\n').find((l) => /elevenlabs/i.test(l));
  if (line && /✓|connected/i.test(line) && !/needs auth|failed|✗/i.test(line)) ok('Voice (optional): Claude Code is connected to ElevenLabs');
  else if (apiKey()) {
    try { const s = await subscription(); ok(`Voice (optional): ElevenLabs API key works (${s.tier}, ${s.limit - s.used} characters left this month)`); }
    catch (e) { info('Voice (optional): ' + e.message); }
  } else info('Voice (optional): not connected; videos will use captions only. To add a voice: claude mcp add --scope user --transport http elevenlabs https://api.elevenlabs.io/v1/mcp, then /mcp to sign in.');
}

// HyperFrames Desktop sees only plugins installed for the user (not for one project), and lists them under Skills.
const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
const enabled = readJson(join(config, 'settings.json')).enabledPlugins ?? {};
const userScope = Object.entries(enabled).some(([id, on]) => on && id.startsWith('ulit-tutorial@'));
if (userScope) ok('Plugin installed for your user: HyperFrames Desktop can use it (tick ulit-tutorial under Skills, once per project)');
else info('Plugin not installed for your user, so HyperFrames Desktop will not see it. To use it there: claude plugin install ulit-tutorial@ulit --scope user');

// HyperFrames Desktop plugins that duplicate or redirect our work (moment-film, workflow routing, clipper, voiceover,
// channel-style). Only on request: "enabledPlugins": {"<name>@inline": false} in the user's Claude Code settings, the
// one switch Desktop's Claude Code honours for its own plugins. Applies to every Desktop project using Claude Code.
const settingsFile = join(config, 'settings.json');
const overlapArg = process.argv.indexOf('--hyperframes-overlap');
const want = overlapArg >= 0 ? process.argv[overlapArg + 1] : null;
if (want !== null) {
  if (!['on', 'off', 'keep'].includes(want)) bad('Use --hyperframes-overlap off (switch the overlapping HyperFrames plugins off), on (back on) or keep (leave them, do not ask again).');
  else if (want === 'keep') { saveOverlapDecision('keep'); ok('HyperFrames plugins left as they are; the plugin will not ask again (setup --hyperframes-overlap off switches them off later).'); }
  else {
    let settings = {}, valid = true;
    if (existsSync(settingsFile)) { try { settings = JSON.parse(readFileSync(settingsFile, 'utf8')); } catch { valid = false; } }
    if (!valid) bad('Your Claude Code settings file is not valid JSON (' + settingsFile + '); nothing was changed.');
    else {
      const ep = {...(settings.enabledPlugins ?? {})};
      // Off: remember each entry's value before ULiT's first change (absent = null). On: put back exactly those values;
      // entries ULiT never changed are left as they are.
      const previous = {...(overlapDecision()?.previous ?? {})};
      let untouched = 0;
      for (const p of OVERLAP_PLUGINS) {
        const key = overlapKey(p.name);
        if (want === 'off') {
          if (!(key in previous)) previous[key] = key in ep ? ep[key] : null;
          ep[key] = false;
        } else if (key in previous) {
          if (previous[key] === null) delete ep[key]; else ep[key] = previous[key];
        } else untouched++;
      }
      if (untouched) info(`${untouched} entr${untouched > 1 ? 'ies were' : 'y was'} not changed by ULiT, so left as ${untouched > 1 ? 'they are' : 'it is'}.`);
      settings.enabledPlugins = ep;
      mkdirSync(config, {recursive: true});
      writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + '\n');
      saveOverlapDecision(want, {previous: want === 'off' ? previous : null});
      ok(`HyperFrames overlapping plugins switched ${want} (${OVERLAP_PLUGINS.length}) in ${settingsFile}. Effective from the next Desktop chat.`);
    }
  }
}
{
  const ep = readJson(settingsFile).enabledPlugins ?? {};
  const off = OVERLAP_PLUGINS.filter((p) => ep[overlapKey(p.name)] === false);
  if (off.length === OVERLAP_PLUGINS.length) ok('HyperFrames overlapping plugins are off (' + OVERLAP_PLUGINS.map((p) => p.name.replace('hyperframes-', '')).join(', ') + ')');
  else info(`HyperFrames overlapping plugins: ${OVERLAP_PLUGINS.length - off.length} of ${OVERLAP_PLUGINS.length} on (they can compete with ULiT in Desktop). To switch them off: setup --hyperframes-overlap off`);
}

// The /ulit-video shortcut: HyperFrames Desktop's / menu lists personal skills but not plugins.
const shortcut = join(config, 'skills', 'ulit-video', 'SKILL.md');
const source = readFileSync(join(pluginRoot, 'personal-skill', 'ulit-video', 'SKILL.md'), 'utf8');
const current = existsSync(shortcut) ? readFileSync(shortcut, 'utf8') : null;
if (current === source) ok('Shortcut /ulit-video for HyperFrames Desktop is installed');
else if (current !== null && !current.includes('installed-by: ulit-tutorial setup')) info('A different skill named ulit-video exists (' + shortcut + '); left unchanged');
else {
  try { mkdirSync(dirname(shortcut), {recursive: true}); writeFileSync(shortcut, source); ok('Shortcut /ulit-video for HyperFrames Desktop ' + (current ? 'updated' : 'installed') + ' (' + shortcut + ')'); }
  catch (e) { info('Shortcut /ulit-video not installed: ' + e.message); }
}

console.log(problems ? `\n${problems} thing(s) to fix before making videos.` : '\nReady. In Claude Code, ask: "Fix my demo video <path to the video>".');
process.exitCode = problems ? 1 : 0;
