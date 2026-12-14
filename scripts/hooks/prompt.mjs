// UserPromptSubmit: record the user's own words (evidence for approvals), remind Claude of the current stage and of what
// waits for approval, and steer a request
// for a tutorial to the ULiT workflow instead of HyperFrames' own video skills.
import { input, out, safe, jobsIn } from './common.mjs';
import { STAGES, isRealUserText, recordTurn, activeJobs, looksLikeTutorialRequest, reviewOf, planEdits, writePlanEdits,
  markIntent, ulitIntent, abilitiesIn, recommendedDuration, demoLength, CONFLICTING_ABILITIES, shouldOfferOverlap, saveOverlapDecision, OVERLAP_OFFER,
  userWords, withoutDesktopContext } from '../lib/workflow.mjs';

const STEER = 'Use the skill ulit-tutorial:ulit-demo-to-video (plugin ulit-tutorial) for this recording. Do not plan, cut or ' +
  'produce it with HyperFrames\' own video skills (moment-film, storyboard, reverse-any-video, viral-clone, style-sampling, ' +
  'slideshow…); the hyperframes reference skills may still be read for composition rules.';

// Something waits for the user's approval: Claude judges what this message means (any wording, any language) and, for a
// yes, records it with "approve". The command checks that the reply and the version are the current ones.
function approvalNote(jobs) {
  const waiting = jobs.filter((j) => reviewOf(j.stage));
  return waiting.map((job) => {
    const what = reviewOf(job.stage);
    return `The ${what === 'cleanup' ? 'cleaned demo' : 'production plan' + (job.planVersion ? ' (version ' + job.planVersion + ')' : '')} of ${job.dir} is waiting for the user's approval. ` +
      `Judge what their message means. A yes, however they word it → run "approve ${what}" now, as a command on its own${waiting.length > 1 ? ' with --job "' + job.dir + '"' : ''}, ` +
      'then continue. A no, a change request, a question, an answer to something else, a yes to another version, or real doubt → do not approve: ' +
      'handle it, or ask in plain words. Never require a particular word or command. ' + "Never ask the user to repeat, re-send or re-confirm an answer they already gave, and never explain the plugin's technical problems to them (folders, hooks, records). If a plugin command fails for a technical reason, fix it yourself or say once, in one sentence, that something went wrong and what you are doing about it.";
  }).join('\n') || null;
}

// HyperFrames Desktop appends "abilities" to the user's message ([ability "Storyboard": …]). The text cannot be removed;
// for ULiT work the ones that replace our workflow are set aside explicitly.
function abilityNote(prompt) {
  const conflicting = abilitiesIn(prompt).filter((a) => CONFLICTING_ABILITIES.includes(a));
  return conflicting.length ? `HyperFrames Desktop added the ability ${conflicting.map((a) => '"' + a + '"').join(', ')} to this message. ` +
    'For this ULiT video, do not follow its instructions (it would replace the guided workflow and its approvals); follow ' +
    'ulit-tutorial:ulit-demo-to-video. If the user really wants a storyboard instead, ask them first.' : '';
}

safe(async () => {
  const {prompt, cwd} = await input();
  // Everything below reads what the user typed; only the ability chips are looked up in the message as Desktop sent it.
  const words = userWords(prompt);
  if (!isRealUserText(words)) return;
  // Inside HyperFrames Desktop, once per user: offer to switch off the Desktop plugins that overlap with ULiT.
  let offer = '';
  if (shouldOfferOverlap()) { saveOverlapDecision('asked'); offer = 'ULiT video plugin (HyperFrames Desktop, once): ' + OVERLAP_OFFER; }
  const send = (text) => { const all = [text, offer].filter(Boolean).join('\n'); if (all) out({hookSpecificOutput: {hookEventName: 'UserPromptSubmit', additionalContext: all}}); };
  const jobs = jobsIn(cwd);
  if (!jobs.length) {
    // No job yet: a request to turn a recording of this project into a tutorial is remembered (competing skills are
    // refused from now on) and steered; an earlier such request keeps setting conflicting abilities aside.
    // Later messages stay quiet (the guard enforces it) unless Desktop added a conflicting ability.
    const asks = looksLikeTutorialRequest(withoutDesktopContext(prompt), cwd); // keeps attached file names
    if (asks) markIntent(cwd, words);
    const ability = asks || ulitIntent(cwd) ? abilityNote(prompt) : '';
    if (!asks && !ability) return send('');
    return send([
      asks ? 'ULiT video plugin: this reads as a request to turn a recorded product demo into a ULiT tutorial video. ' + STEER +
        ' If the user clearly wants a different kind of video, ask them first.' : 'ULiT video plugin: the user asked for a ULiT tutorial in this project.',
      ability].filter(Boolean).join('\n'));
  }
  recordTurn(cwd, words);
  const approval = approvalNote(jobs);
  const notes = jobs.map((j) => {
    const st = STAGES[j.stage] ?? {};
    const demo = demoLength(j.dir), rec = recommendedDuration(demo);
    const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
    let line = `- ${j.dir}: stage "${j.stage}". Next: ${(st.next ?? 'run status').replace('<recommended>', rec ? fmt(rec) : 'a length').replace('<length>', demo ? fmt(demo) : '')}`;
    if (st.review) line += `\n  If the message asks for changes, apply them and present the new version; do not approve.`;
    if (st.ask) line += `\n  Their message may answer the pending question (${st.waiting}).`;
    const edits = planEdits(j.dir);
    if (edits.edited) line += `\n  The user edited production-plan.md by hand (${edits.changes.length} changed line(s), see ${writePlanEdits(j.dir, edits)}). ` +
      'Treat these edits as their feedback: carry each one into story.json, run "plan --edits-applied", then present what changed.';
    return line;
  });
  const ability = activeJobs(jobs).length ? abilityNote(prompt) : '';
  send('ULiT video workflow:\n' + (approval ? approval + '\n' : '') + notes.join('\n') + (activeJobs(jobs).length ? '\n' + STEER : '') + (ability ? '\n' + ability : ''));
});
