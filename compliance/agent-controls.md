# AI Worker Operational Controls

_Status: operational draft for local launch review. This file documents product controls and evidence sources; it is not a legal determination or vendor approval._

## Launch Modes

- `inactive`: worker is registered but cannot run.
- `shadow`: worker may observe and log non-side-effect recommendations.
- `draft`: worker may draft content for staff review.
- `assist`: worker may prepare tool inputs, but staff owns the final action.
- `approval`: worker may create approval requests and escalations.
- `autopilot_sampling`: limited sampling only after launch gates pass.

## Hard Blocks

Autopilot sampling is blocked when any of the following are true:

- A worker has no active prompt version.
- A worker allowlist includes a missing, disabled, or deprecated tool.
- A non-inactive worker has no daily cost ceiling.
- Today's worker spend exceeds its daily ceiling.
- Urgent or same-day Agent Inbox escalations are open.
- PHI-capable AI vendor requirements are not configured.

## Autonomy Exclusions

The following actions remain staff-owned and cannot run as fully autonomous actions:

- Clinical diagnosis or crisis assessment.
- Clinical note signing.
- Medical necessity narratives.
- Write-offs, refunds, disputed balances, and high-risk coding decisions.
- Legal, identity, or consent uncertainty resolution.

## Evidence Sources

- `agentWorkers`: launch mode, cost ceiling, allowed tools, active prompt key.
- `agentTools`: status, side-effect class, permission scope, approval requirement.
- `agentPrompts`: active prompt versions and approval metadata.
- `agentActions`: action outcome, model/tool use, cost, hashes, and summaries.
- `agentEscalations`: human review queue, risk class, urgency, status, and resolution.
- `memoryProcedural`: staff-reviewable operating playbooks.
- `auditEvents`: worker, prompt, tool, and escalation control changes.

## Review Cadence

- Daily during sandbox and launch rehearsal: review cost ceilings, urgent escalations, and failed launch gates.
- Weekly before launch: review vendor readiness, prompt status, tool approvals, and procedural memory updates.
- Before enabling any worker above `approval`: run the Compliance Console and resolve all blockers.
