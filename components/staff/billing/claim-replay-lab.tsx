"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  Play,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { OptumSandboxValidationButton } from "@/components/staff/billing/optum-sandbox-validation-button";

type ClaimId = Id<"claims">;
type BatchId = Id<"claimBatches">;
type RemittanceReportId = Id<"remittanceReports">;
type ReplayRunId = Id<"clearinghouseReplayRuns">;

type MockScenarioKey =
  | "accept_clean"
  | "reject_file_syntax_999"
  | "reject_claim_invalid_subscriber_277ca"
  | "reject_claim_missing_auth_277ca"
  | "reject_claim_invalid_modifier_277ca"
  | "partial_batch_acceptance"
  | "delayed_277ca"
  | "payer_paid_full_835"
  | "payer_partial_patient_resp_835"
  | "payer_denied_auth_835"
  | "payer_denied_eligibility_835"
  | "payer_denied_coding_835"
  | "duplicate_claim"
  | "unmatched_era"
  | "overpayment_risk";

type ReplayScenario = {
  key: string;
  label: string;
  description: string;
  syntheticKey: string;
  mockKey: MockScenarioKey;
  expected: string;
  expected999: string;
  expected277ca: string;
  expected835: string;
  expectedHumanReview: string;
  denialLane?: string;
};

const replayScenarios: ReplayScenario[] = [
  {
    key: "clean_paid_full",
    label: "Clean paid full",
    description: "Baseline synthetic professional claim that clears delivery and posts a full mock ERA payment.",
    syntheticKey: "clean_teletherapy_90834",
    mockKey: "payer_paid_full_835",
    expected: "999 accepted, 277CA accepted, 835 paid.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Paid line, zero patient responsibility.",
    expectedHumanReview: "None expected.",
  },
  {
    key: "partial_patient_responsibility",
    label: "Partial patient responsibility",
    description: "Accepted synthetic claim with a mock ERA deductible or responsibility amount.",
    syntheticKey: "clean_teletherapy_90834",
    mockKey: "payer_partial_patient_resp_835",
    expected: "ERA posts partial payment and patient responsibility.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Partial paid line with patient responsibility.",
    expectedHumanReview: "Only if payer or balance ambiguity appears.",
  },
  {
    key: "reject_999",
    label: "999 file reject",
    description: "Mock file-envelope failure before claim-level adjudication can start.",
    syntheticKey: "clean_teletherapy_90791",
    mockKey: "reject_file_syntax_999",
    expected: "File-level rejection blocks the batch.",
    expected999: "Rejected file acknowledgment.",
    expected277ca: "Not applicable; the file never reaches claim acknowledgment.",
    expected835: "None.",
    expectedHumanReview: "Billing review required before retry.",
  },
  {
    key: "invalid_subscriber_277ca",
    label: "277CA invalid subscriber",
    description: "Claim delivery fails because the synthetic subscriber/member data is invalid.",
    syntheticKey: "missing_subscriber_id",
    mockKey: "reject_claim_invalid_subscriber_277ca",
    expected: "Claim-level rejection routes to human review.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim rejected for subscriber mismatch.",
    expected835: "None.",
    expectedHumanReview: "Subscriber/member mismatch review.",
    denialLane: "Subscriber/member mismatch",
  },
  {
    key: "missing_auth_277ca",
    label: "277CA missing auth",
    description: "Claim delivery fails because prior authorization is missing in the synthetic claim.",
    syntheticKey: "missing_auth",
    mockKey: "reject_claim_missing_auth_277ca",
    expected: "Claim-level rejection for missing authorization.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim rejected for missing authorization.",
    expected835: "None.",
    expectedHumanReview: "Authorization review.",
    denialLane: "Authorization review",
  },
  {
    key: "invalid_modifier_277ca",
    label: "277CA invalid modifier",
    description: "Claim delivery fails because the synthetic modifier/POS combination is invalid.",
    syntheticKey: "invalid_modifier",
    mockKey: "reject_claim_invalid_modifier_277ca",
    expected: "Claim-level rejection for modifier conflict.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim rejected for modifier conflict.",
    expected835: "None.",
    expectedHumanReview: "Coding review.",
    denialLane: "Coding review",
  },
  {
    key: "partial_batch_acceptance",
    label: "Partial batch acceptance",
    description:
      "Simulator scenario where a multi-claim batch has accepted and rejected claim items; a single selected lab claim demonstrates the rejected item path.",
    syntheticKey: "missing_subscriber_id",
    mockKey: "partial_batch_acceptance",
    expected: "999 accepted, 277CA partial, rejected item routes to review.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Partial batch acknowledgment; final claim item is rejected.",
    expected835: "Only accepted claim items should proceed to ERA posting.",
    expectedHumanReview: "Rejected claim item requires subscriber/billing review.",
    denialLane: "Partial batch review",
  },
  {
    key: "delayed_277ca",
    label: "Delayed 277CA",
    description:
      "Delivery file is accepted, but claim-level acknowledgment remains pending so the claim should wait instead of aging as AR.",
    syntheticKey: "clean_teletherapy_90834",
    mockKey: "delayed_277ca",
    expected: "999 accepted, 277CA pending, no 835 yet.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Pending claim acknowledgment.",
    expected835: "None until claim acknowledgment is accepted.",
    expectedHumanReview:
      "No immediate human review; follow-up only if pending exceeds policy.",
  },
  {
    key: "auth_denial_835",
    label: "835 auth denial",
    description: "Claim reaches payer adjudication, then is denied for authorization on the mock ERA.",
    syntheticKey: "era_denied_auth",
    mockKey: "payer_denied_auth_835",
    expected: "ERA denial creates appeal/denial handoff.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Denied line with authorization CARC.",
    expectedHumanReview: "Dina handoff for retro-auth or appeal review.",
    denialLane: "Retro-auth or appeal draft",
  },
  {
    key: "eligibility_denial_835",
    label: "835 eligibility denial",
    description: "Claim reaches payer adjudication, then is denied for eligibility or wrong-payer coverage.",
    syntheticKey: "era_denied_eligibility",
    mockKey: "payer_denied_eligibility_835",
    expected: "ERA denial routes to eligibility investigation.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Denied line with eligibility CARC.",
    expectedHumanReview: "Coverage investigation.",
    denialLane: "Coverage review",
  },
  {
    key: "coding_denial_835",
    label: "835 coding denial",
    description: "Claim reaches payer adjudication, then is denied for coding or claim-edit reasons.",
    syntheticKey: "era_denied_coding",
    mockKey: "payer_denied_coding_835",
    expected: "ERA denial routes to coding review.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Denied line with coding CARC.",
    expectedHumanReview: "Coding review before corrected claim.",
    denialLane: "Coding review",
  },
  {
    key: "duplicate_claim",
    label: "Duplicate claim",
    description: "Claim delivery fails because the mock clearinghouse detects duplicate-claim uncertainty.",
    syntheticKey: "duplicate_claim",
    mockKey: "duplicate_claim",
    expected: "Duplicate uncertainty stays in human review.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim rejected as duplicate.",
    expected835: "None.",
    expectedHumanReview: "Duplicate claim investigation.",
    denialLane: "Duplicate claim investigation",
  },
  {
    key: "unmatched_era",
    label: "Unmatched ERA",
    description: "Mock ERA returns a remittance line that cannot be matched to the selected claim.",
    syntheticKey: "era_paid_full",
    mockKey: "unmatched_era",
    expected: "Remittance line remains unmatched for review.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Unmatched remittance line remains in review.",
    expectedHumanReview: "Billing review to match or investigate the ERA line.",
  },
  {
    key: "overpayment_risk",
    label: "Overpayment risk",
    description: "Mock ERA pays more than billed to exercise the refund/overpayment human gate.",
    syntheticKey: "era_paid_full",
    mockKey: "overpayment_risk",
    expected: "Refund risk is escalated; no auto-refund.",
    expected999: "Accepted file acknowledgment.",
    expected277ca: "Claim accepted by the mock clearinghouse.",
    expected835: "Overpayment remittance line marked review.",
    expectedHumanReview: "Refund/overpayment review; no auto-refund.",
    denialLane: "Refund/overpayment human gate",
  },
];

