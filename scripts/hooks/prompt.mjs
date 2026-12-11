// UserPromptSubmit: record the user's own words (evidence for approvals) and remind Claude of the current stage.
import { input, out, safe, jobsIn } from './common.mjs';
import { STAGES, isRealUserText, recordTurn, looksLikeApproval } from '../lib/workflow.mjs';
safe(async () => {
  const {prompt, cwd} = await input();
  const jobs = jobsIn(cwd);
  if (!jobs.length || !isRealUserText(prompt)) return;
  recordTurn(cwd, prompt);
  const notes = jobs.map((j) => {
    const st = STAGES[j.stage] ?? {};
    let line = `- ${j.dir}: stage "${j.stage}". Next: ${st.next ?? 'run status'}`;
    if (st.review && looksLikeApproval(prompt)) line += `\n  The user's message reads as approval of the ${st.review === 'cleanup' ? 'cleaned demo' : 'production plan'}: run "approve ${st.review}".`;
    else if (st.review) line += `\n  If the message asks for changes, apply them and present the new version; do not approve.`;
    if (st.ask) line += `\n  Their message may answer the pending question (${st.waiting}).`;
    return line;
  });
  out({hookSpecificOutput: {hookEventName: 'UserPromptSubmit', additionalContext: 'ULiT video workflow:\n' + notes.join('\n')}});
});
