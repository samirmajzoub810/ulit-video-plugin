// PreToolUse: keeps the workflow honest.
//  - "ulit.mjs approve" is denied unless the user approved in their own words after the deliverable was presented;
//    otherwise the user is asked to confirm in a dialog (where the permission mode shows dialogs). Inside HyperFrames
//    Desktop the recorded words are enough (allow): its background runs have no dialogs, where "ask" means refusal.
//  - While a job is in progress, HyperFrames' own whole-video skills (moment-film, storyboard…) may not take it over.
//  - The job state, the evidence file and the generated production plan cannot be edited by hand.
//  - build.mjs / render.mjs are not run directly on a job: production goes through "ulit.mjs produce".
import { basename, dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { input, out, safe, jobForCommand, jobsIn } from './common.mjs';
import { approvalEvidence, activeJobs, competingSkill } from '../lib/workflow.mjs';

const decide = (decision, reason) => out({hookSpecificOutput: {hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason}});
safe(async () => {
  const {tool_name: tool, tool_input: ti = {}, cwd} = await input();
  if (tool === 'Skill') {
    const name = competingSkill(ti.skill ?? ti.command ?? ti.name);
    const job = name && activeJobs(jobsIn(cwd))[0];
    if (job) return decide('deny', `A ULiT tutorial video is in progress in this project (stage "${job.stage}"). Continue it with ` +
      `the skill ulit-tutorial:ulit-demo-to-video, not ${name}. If the user asks for a different kind of video, ask them ` +
      'whether to make it in another project folder.');
    return;
  }
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const path = String(ti.file_path ?? ti.notebook_path ?? '');
    const isJobState = basename(path) === 'job.json' && existsSync(join(dirname(path), 'cleanup.md')) || /[\\/]\.ulit[\\/]/.test(path);
    if (isJobState) return decide('deny', 'The video job state and the approval evidence are managed by ulit.mjs; do not edit them.');
    if (/[\\/]plan-generated\.md$/.test(path)) return decide('deny', 'plan-generated.md is the plugin\'s record of what it wrote (it detects the user\'s own edits to the plan); do not edit it.');
    if (/[\\/]storytelling[\\/](versions[\\/])?production-plan(-v\d+)?\.md$/.test(path))
      return decide('deny', 'production-plan.md is generated: change story.json (the plan data), then run "ulit.mjs plan".');
    return;
  }
  if (!['Bash', 'PowerShell'].includes(tool)) return;
  const cmd = String(ti.command ?? '');
  if (/(job\.json|\.ulit[\\/]|plan-generated\.md)/.test(cmd) && /(\brm\b|\bdel\b|Remove-Item|Set-Content|Out-File|Add-Content|Move-Item|Copy-Item|\bmv\b|\bcp\b|sed\s+-i|\btee\b|>)/.test(cmd))
    return decide('deny', 'The video job state and the approval evidence are managed by ulit.mjs; do not change them by hand.');
  if (/\b(build|render)\.mjs\b/.test(cmd) && !/\bulit(\.mjs)?\b/.test(cmd.replace(/ulit-node/g, '')) && /ulit-job|[\\/]project\b/.test(cmd))
    return decide('deny', 'Videos of a job are produced with "ulit.mjs produce" (it checks both approvals), not with build.mjs/render.mjs directly.');
  if (/(\bulit\.mjs\b|[\\/]bin[\\/]ulit\b)/.test(cmd) && /\bapprove\b/.test(cmd)) {
    const job = jobForCommand(cmd, cwd);
    if (!job) return;
    const ev = approvalEvidence(job, {hooksActive: true});
    if (ev.hooks && !ev.turn) return decide('deny', 'The user has not approved in their own words since you presented it' +
      (ev.latest ? ` (their last message: "${ev.latest.text.slice(0, 160)}")` : '') + '. Present it, ask for feedback or approval, and wait for their reply.');
    const what = /approve\s+(cleanup|story)/.exec(cmd)?.[1] ?? 'this step';
    const label = what === 'cleanup' ? 'cleaned demo' : what === 'story' ? 'production plan' : what;
    if (ev.turn && process.env.HYPERFRAMES_DESKTOP_PROJECT)
      return decide('allow', `The user approved the ${label} in their own words: "${ev.turn.text.slice(0, 160)}".`);
    return decide('ask', `Record your approval of the ${label}` +
      (ev.turn ? ` (you wrote: "${ev.turn.text.slice(0, 160)}")` : '') + '?');
  }
});