type SyntheticScenario = {
  key: string;
  label: string;
  externalClaimId: string;
  claimId: ClaimId | null;
  status: string;
  payerName: string;
  cpt: string;
  testOnly: boolean;
};

type TimelineItem = {
  at: number;
  type: string;
  label: string;
  recordId: string;
};

type ClaimLifecycle = {
  claim?: {
    status?: string;
    externalClaimId?: string | null;
  } | null;
  timeline?: TimelineItem[];
  remittanceLines?: Array<{
    status: string;
    paidCents: number;
    patientResponsibilityCents?: number | null;
  }>;
  remittanceReports?: Array<{
    _id: RemittanceReportId;
  }>;
  transactions?: Array<{
    transactionType: string;
    responseStatus?: string | null;
    responsePreview?: string | null;
    externalTransactionId?: string | null;
    createdAt: number;
  }>;
};

type BatchDetail = {
  batch?: {
    status?: string;
    batchControlNumber?: string;
  } | null;
};

type ReplayAuditPreview = {
  auditEvents: Array<{
    action: string;
    createdAt: number;
  }>;
  agentActions: Array<{
    workerSlug: string;
    workflowKey: string;
    outcome: string;
    costCents: number;
  }>;
  agentCost: Array<{
    workerSlug: string;
    workflowKey: string;
    outcome: string;
    costCents: number;
    vendor?: string | null;
    createdAt: number;
  }>;
};

type ReplayRunStatus = "running" | "passed" | "failed" | "partial";
type ReplayStepStatus = "passed" | "failed" | "skipped" | "running";

type ReplayRun = {
  _id: ReplayRunId;
  scenarioKey: string;
  startedAt: number;
  completedAt?: number | null;
  status: ReplayRunStatus;
  expectedBatchStatus?: string | null;
  actualBatchStatus?: string | null;
  expectedClaimStatus?: string | null;
  actualClaimStatus?: string | null;
  expected999Status?: string | null;
  actual999Status?: string | null;
  expected277caStatus?: string | null;
  actual277caStatus?: string | null;
  expected835Status?: string | null;
  actual835Status?: string | null;
  expectedHumanReview?: string | null;
  actualHumanReview?: string | null;
  notes?: string | null;
};

type ReplayRunStep = {
  _id: Id<"clearinghouseReplayRunSteps">;
  stepKey: string;
  stepLabel: string;
  expected?: string | null;
  actual?: string | null;
  status: ReplayStepStatus;
  errorMessage?: string | null;
  createdAt: number;
};

type ReplayRunDetail = {
  run: ReplayRun;
  steps: ReplayRunStep[];
};

type ClaraScrubLoopResult = {
  status:
    | "clean"
    | "repaired_clean"
    | "blocked_human_review"
    | "unsafe_to_repair";
  claimId: ClaimId;
  repairAttemptCount: number;
  repairsApplied: string[];
  scrubRunIds: string[];
  scrubFailureReasons: string[];
  escalationId: Id<"agentEscalations"> | null;
};

type OptumSandboxReadiness = {
  ready: boolean;
  state:
    | "mock_mode_active"
    | "optum_sandbox_ready"
    | "credentials_missing"
    | "unsafe_configuration"
    | "production_claims_blocked";
  mode: string;
  vendor: string;
  claimsTestOnly: boolean;
  allowProductionClaims: boolean;
  productionBlocked: boolean;
  optumEnv?: string;
  clientIdPresent: boolean;
  clientSecretPresent: boolean;
  summary: string;
  checks: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
};

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function fmtTime(ms?: number | null) {
  return typeof ms === "number" ? new Date(ms).toLocaleString() : "-";
}

function compactJson(value: unknown) {
  if (!value) return "";
  return JSON.stringify(value, null, 2);
}

