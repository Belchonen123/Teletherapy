export type GateSeverity = "blocker" | "warning" | "info";

export type EvidenceGate = {
  key: string;
  title: string;
  severity: GateSeverity;
  description: string;
  evidence: string[];
};

export const AI_WORKFORCE_EVIDENCE_GATES: EvidenceGate[] = [
  {
    key: "human_governance",
    title: "Human governance",
    severity: "blocker",
    description:
      "Autonomous sampling stays blocked unless urgent escalations are reviewed and worker exceptions route to Agent Inbox.",
    evidence: [
      "agentEscalations open and in_review counts",
      "assigned role and due date on every escalation",
      "worker status is no higher than approval until launch gates pass",
    ],
  },
  {
    key: "prompt_and_tool_control",
    title: "Prompt and tool control",
    severity: "blocker",
    description:
      "Each active worker must use an approved prompt and only active tools in its allowed tool list.",
    evidence: [
      "agentWorkers.activePromptVersionKey",
      "agentPrompts.status",
      "agentTools.status and requiresApproval",
    ],
  },
  {
    key: "cost_ceiling",
    title: "Cost ceiling",
    severity: "blocker",
    description:
      "Every active worker needs a daily cost ceiling and current spend must stay under that ceiling.",
    evidence: [
      "agentWorkers.costCeilingCentsDaily",
      "agentActions.costCents by UTC day",
      "workflow-level cost rollups",
    ],
  },
  {
    key: "vendor_readiness",
    title: "Vendor readiness",
    severity: "blocker",
    description:
      "PHI-capable AI, messaging, video, and auth vendors must be configured before launch.",
    evidence: [
      "ANTHROPIC_BAA_CONFIRMED",
      "Retell/Twilio, Resend, Daily, Clerk, and Convex environment availability",
      "vendor matrix status without secret exposure",
    ],
  },
  {
    key: "audit_and_memory",
    title: "Audit and memory",
    severity: "warning",
    description:
      "Agent actions, escalations, and procedural memories must leave staff-reviewable evidence.",
    evidence: [
      "agentActions outcome and outputSummary",
      "memoryProcedural active rows",
      "auditEvents for worker and tool state changes",
    ],
  },
];

export function formatCents(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}
