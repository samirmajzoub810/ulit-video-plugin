// Stop: when a deliverable waits for the user (cleaned demo, production plan) or a question is pending (who writes the
// story), Claude may not end its turn without having asked the user.
import { input, out, safe, jobsIn, lastAssistantText } from './common.mjs';
import { STAGES } from '../lib/workflow.mjs';
safe(async () => {
  const {stop_hook_active: again, transcript_path: transcript, cwd} = await input();
  if (again) return; // never loop
  for (const job of jobsIn(cwd)) {
    const st = STAGES[job.stage] ?? {};
    if (!st.review && !st.ask) continue;
    // While something waits for the user, every turn ends with a question that keeps them on track (once per turn).
    if (/\?\s*$|\?\s*\n|\?\*\*/.test(lastAssistantText(transcript))) continue; // asked the user
    return out({decision: 'block', reason: `ULiT video workflow: the job is waiting for ${st.waiting}. Answer what the user asked, then remind them in one sentence what is waiting for them and end with the question (${st.next})`});
  }
});
