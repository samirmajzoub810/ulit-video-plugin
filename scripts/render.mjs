// Native HyperFrames render of a generated project.
// Usage: node scripts/render.mjs <project-folder> <output.mp4> [--draft] [--start s] [--end s]
// FFmpeg and the HyperFrames CLI are found by lib/tools.mjs (HyperFrames Desktop's bundled copies first).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { tools } from './lib/tools.mjs';

const [project, output, ...rest] = process.argv.slice(2);
if (!project || !output) throw new Error('Usage: node scripts/render.mjs <project-folder> <output.mp4> [--draft] [--start s] [--end s]');
const {hyperframes, env} = tools();
const args = [...hyperframes.args, 'render', resolve(project), '-o', resolve(output), '-w', '1', '-q', rest.includes('--draft') ? 'draft' : 'delivery',
  '--video-frame-format', 'png', '--quiet'];
for (const flag of ['--start', '--end']) {
  const i = rest.indexOf(flag);
  if (i >= 0) args.push(flag, rest[i + 1]);
}
const result = spawnSync(hyperframes.command, args, {env, stdio: 'inherit', shell: hyperframes.command.endsWith('.cmd')});
process.exit(result.status ?? 1);