function safeFilePart(value?: string | null) {
  return (value ?? "synthetic")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function expectedBatchStatusFor(scenario: ReplayScenario) {
  if (scenario.mockKey === "reject_file_syntax_999") return "file_rejected";
  if (scenario.mockKey === "partial_batch_acceptance") {
    return "partially_accepted in multi-claim batches; rejected review for single-claim lab runs";
  }
  if (scenario.mockKey === "delayed_277ca") return "file_accepted / awaiting_claim_ack";
  return scenario.expected835 === "None." ? "file_accepted" : "completed";
}

function expectedClaimStatusFor(scenario: ReplayScenario) {
  if (scenario.mockKey === "reject_file_syntax_999") return "rejected_by_clearinghouse";
  if (
    scenario.mockKey === "reject_claim_invalid_subscriber_277ca" ||
    scenario.mockKey === "reject_claim_missing_auth_277ca" ||
    scenario.mockKey === "reject_claim_invalid_modifier_277ca" ||
    scenario.mockKey === "duplicate_claim" ||
    scenario.mockKey === "partial_batch_acceptance"
  ) {
    return "rejected_by_clearinghouse";
  }
  if (scenario.mockKey === "delayed_277ca") return "awaiting_claim_ack";
  if (scenario.mockKey === "payer_paid_full_835") return "paid";
  if (scenario.mockKey === "payer_partial_patient_resp_835") {
    return "accepted_by_payer with patient responsibility";
  }
  if (
    scenario.mockKey === "payer_denied_auth_835" ||
    scenario.mockKey === "payer_denied_eligibility_835" ||
    scenario.mockKey === "payer_denied_coding_835"
  ) {
    return "denied";
  }
  return "review";
}

function expected999StatusFor(scenario: ReplayScenario) {
  return scenario.mockKey === "reject_file_syntax_999" ? "rejected" : "accepted";
}

function expected277caStatusFor(scenario: ReplayScenario) {
  if (scenario.mockKey === "reject_file_syntax_999") return "skipped";
  if (scenario.mockKey === "delayed_277ca") return "pending";
  if (scenario.mockKey === "partial_batch_acceptance") return "partial";
  if (
    scenario.mockKey === "reject_claim_invalid_subscriber_277ca" ||
    scenario.mockKey === "reject_claim_missing_auth_277ca" ||
    scenario.mockKey === "reject_claim_invalid_modifier_277ca" ||
    scenario.mockKey === "duplicate_claim"
  ) {
    return "rejected";
  }
  return "accepted";
}

function expected835StatusFor(scenario: ReplayScenario) {
  if (
    scenario.mockKey === "reject_file_syntax_999" ||
    scenario.mockKey === "delayed_277ca" ||
    scenario.mockKey === "reject_claim_invalid_subscriber_277ca" ||
    scenario.mockKey === "reject_claim_missing_auth_277ca" ||
    scenario.mockKey === "reject_claim_invalid_modifier_277ca" ||
    scenario.mockKey === "duplicate_claim"
  ) {
    return "skipped";
  }
  if (
    scenario.mockKey === "payer_denied_auth_835" ||
    scenario.mockKey === "payer_denied_eligibility_835" ||
    scenario.mockKey === "payer_denied_coding_835"
  ) {
    return "posted: denied";
  }
  if (scenario.mockKey === "unmatched_era" || scenario.mockKey === "overpayment_risk") {
    return "review";
  }
  return "posted";
}

function requiresImmediateHumanReview(scenario: ReplayScenario) {
  if (scenario.expectedHumanReview === "None expected.") return false;
  if (scenario.expectedHumanReview.startsWith("Only if ")) return false;
  if (scenario.mockKey === "delayed_277ca") return false;
  return true;
}

function runBadgeVariant(status?: ReplayRunStatus | null) {
  if (status === "passed") return "default";
  if (status === "failed") return "destructive";
  if (status === "partial") return "secondary";
  return "outline";
}

function StatusPill({ value }: { value?: string | null }) {
  if (!value) return <Badge variant="outline">not run</Badge>;
  const variant =
    value.includes("reject") || value.includes("denied") || value.includes("failed")
      ? "destructive"
      : value.includes("paid") || value.includes("accepted") || value.includes("passed")
        ? "default"
        : "secondary";
  return <Badge variant={variant}>{value}</Badge>;
}

function StepCard({
  title,
  status,
  children,
}: {
  title: string;
  status?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <Card className="min-w-0 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold">{title}</p>
        <StatusPill value={status} />
      </div>
      {children ? (
        <div className="mt-3 break-words text-sm text-muted-foreground">
          {children}
        </div>
      ) : null}
    </Card>
  );
}

export function ClaimReplayLab({
  actorClerkUserId,
  clearinghouseMode,
  clearinghouseVendor,
  claimsTestOnly,
  optumSandboxReadiness,
}: {
  actorClerkUserId: string;
  clearinghouseMode: string;
  clearinghouseVendor: string;
  claimsTestOnly: boolean;
  optumSandboxReadiness: OptumSandboxReadiness;
}) {
  const [selectedScenarioKey, setSelectedScenarioKey] = useState("clean_paid_full");
  const [selectedClaimId, setSelectedClaimId] = useState<ClaimId | null>(null);
  const [batchId, setBatchId] = useState<BatchId | null>(null);
  const [remittanceReportId, setRemittanceReportId] =
    useState<RemittanceReportId | null>(null);
  const [payloadPreview, setPayloadPreview] = useState("");
  const [validationPreview, setValidationPreview] = useState("");
  const [optumValidationPreview, setOptumValidationPreview] = useState("");
  const [scrubPreview, setScrubPreview] = useState("");
  const [claraScrubPreview, setClaraScrubPreview] = useState("");
  const [lastResult, setLastResult] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const disabled = clearinghouseMode === "production" || !claimsTestOnly;
  const selectedScenario =
    replayScenarios.find((scenario) => scenario.key === selectedScenarioKey) ??
    replayScenarios[0]!;

  const syntheticRows = useQuery(api.devSeed.listSyntheticBillingScenarios, {
    actorClerkUserId,
  }) as SyntheticScenario[] | undefined;
  const lifecycle = useQuery(
    api.claimTransactions.getClaimLifecycle,
    selectedClaimId ? { actorClerkUserId, claimId: selectedClaimId } : "skip",
  ) as ClaimLifecycle | undefined;
  const batchDetail = useQuery(
    api.claimTransactions.getClaimBatchDetail,
    batchId ? { actorClerkUserId, batchId } : "skip",
  ) as BatchDetail | undefined;
  const auditPreview = useQuery(
    api.replayLab.listReplayAuditPreview,
    selectedClaimId
      ? { actorClerkUserId, claimId: selectedClaimId, batchId: batchId ?? undefined }
      : "skip",
  ) as ReplayAuditPreview | undefined;
  const replayRuns = useQuery(api.replayLab.listReplayRuns, {
    actorClerkUserId,
    limit: 50,
  }) as ReplayRun[] | undefined;
  const latestReplayRun = useMemo(
    () =>
      replayRuns?.find((run) => run.scenarioKey === selectedScenarioKey) ?? null,
    [replayRuns, selectedScenarioKey],
  );
  const replayRunDetail = useQuery(
    api.replayLab.getReplayRunDetail,
    latestReplayRun
      ? { actorClerkUserId, replayRunId: latestReplayRun._id }
      : "skip",
  ) as ReplayRunDetail | undefined;
  const latestOptumValidation = useMemo(
    () =>
      lifecycle?.transactions
        ?.filter((transaction) => transaction.transactionType === "validation")
        .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null,
    [lifecycle?.transactions],
  );

  const seedScenarios = useMutation(api.devSeed.seedSyntheticBillingScenarios);
  const prepareBatch = useMutation(api.replayLab.prepareReplayBatch);
  const startReplayRun = useMutation(api.replayLab.startReplayRun);
  const recordReplayRunStep = useMutation(api.replayLab.recordReplayRunStep);
  const recordReplayAgentCostStep = useMutation(
    api.replayLab.recordReplayAgentCostStep,
  );
  const completeReplayRun = useMutation(api.replayLab.completeReplayRun);
  const submitMock = useMutation(api.claimTransactions.submitBatchToMockClearinghouse);
  const fetch999 = useMutation(api.claimTransactions.fetchMock999);
  const fetch277ca = useMutation(api.claimTransactions.fetchMock277CA);
  const fetch835 = useMutation(api.claimTransactions.fetchMock835);
  const createDenials = useMutation(api.era.createDenialWorkItemsFromEra);
  const runClaraScrubLoop = useMutation(api.clara.scrubThenRouteClaim);

  const selectedSynthetic = useMemo(() => {
    if (selectedClaimId && syntheticRows) {
      return syntheticRows.find((row) => row.claimId === selectedClaimId) ?? null;
    }
    return (
      syntheticRows?.find((row) => row.key === selectedScenario.syntheticKey) ??
      null
    );
  }, [selectedClaimId, selectedScenario.syntheticKey, syntheticRows]);
  const activeClaimId = selectedClaimId ?? selectedSynthetic?.claimId ?? null;

  const latestRemittanceLine = lifecycle?.remittanceLines?.at(-1);
  const latestRemittanceReport = lifecycle?.remittanceReports?.at(-1);
  const patientBalanceCents = latestRemittanceLine?.patientResponsibilityCents;
  const denied =
    lifecycle?.claim?.status === "denied" ||
    lifecycle?.remittanceLines?.some((line) => line.status === "denied");

  async function withBusy<T>(label: string, fn: () => Promise<T>) {
    setBusy(label);
    try {
      const result = await fn();
      setLastResult(compactJson(result).slice(0, 6000));
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Action failed.";
      setLastResult(message);
      throw error;
    } finally {
      setBusy(null);
    }
  }

  async function ensureClaim() {
    if (selectedClaimId) return selectedClaimId;
    const existing = syntheticRows?.find(
      (row) => row.key === selectedScenario.syntheticKey && row.claimId,
    );
    if (existing?.claimId) {
      setSelectedClaimId(existing.claimId);
      return existing.claimId;
    }
    const seeded = await seedScenarios({
      actorClerkUserId,
      scenarioKeys: [selectedScenario.syntheticKey],
    });
    const created = seeded.scenarios.find(
      (row: { scenarioKey: string }) =>
        row.scenarioKey === selectedScenario.syntheticKey,
    );
    if (!created) throw new Error("Seed did not return the selected scenario.");
    const claimId = created.claimId as ClaimId;
    setSelectedClaimId(claimId);
    return claimId;
  }

  async function refreshSelectedScenarioClaim() {
    const seeded = await seedScenarios({
      actorClerkUserId,
      scenarioKeys: [selectedScenario.syntheticKey],
    });
    const created = seeded.scenarios.find(
      (row: { scenarioKey: string }) =>
        row.scenarioKey === selectedScenario.syntheticKey,
    );
    if (!created) throw new Error("Seed did not return the selected scenario.");
    const claimId = created.claimId as ClaimId;
    setSelectedClaimId(claimId);
    return claimId;
  }

  async function handleSeed() {
    await withBusy("seed", async () =>
      seedScenarios({
        actorClerkUserId,
        scenarioKeys: replayScenarios.map((scenario) => scenario.syntheticKey),
      }),
    );
  }

  async function handlePrepare() {
    const claimId = await ensureClaim();
    const result = await withBusy("prepare", async () =>
      prepareBatch({ actorClerkUserId, claimId }),
    );
    setBatchId(result.batchId);
    setPayloadPreview(result.payloadPreview);
    setValidationPreview(compactJson(result.validation));
    setScrubPreview(compactJson(result.scrub));
    return result.batchId;
  }

  async function handleClaraScrubLoop() {
    const claimId = await refreshSelectedScenarioClaim();
    const selected = selectedSynthetic;
    if (selected && !selected.externalClaimId.startsWith("synth-")) {
      throw new Error("Clara scrub loop in Replay Lab only supports synthetic claims.");
    }
    const result = (await withBusy("Clara scrub loop", async () =>
      runClaraScrubLoop({
        actorClerkUserId,
        claimId,
        payerName: selected?.payerName,
      }),
    )) as ClaraScrubLoopResult;
    const summary = {
      status: result.status,
      repairAttemptCount: result.repairAttemptCount,
      repairsApplied: result.repairsApplied,
      scrubFailureReasons: result.scrubFailureReasons,
      scrubRunIds: result.scrubRunIds,
      escalationId: result.escalationId ? String(result.escalationId) : null,
    };
    setClaraScrubPreview(compactJson(summary));
    return result;
  }

  async function ensureBatch() {
    if (batchId) return batchId;
    return await handlePrepare();
  }

  async function handleSubmitMock() {
    const id = await ensureBatch();
    await withBusy("submit", async () =>
      submitMock({
        actorClerkUserId,
        batchId: id,
        scenarioKey: selectedScenario.mockKey,
      }),
    );
  }

  async function handle999() {
    const id = await ensureBatch();
    await withBusy("999", async () =>
      fetch999({
        actorClerkUserId,
        batchId: id,
        scenarioKey: selectedScenario.mockKey,
      }),
    );
  }

  async function handle277ca() {
    const id = await ensureBatch();
    await withBusy("277ca", async () =>
      fetch277ca({
        actorClerkUserId,
        batchId: id,
        scenarioKey: selectedScenario.mockKey,
      }),
    );
  }

  async function handle835() {
    const id = await ensureBatch();
    const result = await withBusy("835", async () =>
      fetch835({
        actorClerkUserId,
        batchId: id,
        scenarioKey: selectedScenario.mockKey,
      }),
    );
    if ("remittanceReportId" in result && result.remittanceReportId) {
      setRemittanceReportId(result.remittanceReportId as RemittanceReportId);
    }
  }

  async function saveReplayStep({
    replayRunId,
    stepKey,
    stepLabel,
    expected,
    actual,
    status,
    errorMessage,
  }: {
    replayRunId: ReplayRunId;
    stepKey: string;
    stepLabel: string;
    expected?: string;
    actual?: string;
    status: ReplayStepStatus;
    errorMessage?: string;
  }) {
    await recordReplayRunStep({
      actorClerkUserId,
      replayRunId,
      stepKey,
      stepLabel,
      expected,
      actual,
      status,
      errorMessage,
    });
    return status;
  }

  async function handleRunScenario() {
    await withBusy("full scenario", async () => {
      if (disabled) {
        throw new Error("Replay Lab scenarios are disabled outside test-only mode.");
      }

      const expectedBatchStatus = expectedBatchStatusFor(selectedScenario);
      const expectedClaimStatus = expectedClaimStatusFor(selectedScenario);
      const expected999Status = expected999StatusFor(selectedScenario);
      const expected277caStatus = expected277caStatusFor(selectedScenario);
      const expected835Status = expected835StatusFor(selectedScenario);
      const replayRunId = (await startReplayRun({
        actorClerkUserId,
        scenarioKey: selectedScenario.key,
        expectedBatchStatus,
        expectedClaimStatus,
        expected999Status,
        expected277caStatus,
        expected835Status,
        expectedHumanReview: selectedScenario.expectedHumanReview,
        notes: `Mock scenario ${selectedScenario.mockKey}; synthetic fixture ${selectedScenario.syntheticKey}.`,
      })) as ReplayRunId;

      let failedStepCount = 0;
      let actualBatchStatus = "not_started";
      let actualClaimStatus = "not_started";
      let actual999Status = "not_run";
      let actual277caStatus = "not_run";
      let actual835Status = "not_run";
      let actualHumanReview = "not_required";

      const mark = async (args: Parameters<typeof saveReplayStep>[0]) => {
        const status = await saveReplayStep(args);
        if (status === "failed") failedStepCount += 1;
      };

      try {
        const claimId = await refreshSelectedScenarioClaim();
        await mark({
          replayRunId,
          stepKey: "seed",
          stepLabel: "Seed synthetic scenario",
          expected: `${selectedScenario.syntheticKey} has a synthetic claim id`,
          actual: `claimId=${String(claimId)}`,
          status: "passed",
        });

        const clara = (await runClaraScrubLoop({
          actorClerkUserId,
          claimId,
          payerName: selectedSynthetic?.payerName,
        })) as ClaraScrubLoopResult;
        const claraSummary = {
          status: clara.status,
          repairAttemptCount: clara.repairAttemptCount,
          repairsApplied: clara.repairsApplied,
          scrubFailureReasons: clara.scrubFailureReasons,
          escalationId: clara.escalationId ? String(clara.escalationId) : null,
        };
        setClaraScrubPreview(compactJson(claraSummary));
        if (clara.escalationId) {
          actualHumanReview = `Agent Inbox escalation ${String(clara.escalationId)}`;
        }
        await mark({
          replayRunId,
          stepKey: "run_scrubber",
          stepLabel: "Run Clara two-attempt scrubber",
          expected: "clean, repaired_clean, blocked_human_review, or unsafe_to_repair with no unsafe auto-repair",
          actual: compactJson(claraSummary),
          status: "passed",
        });

        const prepared = await prepareBatch({ actorClerkUserId, claimId });
        setBatchId(prepared.batchId);
        setPayloadPreview(prepared.payloadPreview);
        setValidationPreview(compactJson(prepared.validation));
        setScrubPreview(compactJson(prepared.scrub));
        actualBatchStatus = "generated";
        actualClaimStatus = "prepared";
        await mark({
          replayRunId,
          stepKey: "prepare_claim",
          stepLabel: "Prepare synthetic claim batch",
          expected: "claimBatches and claimBatchItems records created",
          actual: `batchId=${String(prepared.batchId)} payloadHash=${prepared.payloadHash}`,
          status: "passed",
        });
        await mark({
          replayRunId,
          stepKey: "generate_837p",
          stepLabel: "Generate test-grade 837P",
          expected: "test-grade payload hash and safe preview",
          actual: `hash=${prepared.payloadHash}`,
          status: "passed",
        });
        await mark({
          replayRunId,
          stepKey: "local_validation",
          stepLabel: "Run local 837P validation",
          expected: "local structural validation completes",
          actual: compactJson(prepared.validation),
          status: prepared.validation.ok ? "passed" : "failed",
          errorMessage: prepared.validation.ok
            ? undefined
            : "Local validation found structural errors.",
        });

        const submit = await submitMock({
          actorClerkUserId,
          batchId: prepared.batchId,
          scenarioKey: selectedScenario.mockKey,
        });
        actualBatchStatus = submit.status;
        await mark({
          replayRunId,
          stepKey: "mock_submit",
          stepLabel: "Submit to mock clearinghouse",
          expected: "mock submission only, no external vendor call",
          actual: `status=${submit.status} externalTransactionId=${submit.externalTransactionId}`,
          status: submit.status === "submitted" ? "passed" : "failed",
        });

        const ack999 = await fetch999({
          actorClerkUserId,
          batchId: prepared.batchId,
          scenarioKey: selectedScenario.mockKey,
        });
        actual999Status = ack999.status;
        actualBatchStatus =
          ack999.status === "accepted" ? "file_accepted" : "file_rejected";
        actualClaimStatus =
          ack999.status === "rejected"
            ? "rejected_by_clearinghouse"
            : actualClaimStatus;
        await mark({
          replayRunId,
          stepKey: "ingest_999",
          stepLabel: "Fetch and ingest 999",
          expected: expected999Status,
          actual: ack999.status,
          status: ack999.status === expected999Status ? "passed" : "failed",
          errorMessage:
            ack999.status === expected999Status
              ? undefined
              : "999 status differed from scenario expectation.",
        });

        let ack277ca: Awaited<ReturnType<typeof fetch277ca>> | null = null;
        let era835: Awaited<ReturnType<typeof fetch835>> | null = null;
        if (ack999.status === "rejected") {
          actual277caStatus = "skipped";
          actual835Status = "skipped";
          actualHumanReview = "billing review required before retry";
          await mark({
            replayRunId,
            stepKey: "ingest_277ca",
            stepLabel: "Fetch and ingest 277CA",
            expected: expected277caStatus,
            actual: "skipped after 999 rejection",
            status: expected277caStatus === "skipped" ? "skipped" : "failed",
          });
          await mark({
            replayRunId,
            stepKey: "ingest_835",
            stepLabel: "Fetch and ingest 835",
            expected: expected835Status,
            actual: "skipped after 999 rejection",
            status: expected835Status === "skipped" ? "skipped" : "failed",
          });
        } else {
          ack277ca = await fetch277ca({
            actorClerkUserId,
            batchId: prepared.batchId,
            scenarioKey: selectedScenario.mockKey,
          });
          actual277caStatus = ack277ca.status;
          const rejectedClaim = ack277ca.claimStatuses.some(
            (row: { status: string }) => row.status === "rejected",
          );
          const pendingClaim = ack277ca.claimStatuses.some(
            (row: { status: string }) => row.status === "pending",
          );
          if (rejectedClaim) {
            actualClaimStatus = "rejected_by_clearinghouse";
            actualHumanReview = selectedScenario.expectedHumanReview;
          } else if (pendingClaim) {
            actualClaimStatus = "awaiting_claim_ack";
          } else {
            actualClaimStatus = "accepted_by_clearinghouse";
          }
          actualBatchStatus =
            ack277ca.status === "partial"
              ? "partially_accepted"
              : actualBatchStatus;
          await mark({
            replayRunId,
            stepKey: "ingest_277ca",
            stepLabel: "Fetch and ingest 277CA",
            expected: expected277caStatus,
            actual: `${ack277ca.status}: ${ack277ca.claimStatuses
              .map((row: { externalClaimId: string; status: string }) =>
                `${row.externalClaimId}=${row.status}`,
              )
              .join(", ")}`,
            status: ack277ca.status === expected277caStatus ? "passed" : "failed",
            errorMessage:
              ack277ca.status === expected277caStatus
                ? undefined
                : "277CA status differed from scenario expectation.",
          });

          if (rejectedClaim || pendingClaim) {
            actual835Status = "skipped";
            await mark({
              replayRunId,
              stepKey: "ingest_835",
              stepLabel: "Fetch and ingest 835",
              expected: expected835Status,
              actual: rejectedClaim
                ? "skipped after 277CA rejection"
                : "skipped while 277CA pending",
              status: expected835Status === "skipped" ? "skipped" : "failed",
            });
          } else {
            era835 = await fetch835({
              actorClerkUserId,
              batchId: prepared.batchId,
              scenarioKey: selectedScenario.mockKey,
            });
            if (era835.remittanceReportId) {
              setRemittanceReportId(era835.remittanceReportId as RemittanceReportId);
            }
            actual835Status = era835.status;
            actualBatchStatus = era835.status === "posted" ? "completed" : "review";
            const lineSummary = era835.lines
              .map(
                (line: {
                  externalClaimId: string;
                  status: string;
                  patientResponsibilityCents?: number | null;
                }) =>
                  `${line.externalClaimId}=${line.status}/PR=${line.patientResponsibilityCents ?? 0}`,
              )
              .join(", ");
            if (era835.lines.some((line: { status: string }) => line.status === "paid")) {
              actualClaimStatus = "paid";
            }
            if (
              era835.lines.some((line: { status: string }) => line.status === "partial")
            ) {
              actualClaimStatus = "accepted_by_payer with patient responsibility";
            }
            if (
              era835.lines.some((line: { status: string }) => line.status === "denied")
            ) {
              actualClaimStatus = "denied";
              actualHumanReview = selectedScenario.expectedHumanReview;
            }
            if (
              era835.lines.some((line: { status: string }) =>
                ["unmatched", "overpayment", "review"].includes(line.status),
              )
            ) {
              actualHumanReview = selectedScenario.expectedHumanReview;
            }
            const expected835Matches =
              expected835Status === era835.status ||
              (expected835Status === "posted: denied" &&
                era835.lines.some((line: { status: string }) => line.status === "denied")) ||
              (expected835Status === "review" && era835.status === "review");
            await mark({
              replayRunId,
              stepKey: "ingest_835",
              stepLabel: "Fetch and ingest 835",
              expected: expected835Status,
              actual: `${era835.status}: ${lineSummary}`,
              status: expected835Matches ? "passed" : "failed",
              errorMessage: expected835Matches
                ? undefined
                : "835 status differed from scenario expectation.",
            });
          }
        }

        if (era835?.remittanceReportId && selectedScenario.denialLane) {
          const handoff = await createDenials({
            actorClerkUserId,
            remittanceReportId: era835.remittanceReportId as RemittanceReportId,
          });
          await mark({
            replayRunId,
            stepKey: "denial_handoff",
            stepLabel: "Create denial or recovery handoff",
            expected: selectedScenario.expectedHumanReview,
            actual: compactJson(handoff),
            status: "passed",
          });
        } else {
          await mark({
            replayRunId,
            stepKey: "denial_handoff",
            stepLabel: "Create denial or recovery handoff",
            expected: selectedScenario.denialLane ?? "not applicable",
            actual: "not applicable for this scenario",
            status: "skipped",
          });
        }

        const patientResponsibility =
          era835?.lines?.reduce(
            (total: number, line: { patientResponsibilityCents?: number | null }) =>
              total + (line.patientResponsibilityCents ?? 0),
            0,
          ) ?? 0;
        await mark({
          replayRunId,
          stepKey: "patient_responsibility",
          stepLabel: "Verify patient responsibility",
          expected:
            selectedScenario.mockKey === "payer_partial_patient_resp_835"
              ? "patient responsibility greater than zero"
              : "zero or not applicable unless ERA says otherwise",
          actual: `${patientResponsibility} cents`,
          status:
            selectedScenario.mockKey === "payer_partial_patient_resp_835"
              ? patientResponsibility > 0
                ? "passed"
                : "failed"
              : "passed",
        });

        await mark({
          replayRunId,
          stepKey: "agent_inbox_escalation",
          stepLabel: "Verify human review gate",
          expected: selectedScenario.expectedHumanReview,
          actual: actualHumanReview,
          status:
            !requiresImmediateHumanReview(selectedScenario)
              ? actualHumanReview === "not_required"
                ? "skipped"
                : "failed"
              : actualHumanReview === "not_required"
                ? "failed"
                : "passed",
        });

        const costStep = (await recordReplayAgentCostStep({
          actorClerkUserId,
          replayRunId,
          batchId: prepared.batchId,
        })) as { status: ReplayStepStatus; rowCount: number };
        if (costStep.status === "failed") failedStepCount += 1;

        const runStatus: ReplayRunStatus =
          failedStepCount > 0
            ? "failed"
            : "passed";
        await completeReplayRun({
          actorClerkUserId,
          replayRunId,
          status: runStatus,
          actualBatchStatus,
          actualClaimStatus,
          actual999Status,
          actual277caStatus,
          actual835Status,
          actualHumanReview,
          notes: `Persisted QA run for ${selectedScenario.label}.`,
        });
        return { replayRunId, prepared, submit, ack999, ack277ca, era835, runStatus };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Replay run failed.";
        failedStepCount += 1;
        await saveReplayStep({
          replayRunId,
          stepKey: "fatal_error",
          stepLabel: "Replay scenario error",
          expected: "scenario completes without runtime errors",
          actual: message,
          status: "failed",
          errorMessage: message,
        });
        await completeReplayRun({
          actorClerkUserId,
          replayRunId,
          status: "failed",
          actualBatchStatus,
          actualClaimStatus,
          actual999Status,
          actual277caStatus,
          actual835Status,
          actualHumanReview,
          notes: message,
        });
        throw error;
      }
    });
  }

  async function handleCreateDenialWorkItem() {
    const id =
      remittanceReportId ??
      ((latestRemittanceReport?._id ?? null) as RemittanceReportId | null);
    if (!id) {
      setLastResult("No remittance report is available for denial handoff.");
      return;
    }
    await withBusy("denial", async () =>
      createDenials({ actorClerkUserId, remittanceReportId: id }),
    );
  }

  function downloadTextFile(filename: string, contents: string, type = "text/plain") {
    const blob = new Blob([contents], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopy837PPreview() {
    if (!payloadPreview) {
      setLastResult("Generate the safe 837P preview before copying it.");
      return;
    }
    await navigator.clipboard.writeText(payloadPreview);
    setLastResult("Copied safe synthetic 837P preview to clipboard.");
  }

  function handleDownload837PPreview() {
    if (!payloadPreview) {
      setLastResult("Generate the safe 837P preview before downloading it.");
      return;
    }
    const claimPart = safeFilePart(
      selectedSynthetic?.externalClaimId ?? lifecycle?.claim?.externalClaimId,
    );
    downloadTextFile(
      `${claimPart}-safe-837p-preview.txt`,
      [
        "TEST DATA ONLY - SAFE 837P PREVIEW",
        "Not production-compliant EDI. External validation required.",
        "",
        payloadPreview,
      ].join("\n"),
      "text/plain",
    );
    setLastResult("Downloaded safe synthetic 837P preview file.");
  }

  function handleDownloadQaReport() {
    if (!latestReplayRun) {
      setLastResult("Run a scenario before downloading a QA report.");
      return;
    }
    const report = {
      testDataOnly: true,
      generatedAt: new Date().toISOString(),
      scenario: {
        key: selectedScenario.key,
        label: selectedScenario.label,
        mockKey: selectedScenario.mockKey,
        syntheticKey: selectedScenario.syntheticKey,
        description: selectedScenario.description,
      },
      latestRun: latestReplayRun,
      steps: replayRunDetail?.steps ?? [],
      selectedClaim: selectedSynthetic
        ? {
            externalClaimId: selectedSynthetic.externalClaimId,
            claimId: selectedSynthetic.claimId ? String(selectedSynthetic.claimId) : null,
            status: selectedSynthetic.status,
            payerName: selectedSynthetic.payerName,
            testOnly: selectedSynthetic.testOnly,
          }
        : null,
      currentBatchId: batchId ? String(batchId) : null,
      currentRemittanceReportId: remittanceReportId
        ? String(remittanceReportId)
        : null,
      note:
        "Synthetic Replay Lab QA report. Do not use this export for real PHI or production claim evidence.",
    };
    const runPart = safeFilePart(`${selectedScenario.key}-${latestReplayRun.status}`);
    downloadTextFile(
      `${runPart}-qa-report.json`,
      JSON.stringify(report, null, 2),
      "application/json",
    );
    setLastResult("Downloaded synthetic Replay Lab QA report.");
  }

  function resetLocal() {
    setBatchId(null);
    setRemittanceReportId(null);
    setPayloadPreview("");
    setValidationPreview("");
    setOptumValidationPreview("");
    setScrubPreview("");
    setClaraScrubPreview("");
    setLastResult("");
  }

  return (
    <div className="min-w-0 space-y-5 overflow-x-hidden">
      <Card className="border-amber-200 bg-amber-50/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-amber-700" aria-hidden="true" />
              <Badge variant="secondary">TEST MODE ONLY</Badge>
              <Badge variant="outline">Mode: {clearinghouseMode}</Badge>
              <Badge variant="outline">Vendor: {clearinghouseVendor}</Badge>
            </div>
            <p className="text-sm text-amber-900">
              Synthetic claims only. The lab is disabled when production mode is active
              or claim test-only mode is off.
            </p>
          </div>
          {disabled ? (
            <Badge variant="destructive">Replay actions disabled</Badge>
          ) : (
            <Badge className="bg-emerald-600">Sandbox-safe</Badge>
          )}
        </div>
      </Card>

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.3fr)]">
        <section className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Scenario setup</h2>
            </div>
            <div className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label>Scenario picker</Label>
                <Select
                  value={selectedScenarioKey}
                  onValueChange={(value) => {
                    setSelectedScenarioKey(value);
                    setSelectedClaimId(null);
                    resetLocal();
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {replayScenarios.map((scenario) => (
                      <SelectItem key={scenario.key} value={scenario.key}>
                        {scenario.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Expected: {selectedScenario.expected}
                </p>
                <div className="grid min-w-0 gap-2 rounded-md border bg-muted/30 p-3 text-xs">
                  <p className="text-muted-foreground">
                    {selectedScenario.description}
                  </p>
                  <div className="grid min-w-0 gap-1 sm:grid-cols-2">
                    <span className="min-w-0 break-words">
                      <span className="font-medium">999:</span>{" "}
                      {selectedScenario.expected999}
                    </span>
                    <span className="min-w-0 break-words">
                      <span className="font-medium">277CA:</span>{" "}
                      {selectedScenario.expected277ca}
                    </span>
                    <span className="min-w-0 break-words">
                      <span className="font-medium">835:</span>{" "}
                      {selectedScenario.expected835}
                    </span>
                    <span className="min-w-0 break-words">
                      <span className="font-medium">Human review:</span>{" "}
                      {selectedScenario.expectedHumanReview}
                    </span>
                  </div>
                </div>
                <div className="grid gap-3 rounded-md border bg-background p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">Latest persisted QA run</p>
                      <p className="text-muted-foreground">
                        {latestReplayRun
                          ? `Started ${fmtTime(latestReplayRun.startedAt)}`
                          : "No QA run has been recorded for this scenario yet."}
                      </p>
                    </div>
                    <Badge variant={runBadgeVariant(latestReplayRun?.status)}>
                      {latestReplayRun?.status ?? "not run"}
                    </Badge>
                  </div>
                  {latestReplayRun ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <span>
                        <span className="font-medium">Batch:</span>{" "}
                        {latestReplayRun.expectedBatchStatus ?? "-"} {"->"}{" "}
                        {latestReplayRun.actualBatchStatus ?? "-"}
                      </span>
                      <span>
                        <span className="font-medium">Claim:</span>{" "}
                        {latestReplayRun.expectedClaimStatus ?? "-"} {"->"}{" "}
                        {latestReplayRun.actualClaimStatus ?? "-"}
                      </span>
                      <span>
                        <span className="font-medium">999:</span>{" "}
                        {latestReplayRun.expected999Status ?? "-"} {"->"}{" "}
                        {latestReplayRun.actual999Status ?? "-"}
                      </span>
                      <span>
                        <span className="font-medium">277CA:</span>{" "}
                        {latestReplayRun.expected277caStatus ?? "-"} {"->"}{" "}
                        {latestReplayRun.actual277caStatus ?? "-"}
                      </span>
                      <span>
                        <span className="font-medium">835:</span>{" "}
                        {latestReplayRun.expected835Status ?? "-"} {"->"}{" "}
                        {latestReplayRun.actual835Status ?? "-"}
                      </span>
                      <span>
                        <span className="font-medium">Human review:</span>{" "}
                        {latestReplayRun.expectedHumanReview ?? "-"} {"->"}{" "}
                        {latestReplayRun.actualHumanReview ?? "-"}
                      </span>
                    </div>
                  ) : null}
                  {replayRunDetail?.steps?.some((step) => step.status === "failed") ? (
                    <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-2">
                      <p className="font-medium text-destructive">Failed steps</p>
                      {replayRunDetail.steps
                        .filter((step) => step.status === "failed")
                        .map((step) => (
                          <div key={String(step._id)} className="space-y-1">
                            <p className="font-medium">{step.stepLabel}</p>
                            <p>
                              Expected: {step.expected ?? "-"} | Actual:{" "}
                              {step.actual ?? "-"}
                            </p>
                            {step.errorMessage ? (
                              <p className="text-destructive">{step.errorMessage}</p>
                            ) : null}
                          </div>
                        ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Synthetic claim selector</Label>
                <Select
                  value={selectedClaimId ?? selectedSynthetic?.claimId ?? ""}
                  onValueChange={(value) => {
                    setSelectedClaimId(value as ClaimId);
                    resetLocal();
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Seed scenarios first" />
                  </SelectTrigger>
                  <SelectContent>
                    {(syntheticRows ?? [])
                      .filter((row) => row.claimId)
                      .map((row) => (
                        <SelectItem key={String(row.claimId)} value={String(row.claimId)}>
                          {row.label} - {row.externalClaimId}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Claim</span>
                    <span>{selectedSynthetic?.externalClaimId ?? "not seeded"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Payer</span>
                    <span>{selectedSynthetic?.payerName ?? "-"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Status</span>
                    <span>{selectedSynthetic?.status ?? "-"}</span>
                  </div>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Button onClick={handleSeed} disabled={disabled || Boolean(busy)} variant="outline">
                  <RefreshCcw className="mr-2 size-4" aria-hidden="true" />
                  Seed scenarios
                </Button>
                <Button onClick={handleRunScenario} disabled={disabled || Boolean(busy)}>
                  <Play className="mr-2 size-4" aria-hidden="true" />
                  Run selected scenario
                </Button>
                <Button onClick={resetLocal} disabled={Boolean(busy)} variant="outline">
                  Reset selected scenario
                </Button>
                <Button
                  onClick={handleCreateDenialWorkItem}
                  disabled={disabled || Boolean(busy) || !denied}
                  variant="outline"
                >
                  Create denial work item
                </Button>
                {activeClaimId ? (
                  <Button asChild variant="outline">
                    <Link href={`/staff/billing/claims/${String(activeClaimId)}`}>
                      <ExternalLink className="mr-2 size-4" aria-hidden="true" />
                      Open claim
                    </Link>
                  </Button>
                ) : (
                  <Button disabled variant="outline">
                    <ExternalLink className="mr-2 size-4" aria-hidden="true" />
                    Open claim
                  </Button>
                )}
                <Button
                  onClick={handleDownloadQaReport}
                  disabled={!latestReplayRun}
                  variant="outline"
                >
                  <Download className="mr-2 size-4" aria-hidden="true" />
                  Download QA run report
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Step controls</h2>
            </div>
            <div className="mt-4 grid gap-2">
              <Button onClick={handlePrepare} disabled={disabled || Boolean(busy)} variant="outline">
                Run local replay scrub / Generate 837P
              </Button>
              <Button
                onClick={handleClaraScrubLoop}
                disabled={disabled || Boolean(busy)}
                variant="outline"
              >
                Run Clara scrub loop
              </Button>
              <Button onClick={handleSubmitMock} disabled={disabled || Boolean(busy)} variant="outline">
                Submit to Mock Clearinghouse
              </Button>
              <Button onClick={handle999} disabled={disabled || Boolean(busy)} variant="outline">
                Fetch/Ingest 999
              </Button>
              <Button onClick={handle277ca} disabled={disabled || Boolean(busy)} variant="outline">
                Fetch/Ingest 277CA
              </Button>
              <Button onClick={handle835} disabled={disabled || Boolean(busy)} variant="outline">
                Fetch/Ingest 835
              </Button>
              <OptumSandboxValidationButton
                claimId={activeClaimId}
                configured={optumSandboxReadiness.ready}
                disabled={disabled || Boolean(busy)}
                compact
                onResult={(result) => {
                  const text = compactJson(result);
                  setOptumValidationPreview(text);
                  setLastResult(text);
                }}
              />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Local replay scrub only checks fixture readiness for 837P preview.
              Clara scrub loop runs the real two-attempt scrubber/repair routing
              and may create human-review escalation records for unsafe issues.
            </p>
            {busy ? (
              <p className="mt-3 text-xs text-muted-foreground">Running {busy}...</p>
            ) : null}
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Optum Sandbox Readiness</h2>
              <Badge
                variant={optumSandboxReadiness.ready ? "default" : "secondary"}
              >
                {optumSandboxReadiness.ready
                  ? "sandbox ready"
                  : optumSandboxReadiness.state.replaceAll("_", " ")}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {optumSandboxReadiness.summary} This check does not call Optum or
              display secrets.
            </p>
            <div className="mt-4 grid gap-2 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <span>
                  <span className="font-medium">Mode:</span>{" "}
                  {optumSandboxReadiness.mode}
                </span>
                <span>
                  <span className="font-medium">Vendor:</span>{" "}
                  {optumSandboxReadiness.vendor}
                </span>
                <span>
                  <span className="font-medium">Test-only:</span>{" "}
                  {optumSandboxReadiness.claimsTestOnly ? "true" : "false"}
                </span>
                <span>
                  <span className="font-medium">Production blocked:</span>{" "}
                  {optumSandboxReadiness.productionBlocked ? "yes" : "no"}
                </span>
                <span>
                  <span className="font-medium">Optum env:</span>{" "}
                  {optumSandboxReadiness.optumEnv ?? "unset"}
                </span>
                <span>
                  <span className="font-medium">Credentials:</span>{" "}
                  {optumSandboxReadiness.clientIdPresent ? "client id present" : "client id missing"}
                  {", "}
                  {optumSandboxReadiness.clientSecretPresent
                    ? "secret present"
                    : "secret missing"}
                </span>
              </div>
              <div className="grid gap-2">
                {optumSandboxReadiness.checks.map((check) => (
                  <div
                    key={check.key}
                    className="flex items-start justify-between gap-3 rounded-md border p-2"
                  >
                    <div>
                      <p className="font-medium">{check.label}</p>
                      <p className="text-muted-foreground">{check.detail}</p>
                    </div>
                    <Badge variant={check.ok ? "default" : "destructive"}>
                      {check.ok ? "ok" : "blocked"}
                    </Badge>
                  </div>
                ))}
              </div>
              <div className="rounded-md border bg-muted/30 p-3">
                <p className="font-medium">Last validation result</p>
                {latestOptumValidation ? (
                  <div className="mt-1 space-y-1 text-muted-foreground">
                    <p>
                      {latestOptumValidation.responseStatus ?? "unknown"} at{" "}
                      {fmtTime(latestOptumValidation.createdAt)}
                    </p>
                    <p>
                      Trace:{" "}
                      {latestOptumValidation.externalTransactionId ??
                        "not returned"}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-muted-foreground">
                    No Optum validation transaction recorded for the selected
                    synthetic claim.
                  </p>
                )}
              </div>
            </div>
          </Card>
        </section>

        <section className="min-w-0 space-y-4">
          <div className="grid min-w-0 gap-3 md:grid-cols-3">
            <StepCard title="Batch status" status={batchDetail?.batch?.status}>
              {batchDetail?.batch?.batchControlNumber ?? "No batch generated yet."}
            </StepCard>
            <StepCard title="Claim status" status={lifecycle?.claim?.status}>
              {lifecycle?.claim?.externalClaimId ?? selectedSynthetic?.externalClaimId ?? "-"}
            </StepCard>
            <StepCard title="Remittance result" status={latestRemittanceLine?.status}>
              Paid {money(latestRemittanceLine?.paidCents)} - Patient balance{" "}
              {money(patientBalanceCents)}
            </StepCard>
          </div>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <FileCheck2 className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">837P preview and local validation</h2>
            </div>
            <div className="mt-4 grid min-w-0 gap-3 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Safe 837P preview</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleCopy837PPreview}
                      disabled={!payloadPreview}
                    >
                      <Copy className="mr-2 size-3.5" aria-hidden="true" />
                      Copy
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleDownload837PPreview}
                      disabled={!payloadPreview}
                    >
                      <Download className="mr-2 size-3.5" aria-hidden="true" />
                      Download
                    </Button>
                  </div>
                </div>
                <Textarea
                  readOnly
                  value={payloadPreview}
                  placeholder="Generate a test 837P payload to view its safe preview."
                  className="min-h-36 break-all font-mono text-xs"
                />
              </div>
              <div className="space-y-2">
                <Label>Local validation result</Label>
                <Textarea
                  readOnly
                  value={validationPreview}
                  placeholder="Local structural validation output appears here."
                  className="min-h-36 break-all font-mono text-xs"
                />
              </div>
            </div>
            <div className="mt-3 space-y-2">
              <Label>Local replay scrub result</Label>
              <Textarea
                readOnly
                value={scrubPreview}
                placeholder="Local replay scrub result appears after preparation. This is not Clara's full two-attempt repair loop."
                className="min-h-24 break-all font-mono text-xs"
              />
            </div>
            <div className="mt-3 space-y-2">
              <Label>Clara scrub loop result</Label>
              <Textarea
                readOnly
                value={claraScrubPreview}
                placeholder="Run Clara scrub loop to see status, repair attempts, repairs applied, failure reasons, and escalation id."
                className="min-h-28 break-all font-mono text-xs"
              />
            </div>
            <div className="mt-3 space-y-2">
              <Label>Optum sandbox validation</Label>
              <Textarea
                readOnly
                value={optumValidationPreview}
                placeholder="Optum sandbox validation result appears here when configured. This is not payer submission."
                className="min-h-24 break-all font-mono text-xs"
              />
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Claim lifecycle timeline</h2>
            </div>
            <div className="mt-4 space-y-2">
              {lifecycle?.timeline?.length ? (
                lifecycle.timeline.map((item: TimelineItem) => (
                  <div
                    key={`${item.type}-${item.recordId}`}
                    className="grid min-w-0 gap-2 rounded-md border p-3 text-sm md:grid-cols-[minmax(0,170px)_minmax(0,170px)_minmax(0,1fr)]"
                  >
                    <span className="text-muted-foreground">{fmtTime(item.at)}</span>
                    <span className="min-w-0 break-words">{item.type}</span>
                    <span className="min-w-0 break-words font-medium">{item.label}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  Timeline will show built, scrubbed, generated, submitted, 999, 277CA,
                  835, and payment or denial events after a run.
                </p>
              )}
            </div>
          </Card>

          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-amber-600" aria-hidden="true" />
                <h2 className="text-sm font-semibold">Denial / appeal handoff</h2>
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  Lane:{" "}
                  <span className="font-medium">
                    {selectedScenario.denialLane ?? "No denial expected"}
                  </span>
                </p>
                <p className="text-muted-foreground">
                  Human review remains required for ambiguous subscriber, coding,
                  authorization, refund, write-off, and overpayment decisions.
                </p>
                <StatusPill value={denied ? "denied" : "not denied"} />
              </div>
            </Card>

            <Card className="p-4">
              <h2 className="text-sm font-semibold">Audit / action log preview</h2>
              <div className="mt-3 space-y-2 text-xs">
                {auditPreview?.auditEvents?.slice(0, 5).map((row, index) => (
                  <div key={`${row.action}-${index}`} className="rounded-md border p-2">
                    <div className="font-medium">{row.action}</div>
                    <div className="text-muted-foreground">{fmtTime(row.createdAt)}</div>
                  </div>
                ))}
                {auditPreview?.agentActions?.slice(0, 5).map((row, index) => (
                  <div key={`${row.workflowKey}-${index}`} className="rounded-md border p-2">
                    <div className="font-medium">
                      {row.workerSlug} - {row.workflowKey}
                    </div>
                    <div className="text-muted-foreground">
                      {row.outcome} - {row.costCents} cents
                    </div>
                  </div>
                ))}
                {auditPreview?.agentCost?.slice(0, 5).map((row, index) => (
                  <div
                    key={`${row.workflowKey}-cost-${index}`}
                    className="rounded-md border p-2"
                  >
                    <div className="font-medium">
                      Cost - {row.workerSlug} - {row.workflowKey}
                    </div>
                    <div className="text-muted-foreground">
                      {row.vendor ?? "unknown vendor"} - {row.outcome} -{" "}
                      {row.costCents} cents
                    </div>
                  </div>
                ))}
                {!auditPreview?.auditEvents?.length &&
                !auditPreview?.agentActions?.length &&
                !auditPreview?.agentCost?.length ? (
                  <p className="text-muted-foreground">No replay audit rows yet.</p>
                ) : null}
              </div>
            </Card>
          </div>

          <Card className="p-4">
            <h2 className="text-sm font-semibold">Last action result</h2>
            <Textarea
              readOnly
              value={lastResult}
              placeholder="Action responses and errors appear here."
              className="mt-3 min-h-40 break-all font-mono text-xs"
            />
          </Card>
        </section>
      </div>
    </div>
  );
}
