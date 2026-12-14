// Narration with ElevenLabs (text-to-speech API). No local install: Node's fetch only.
// Key: ELEVENLABS_API_KEY, or ~/.ulit-video/config.json {"elevenlabsApiKey": "..."} written by `setup.mjs --elevenlabs-key`.
// The key is never written into a project, a plan or the repository.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from './tools.mjs';

const API = process.env.ELEVENLABS_API_BASE ?? 'https://api.elevenlabs.io';
export const DEFAULT_VOICE = 'onwK4e9ZLuTAKqWW03F9';   // "Daniel" (premade, British, used in the ULiT A2A film)
export const DEFAULT_MODEL = 'eleven_multilingual_v2';  // natural, English and French
const configFile = join(dataDir, 'config.json');

// State of the ElevenLabs connection from "claude mcp list" output. There can be several entries (the claude.ai
// connector, its marketplace copy, a manually added server): one connected entry is enough.
export function connectorState(listOutput) {
  const lines = String(listOutput ?? '').split('\n').filter((l) => /elevenlabs/i.test(l));
  if (!lines.length) return 'missing';
  return lines.some((l) => /✓|✔|connected/i.test(l) && !/needs auth|failed|✗|✘|fetch failed/i.test(l)) ? 'connected' : 'signin';
}
export const CONNECT_STEPS = [
  '1. In claude.ai, open Settings → Connectors and add ElevenLabs, using the same Claude account as Claude Code.',
  '2. Open Claude Code in a terminal (not the HyperFrames Desktop chat, which cannot sign in), type /mcp,',
  '   choose "claude.ai ElevenLabs" → Authenticate, and approve all the permissions in the browser.',
  '3. Come back and say "check the voice again". If two ElevenLabs entries show, one connected entry is enough.'].join('\n');

export function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  if (existsSync(configFile)) return JSON.parse(readFileSync(configFile, 'utf8')).elevenlabsApiKey ?? null;
  return null;
}

export function saveKey(key) {
  mkdirSync(dataDir, {recursive: true});
  const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {};
  config.elevenlabsApiKey = key.trim();
  writeFileSync(configFile, JSON.stringify(config, null, 2), {mode: 0o600});
}

const MISSING = 'No ElevenLabs API key. Create one at https://elevenlabs.io (Profile → API keys), then run once in a terminal: ' +
  'node "<plugin>/scripts/setup.mjs" --elevenlabs-key <your key>   (or set the ELEVENLABS_API_KEY environment variable).';

async function call(path, {method = 'GET', body, accept = 'application/json'} = {}) {
  const key = apiKey();
  if (!key) throw new Error(MISSING);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, {method, headers: {'xi-api-key': key, 'Content-Type': 'application/json', Accept: accept},
      body: body ? JSON.stringify(body) : undefined});
    if (res.ok) return res;
    const text = await res.text().catch(() => '');
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 1500 * attempt)); continue; }
    if (res.status === 401) throw new Error('ElevenLabs refused the API key (401). Check or replace it with setup.mjs --elevenlabs-key.');
    if (res.status === 402 || /quota/i.test(text)) throw new Error('ElevenLabs quota exceeded for this account (characters). Upgrade the plan or wait for the monthly reset.');
    throw new Error(`ElevenLabs error ${res.status}: ${text.slice(0, 300)}`);
  }
}

export async function subscription() {
  const r = await (await call('/v1/user/subscription')).json();
  return {tier: r.tier, used: r.character_count, limit: r.character_limit, resetsAt: r.next_character_count_reset_unix};
}

// A voice is an ElevenLabs voice id, or the name of a voice in the account's library ("Daniel", "Charlotte"...).
export async function resolveVoice(voice) {
  if (!voice) return DEFAULT_VOICE;
  if (/^[A-Za-z0-9]{20}$/.test(voice)) return voice;
  const {voices} = await (await call('/v1/voices')).json();
  const found = voices.find((v) => v.name.toLowerCase() === voice.toLowerCase()) ?? voices.find((v) => v.name.toLowerCase().startsWith(voice.toLowerCase()));
  if (!found) throw new Error(`No ElevenLabs voice named "${voice}". Available: ${voices.map((v) => v.name).slice(0, 25).join(', ')}`);
  return found.voice_id;
}

// Writes an MP3. previous/next lines help ElevenLabs keep a natural, continuous delivery across separate takes.
export async function synthesize(text, file, {voiceId = DEFAULT_VOICE, model = DEFAULT_MODEL, previous, next, settings} = {}) {
  const res = await call(`/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {method: 'POST', accept: 'audio/mpeg', body: {
    text, model_id: model, previous_text: previous || undefined, next_text: next || undefined,
    voice_settings: {stability: .5, similarity_boost: .75, style: .15, use_speaker_boost: true, ...settings},
  }});
  const audio = Buffer.from(await res.arrayBuffer());
  if (audio.length < 1000) throw new Error('ElevenLabs returned no audio for: ' + text.slice(0, 60));
  writeFileSync(file, audio);
  return file;
}
