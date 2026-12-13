#!/usr/bin/env node
// Checks what the ULiT video workflow needs and explains in plain words what is missing.
//   node scripts/setup.mjs           check (doctor)
//   node scripts/setup.mjs --voice   also check the ElevenLabs voice connection (only when the user wants a voice)
//   node scripts/setup.mjs --elevenlabs-key <key>   optional: store an ElevenLabs API key for this user (instead of the MCP connection)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { tools, hyperframes, dataDir, pluginRoot } from './lib/tools.mjs';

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
