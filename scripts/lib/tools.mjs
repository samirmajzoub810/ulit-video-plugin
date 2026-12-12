// Finds the external tools the workflow needs, in this order:
//   1. explicit environment variables (HYPERFRAMES_FFMPEG_PATH / HYPERFRAMES_FFPROBE_PATH / ULIT_HYPERFRAMES_CLI)
//   2. the tools bundled with HyperFrames Desktop (vendor/ffmpeg, its CLI)
//   3. a developer install inside the plugin (node_modules, .runtime, .tools)
//   4. PATH
// Business users only install HyperFrames Desktop + the plugin, so (2) must be enough.
import { existsSync, readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

export const pluginRoot = fileURLToPath(new URL('../..', import.meta.url));
// Per-user data that must survive plugin updates (optional ElevenLabs API key).
export const dataDir = process.env.ULIT_VIDEO_HOME ?? join(os.homedir(), '.ulit-video');
const exe = process.platform === 'win32' ? '.exe' : '';
const platform = process.platform + '-' + process.arch;

function desktopResources() {
  const roots = process.platform === 'win32'
    ? [join(process.env.LOCALAPPDATA ?? join(os.homedir(), 'AppData', 'Local'), 'Programs', 'HyperFrames', 'resources'),
       join(process.env.ProgramFiles ?? 'C:\\Program Files', 'HyperFrames', 'resources')]
    : process.platform === 'darwin'
      ? ['/Applications/HyperFrames.app/Contents/Resources', join(os.homedir(), 'Applications', 'HyperFrames.app', 'Contents', 'Resources')]
      : ['/opt/HyperFrames/resources', join(os.homedir(), '.local', 'share', 'HyperFrames', 'resources')];
  return roots.map((r) => join(r, 'app.asar.unpacked')).filter(existsSync);
}

function onPath(name) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const file = join(dir, name + exe);
    if (dir && existsSync(file)) return file;
  }
  return null;
}

function findFf(name) {
  const env = process.env[name === 'ffmpeg' ? 'HYPERFRAMES_FFMPEG_PATH' : 'HYPERFRAMES_FFPROBE_PATH'];
  const candidates = [env,
    ...desktopResources().map((r) => join(r, 'vendor', 'ffmpeg', platform, name + exe)),
    ...(() => { try { return readdirSync(join(pluginRoot, '.tools')).map((d) => join(pluginRoot, '.tools', d, 'bin', name + exe)); } catch { return []; } })(),
    onPath(name)];
  return candidates.find((f) => f && existsSync(f)) ?? null;
}

function findHyperframesCli() {
  const candidates = [process.env.ULIT_HYPERFRAMES_CLI,
    ...desktopResources().flatMap((r) => [join(r, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
      join(r, 'node_modules', '@hyperframes', 'cli', 'bin', 'hyperframes.mjs')]),
    join(pluginRoot, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
    join(pluginRoot, '.runtime', 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs')];
  const file = candidates.find((f) => f && existsSync(f));
  if (file) return {command: process.execPath, args: [file]};
  const global = onPath('hyperframes') ?? onPath('hyperframes.cmd');
  if (global) return {command: global, args: []};
  return {command: process.platform === 'win32' ? 'npx.cmd' : 'npx', args: ['--yes', 'hyperframes']};
}

let cached;
export function tools() {
  if (cached) return cached;
  const ffmpeg = findFf('ffmpeg'), ffprobe = findFf('ffprobe');
  if (!ffmpeg || !ffprobe) {
    throw new Error('FFmpeg was not found. Install HyperFrames Desktop (it includes FFmpeg) or set HYPERFRAMES_FFMPEG_PATH and HYPERFRAMES_FFPROBE_PATH.');
  }
  const env = {...process.env, HYPERFRAMES_FFMPEG_PATH: ffmpeg, HYPERFRAMES_FFPROBE_PATH: ffprobe,
    PATH: dirname(ffmpeg) + delimiter + (process.env.PATH ?? '')};
  cached = {ffmpeg, ffprobe, hyperframes: findHyperframesCli(), env};
  return cached;
}

export function run(command, args, {quiet = true, input} = {}) {
  const result = spawnSync(command, args, {env: tools().env, encoding: 'utf8', maxBuffer: 1 << 28, input,
    stdio: quiet ? ['pipe', 'pipe', 'pipe'] : 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed (' + result.status + '): ' + String(result.stderr ?? '').slice(-1500));
  return result.stdout ?? '';
}

export const ffmpeg = (args, options) => run(tools().ffmpeg, ['-hide_banner', '-v', 'error', ...args], options);
export const hyperframes = (args, options) => { const h = tools().hyperframes; return run(h.command, [...h.args, ...args], options); };

export function probe(file) {
  const out = JSON.parse(run(tools().ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate',
    '-of', 'json', file]));
  const video = out.streams.find((s) => s.codec_type === 'video');
  if (!video) {
    if (out.streams.some((s) => s.codec_type === 'audio')) return {duration: Number(out.format.duration), hasAudio: true, audioOnly: true};
    throw new Error('No video stream in ' + file);
  }
  const [n, d] = video.r_frame_rate.split('/').map(Number);
  return {duration: Number(out.format.duration), width: video.width, height: video.height, fps: n / (d || 1), codec: video.codec_name,
    hasAudio: out.streams.some((s) => s.codec_type === 'audio')};
}

// Streams raw grayscale frames (width × height bytes each) from FFmpeg to a callback.
export function grayFrames(file, {fps, width, height, filter = '', start, duration}, onFrame) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-v', 'error', ...(start !== undefined ? ['-ss', String(start)] : []), '-i', file,
      ...(duration !== undefined ? ['-t', String(duration)] : []), '-map', '0:v:0', '-an',
      '-vf', (filter ? filter + ',' : '') + 'fps=' + fps + ',scale=' + width + ':' + height + ':flags=area,format=gray', '-f', 'rawvideo', '-'];
    const child = spawn(tools().ffmpeg, args, {env: tools().env});
    const size = width * height;
    let buffer = Buffer.alloc(0), index = 0, error = '';
    child.stdout.on('data', (chunk) => {
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      while (buffer.length >= size) {
        onFrame(buffer.subarray(0, size), index++);
        buffer = buffer.subarray(size);
      }
    });
    child.stderr.on('data', (c) => { error += c; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(index) : reject(new Error('FFmpeg could not read the video: ' + error.slice(-800))));
  });
}
