#!/usr/bin/env node
// Checks what the ULiT video workflow needs and explains in plain words what is missing.
//   node scripts/setup.mjs           check (doctor)
//   node scripts/setup.mjs --elevenlabs-key <key>   optional: store an ElevenLabs API key for this user (instead of the MCP connection)

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tools, hyperframes, dataDir } from './lib/tools.mjs';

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

// Narration is optional: captions-only videos need nothing more. A voice needs an ElevenLabs connection.
const {apiKey, saveKey, subscription} = await import('./lib/voice.mjs');
const keyArg = process.argv.indexOf('--elevenlabs-key');
if (keyArg >= 0 && process.argv[keyArg + 1]) { saveKey(process.argv[keyArg + 1]); ok('ElevenLabs API key saved in ' + join(dataDir, 'config.json')); }
const mcp = spawnSync('claude mcp list', {encoding: 'utf8', timeout: 60000, shell: true});
const line = (mcp.stdout ?? '').split('\n').find((l) => /elevenlabs/i.test(l));
if (line && /✓|connected/i.test(line) && !/needs auth|failed|✗/i.test(line)) ok('Voice (optional): Claude Code is connected to ElevenLabs');
else if (apiKey()) {
  try { const s = await subscription(); ok(`Voice (optional): ElevenLabs API key works (${s.tier}, ${s.limit - s.used} characters left this month)`); }
  catch (e) { info('Voice (optional): ' + e.message); }
} else info('Voice (optional): not connected; videos will use captions only. To add a voice: claude mcp add --scope user --transport http elevenlabs https://api.elevenlabs.io/v1/mcp, then /mcp to sign in.');

console.log(problems ? `\n${problems} thing(s) to fix before making videos.` : '\nReady. In Claude Code, ask: "Fix my demo video <path to the video>".');
process.exitCode = problems ? 1 : 0;
