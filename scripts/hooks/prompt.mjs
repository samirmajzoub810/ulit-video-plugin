// UserPromptSubmit: record the user's own words (evidence for approvals), remind Claude of the current stage, and steer
// a request for a tutorial to the ULiT workflow instead of HyperFrames' own video skills.
import { input, out, safe, jobsIn } from './common.mjs';
import { STAGES, isRealUserText, recordTurn, looksLikeApproval, activeJobs, looksLikeTutorialRequest } from '../lib/workflow.mjs';

const STEER = 'Use the skill ulit-tutorial:ulit-demo-to-video (plugin ulit-tutorial) for this recording. Do not plan, cut or ' +
  'produce it with HyperFrames\' own video skills (moment-film, storyboard, reverse-any-video, viral-clone, style-sampling, ' +
  'slideshow…); the hyperframes reference skills may still be read for composition rules.';

safe(async () => {
  const {prompt, cwd} = await input();
  if (!isRealUserText(prompt)) return;
  const jobs = jobsIn(cwd);
  if (!jobs.length) {
    // No job yet: only a request to turn a recording of this project into a tutorial gets the steering.
    if (looksLikeTutorialRequest(prompt, cwd)) out({hookSpecificOutput: {hookEventName: 'UserPromptSubmit', additionalContext:
      'ULiT video plugin: this reads as a request to turn a recorded product demo into a ULiT tutorial video. ' + STEER +
      ' If the user clearly wants a different kind of video, ask them first.'}});
    return;
  }
  recordTurn(cwd, prompt);
  const notes = jobs.map((j) => {
    const st = STAGES[j.stage] ?? {};
    let line = `- ${j.dir}: stage "${j.stage}". Next: ${st.next ?? 'run status'}`;
    if (st.review && looksLikeApproval(prompt)) line += `\n  The user's message reads as approval of the ${st.review === 'cleanup' ? 'cleaned demo' : 'production plan'}: run "approve ${st.review}".`;
    else if (st.review) line += `\n  If the message asks for changes, apply them and present the new version; do not approve.`;
    if (st.ask) line += `\n  Their message may answer the pending question (${st.waiting}).`;
    return line;
  });
  out({hookSpecificOutput: {hookEventName: 'UserPromptSubmit', additionalContext: 'ULiT video workflow:\n' + notes.join('\n') +
    (activeJobs(jobs).length ? '\n' + STEER : '')}});
});
