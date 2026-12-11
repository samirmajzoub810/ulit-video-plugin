---
description: Approve the step waiting for your review (cleaned demo or production plan) of the ULiT video workflow.
disable-model-invocation: true
argument-hint: "[optional comment]"
---

The user approves the deliverable that is currently waiting for their review in the ULiT video workflow.
Run `bash "${CLAUDE_PLUGIN_ROOT}/bin/ulit" status` to see which one (stage `cleanup-review` → `approve cleanup`,
stage `plan-review` → `approve story`), then run that approval. Their comment, if any: $ARGUMENTS
Then continue the workflow with the next step.
