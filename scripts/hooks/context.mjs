// SessionStart: tell Claude where each video job of this project stands, so it continues at the right step.
import { input, out, safe, jobsIn } from './common.mjs';
import { STAGES } from '../lib/workflow.mjs';
// (stage texts with <recommended>/<length> are filled in by the prompt hook and by "status")
safe(async () => {
  const {cwd} = await input();
  const jobs = jobsIn(cwd);
  if (!jobs.length) return;
  const lines = jobs.map((j) => `- ${j.dir}: stage "${j.stage}"${STAGES[j.stage]?.waiting ? `, waiting for ${STAGES[j.stage].waiting}` : ''}. Next: ${STAGES[j.stage]?.next ?? 'run status'}`);
  out({hookSpecificOutput: {hookEventName: 'SessionStart', additionalContext:
    'ULiT video workflow (plugin ulit-tutorial, skill ulit-demo-to-video) is in progress in this project:\n' + lines.join('\n') +
    '\nFollow the skill. When the user\'s reply to what you presented means yes, in any wording or language, record it with "approve cleanup" or "approve story".'}});
});
