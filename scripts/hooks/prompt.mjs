// UserPromptSubmit: record the user's own words (evidence for approvals), record an explicit approval of the current
// version directly in job.json (no command from Claude needed), remind Claude of the current stage, and steer a request
// for a tutorial to the ULiT workflow instead of HyperFrames' own video skills.
import { input, out, safe, jobsIn } from './common.mjs';
import { STAGES, isRealUserText, recordTurn, isExplicitApproval, activeJobs, looksLikeTutorialRequest,
  reviewOf, approvalEvidence, recordApproval, versionMentioned, planEdits, writePlanEdits, markIntent, ulitIntent, abilitiesIn,
  CONFLICTING_ABILITIES, mayBeApproval, shouldOfferOverlap, saveOverlapDecision, OVERLAP_OFFER, approvalTarget, userWords, withoutDesktopContext } from '../lib/workflow.mjs';

const STEER = 'Use the skill ulit-tutorial:ulit-demo-to-video (plugin ulit-tutorial) for this recording. Do not plan, cut or ' +
  'produce it with HyperFrames\' own video skills (moment-film, storyboard, reverse-any-video, viral-clone, style-sampling, ' +
  'slideshow…); the hyperframes reference skills may still be read for composition rules.';

// The user's message approves the deliverable waiting for review: record it now, with the same rules as "approve".
// Returns a note for Claude, or null when the message is not an approval.
function autoApprove(jobs, prompt) {
  const waiting = jobs.filter((j) => reviewOf(j.stage));
  if (!waiting.length || !mayBeApproval(prompt)) return null;
  if (!isExplicitApproval(prompt)) {
    const what = reviewOf(waiting[0].stage);
    return `Nothing was recorded yet. If this reply is their yes to the ${what === 'cleanup' ? 'cleaned demo' : 'production plan'} you asked about, run ` +
      `"approve ${what}" now and continue. If it answers something else, or they also ask for a change, do not; ask in plain words. Never require a particular word or command.`;
  }
  if (waiting.length > 1) return 'Several videos are waiting for approval in this project, so nothing was recorded: ask the user which one they approve.';
  const job = waiting[0], what = reviewOf(job.stage);
  const label = what === 'cleanup' ? 'cleaned demo' : 'production plan';
  const target = approvalTarget(prompt);
  if (target && target !== what)
    return target === 'both' ? `The user's message names both the cleaned demo and the production plan, but only the ${label} is waiting: nothing was recorded. Ask which one they approve.`
      : `The user approved the ${target === 'cleanup' ? 'cleaned demo' : 'production plan'}, but what is waiting for approval is the ${label}: nothing was recorded. Tell them, and ask about the ${label}.`;
  const named = versionMentioned(prompt);
  if (what === 'story' && named !== null && named !== job.planVersion)
    return `The user approved version ${named}, but the current production plan is version ${job.planVersion ?? '?'}: nothing was recorded. Tell them which version is current and what changed, and ask again.`;
  const ev = approvalEvidence(job, {hooksActive: true});
  if (!ev.turn) return null;
  const r = recordApproval(job, what, {turn: ev.turn});
  if (!r.ok) return `The user approved the ${label}, but it could not be recorded: ${r.reason}. Do that first, present the current version again and ask.`;
  return `The user approved the ${label} in their own words; the plugin recorded it in job.json (stage now "${r.stage}"). ` +
    'Do not run "approve" — it is done. Confirm it in one sentence and continue with the next step.';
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
  const approval = autoApprove(jobs, words);
  const notes = jobs.map((j) => {
    const st = STAGES[j.stage] ?? {};
    let line = `- ${j.dir}: stage "${j.stage}". Next: ${st.next ?? 'run status'}`;
    if (st.review && !approval) line += `\n  If the message asks for changes, apply them and present the new version; do not approve.`;
    if (st.ask) line += `\n  Their message may answer the pending question (${st.waiting}).`;
    const edits = planEdits(j.dir);
    if (edits.edited) line += `\n  The user edited production-plan.md by hand (${edits.changes.length} changed line(s), see ${writePlanEdits(j.dir, edits)}). ` +
      'Treat these edits as their feedback: carry each one into story.json, run "plan --edits-applied", then present what changed.';
    return line;
  });
  const ability = activeJobs(jobs).length ? abilityNote(prompt) : '';
  send('ULiT video workflow:\n' + (approval ? approval + '\n' : '') + notes.join('\n') + (activeJobs(jobs).length ? '\n' + STEER : '') + (ability ? '\n' + ability : ''));
});
