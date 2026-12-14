// PreToolUse: keeps the workflow honest.
//  - "ulit.mjs approve" is denied unless the user replied after the deliverable was presented (what the reply means is
//    Claude's to judge). Then the user is asked to confirm in a dialog (where the permission mode shows dialogs). Inside
//    HyperFrames Desktop the reply is enough: its background runs have no dialogs, where "ask" means refusal. Only an
//    approve command that does nothing else is allowed there; a chained one goes through the normal permissions.
//  - Once the user asked for a ULiT tutorial (from the first message) or while a job is in progress, HyperFrames' own
//    whole-video skills (moment-film, storyboard…) may not take it over — neither as a skill nor by reading their files.
//  - While a job is in progress, edits to other files of the project (outside ulit-job/ and storytelling/) need the
//    user's confirmation: Desktop workflows must not change the project as a side effect.
//  - The job state, the evidence file and the generated production plan cannot be edited by hand.
//  - build.mjs / render.mjs / "hyperframes render" are not run directly on a job: production goes through "ulit.mjs produce".
//  - ElevenLabs generation tools wait for an approved production plan while a job is in progress.
import { basename, dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { input, out, safe, jobForCommand, jobsIn, lastUserMessage } from './common.mjs';
import { approvalEvidence, recordTurn, userWords, isRealUserText, projectDir, activeJobs, competingSkill, competingSkillFile, ulitIntent } from '../lib/workflow.mjs';

// A shell command changes protected job state only when, within one command segment, a protected file is the target
// of a redirect or the argument of a writing command. Reading it ("cat job.json 2>&1") or writing another file in the
// same line is fine.
const PROTECTED = String.raw`(?:job\.json|\.ulit[\\/][^\s"'|;&]*|plan-generated\.md)`;
function writesJobState(cmd) {
  for (const seg of String(cmd).split(/&&|\|\||[;|\n]/)) {
    if (!new RegExp(PROTECTED).test(seg)) continue;
    if (new RegExp(String.raw`(?:^|[^0-9&<])>>?\s*["']?[^\s"'|;&]*` + PROTECTED).test(seg)) return true; // > job.json (not 2>&1)
    if (new RegExp(String.raw`\b(?:rm|del|mv|cp|tee|truncate|Remove-Item|Set-Content|Out-File|Add-Content|Move-Item|Copy-Item|Clear-Content)\b[^|;&]*` + PROTECTED, 'i').test(seg)) return true;
    if (new RegExp(String.raw`\bsed\b[^|;&]*\s-i\b[^|;&]*` + PROTECTED).test(seg)) return true;
  }
  return false;
}
// "approve" alone (optionally after a "cd", with a --job): safe to allow without a prompt.
const ARG = String.raw`(?:"[^"$\`]*"|'[^']*'|[^\s;&|<>$\`"']+)`;
const APPROVE_ALONE = new RegExp(String.raw`^\s*(?:cd\s+${ARG}\s*(?:&&|;)\s*)?(?:(?:bash|node)\s+)?(?:"[^"\`;&|]*ulit(?:\.mjs)?"|[^\s;&|]*ulit(?:\.mjs)?)\s+approve\s+(?:cleanup|story)(?:\s+--[\w-]+(?:[ =]${ARG})?)*\s*(?:2>&1)?\s*$`);
const decide = (decision, reason) => out({hookSpecificOutput: {hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason}});
safe(async () => {
  const {tool_name: tool, tool_input: ti = {}, cwd, shellCwd = cwd, transcript_path: transcript} = await input();
  // Why HyperFrames' whole-video skills are refused here (null = they are not).
  const ulitBusy = () => {
    const job = activeJobs(jobsIn(cwd))[0];
    if (job) return `A ULiT tutorial video is in progress in this project (stage "${job.stage}")`;
    return ulitIntent(cwd) ? 'The user asked for a ULiT tutorial from their recording in this project' : null;
  };
  // ElevenLabs credits are spent only after the user approved the production plan of the video in progress.
  if (/^mcp__.*eleven.*(generate|text_to_speech|speech_to_speech|run_flow|compose|sound_effect)/i.test(tool)) {
    const job = activeJobs(jobsIn(cwd))[0];
    if (job && job.stage !== 'plan-approved') return decide('deny', `A ULiT video is in progress here (stage "${job.stage}") and its production plan is not approved: ` +
      'no audio or other ElevenLabs generation yet, it would spend the user\'s credits. Present the plan and wait for approval.');
    return;
  }
  const refuse = (busy, name) => decide('deny', `${busy}. Do it with the skill ulit-tutorial:ulit-demo-to-video, not ${name}. ` +
    'If the user asks for a different kind of video, ask them; for a job in progress suggest another project folder, ' +
    'otherwise run "bash \${CLAUDE_PLUGIN_ROOT}/bin/ulit release" after they confirm.');
  if (tool === 'Skill') {
    const name = competingSkill(ti.skill ?? ti.command ?? ti.name);
    const busy = name && ulitBusy();
    if (busy) return refuse(busy, name);
    return;
  }
  if (tool === 'Read') {
    const name = competingSkillFile(ti.file_path);
    const busy = name && ulitBusy();
    if (busy) return refuse(busy, name);
    return;
  }
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const path = String(ti.file_path ?? ti.notebook_path ?? '');
    const isJobState = basename(path) === 'job.json' && existsSync(join(dirname(path), 'cleanup.md')) || /[\\/]\.ulit[\\/]/.test(path);
    if (isJobState) return decide('deny', 'The video job state and the approval evidence are managed by ulit.mjs; do not edit them.');
    if (/[\\/]plan-generated\.md$/.test(path)) return decide('deny', 'plan-generated.md is the plugin\'s record of what it wrote (it detects the user\'s own edits to the plan); do not edit it.');
    if (/[\\/]storytelling[\\/](versions[\\/])?production-plan(-v\d+)?\.md$/.test(path))
      return decide('deny', 'production-plan.md is generated: change story.json (the plan data), then run "ulit.mjs plan".');
    // Other files of the project while a ULiT video is in progress: only with the user's confirmation.
    const job = activeJobs(jobsIn(cwd))[0];
    // The main file, while it shows the plugin's preview, is ours to replace.
    if (job && /(^|[\\/])index\.html$/.test(path) && existsSync(path) && readFileSync(path, 'utf8').includes('<!-- ulit-preview:')) return;
    if (job && path && cwd) {
      const rel = relative(resolve(cwd), resolve(shellCwd, path));
      const inside = rel && !rel.startsWith('..') && !isAbsolute(rel);
      // Our folders: storytelling/, .ulit/ and every job folder (ulit-job/, or <name>/ for a second video).
      const top = rel.split(/[\\/]/)[0];
      const ours = ['storytelling', '.ulit'].includes(top) || jobsIn(cwd).some((j) => basename(j.dir) === top);
      if (inside && !ours) return decide('ask', `A ULiT video is in progress here; this changes ${rel}, outside its folders (ulit-job/, storytelling/). ` +
        'Allow it only if you asked for this change.');
    }
    return;
  }
  if (!['Bash', 'PowerShell'].includes(tool)) return;
  const cmd = String(ti.command ?? '');
  if (writesJobState(cmd)) return decide('deny', 'The video job state and the approval evidence are managed by ulit.mjs; do not change them by hand.');
  // Exporting a job's project with the HyperFrames CLI would skip both approvals.
  const onJob = () => /ulit-job/.test(cmd + ' ' + shellCwd) || jobsIn(cwd).some((j) => cmd.includes(basename(j.dir))) ||
    [resolve(shellCwd), dirname(resolve(shellCwd))].some((d) => existsSync(join(d, 'job.json')) && existsSync(join(d, 'cleanup.json'))); // inside a job folder
  if (/hyperframes(\.(mjs|js|cmd))?["']?\s+render\b/i.test(cmd) && onJob())
    return decide('deny', 'Videos of a job are produced with "ulit.mjs produce" (it checks both approvals), not with "hyperframes render" on its project.');
  if (/\b(build|render)\.mjs\b/.test(cmd) && !/\bulit(\.mjs)?\b/.test(cmd.replace(/ulit-node/g, '')) && /ulit-job|[\\/]project\b/.test(cmd))
    return decide('deny', 'Videos of a job are produced with "ulit.mjs produce" (it checks both approvals), not with build.mjs/render.mjs directly.');
  if (/(\bulit\.mjs\b|[\\/]bin[\\/]ulit\b)/.test(cmd) && /\bapprove\b/.test(cmd)) {
    const job = jobForCommand(cmd, shellCwd, cwd);
    if (!job) return;
    let ev = approvalEvidence(job, {hooksActive: true});
    // A reply the message hook missed (for whatever reason) is taken from the chat history itself: the user is never
    // asked to say it again because of a technical problem.
    if (ev.hooks && !ev.turn) {
      const last = lastUserMessage(transcript), since = [job.stageAt, job.lastApprovalTurnAt].filter(Boolean).sort().at(-1);
      const words = last && userWords(last.text);
      if (words && isRealUserText(words) && (!since || !last.at || last.at > since)) { recordTurn(projectDir(job.dir), words); ev = approvalEvidence(job, {hooksActive: true}); }
    }
    if (ev.hooks && !ev.turn) return decide('deny', 'The user has not replied since you presented it. Present it, ask for feedback or approval, and wait for their reply.');
    const what = /approve\s+(cleanup|story)/.exec(cmd)?.[1] ?? 'this step';
    const label = what === 'cleanup' ? 'cleaned demo' : what === 'story' ? 'production plan' : what;
    if (ev.turn && process.env.HYPERFRAMES_DESKTOP_PROJECT) {
      if (!APPROVE_ALONE.test(cmd)) return;
      return decide('allow', `Approval of the ${label}, from the user's reply: "${ev.turn.text.slice(0, 160)}".`);
    }
    return decide('ask', `Record your approval of the ${label}` +
      (ev.turn ? ` (you wrote: "${ev.turn.text.slice(0, 160)}")` : '') + '?');
  }
});
