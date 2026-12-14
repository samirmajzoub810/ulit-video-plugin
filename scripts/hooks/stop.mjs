// Stop: when a deliverable waits for the user (cleaned demo, production plan) or a question is pending (who writes the
// story), Claude may not end its turn without having asked the user.
import { input, out, safe, jobsIn, lastAssistantText } from './common.mjs';
import { STAGES } from '../lib/workflow.mjs';

// A question, or a request for a reply ("reply \"approved\", or tell me what to change"), near the end of the message.
const asksUser = (text) => /\?|(?<![\p{L}])(reply|tell me|let me know|send|répondez|réponds|dites[- ]moi|dis[- ]moi|envoyez)(?![\p{L}])/iu.test(String(text).trim().slice(-500));
safe(async () => {
  const {stop_hook_active: again, transcript_path: transcript, cwd} = await input();
  if (again) return; // never loop
  for (const job of jobsIn(cwd)) {
    const st = STAGES[job.stage] ?? {};
    if (!st.review && !st.ask) continue;
    // While something waits for the user, every turn ends with a question that keeps them on track (once per turn).
    if (asksUser(lastAssistantText(transcript))) continue;
    return out({decision: 'block', reason: `ULiT video workflow: the job is waiting for ${st.waiting}. Answer what the user asked, then remind them in one sentence what is waiting for them and end with the question (${st.next}). Do not ask again for anything the user already answered.`});
  }
});
