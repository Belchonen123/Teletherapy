import { z } from "zod";
import {
  build837PTestPayload,
  hashX12Payload,
  validate837PLocal,
} from "../x12/index";
import { claimReadinessFromFindings } from "../billing/claim-scrubber";
import { classifyDenialReason } from "../billing/denial-classifier";
import {
  assertNoProductionSubmission,
  getClearinghouseMode,
  getConfiguredClearinghouseVendor,
  requireSyntheticClaimMode,
} from "../clearinghouse/config";
import type { ToolDefinition } from "./types";

const passthroughObject = z.object({}).passthrough();

type ToolInput = z.infer<typeof passthroughObject>;
type ToolOutput = { status: "stubbed"; toolSlug: string };

function stubTool(
  slug: string,
  name: string,
  description: string,
  options: Pick<
    ToolDefinition<ToolInput, ToolOutput>,
    | "ownerWorker"
    | "implementationStatus"
    | "sideEffectType"
    | "riskClass"
    | "requiresApproval"
    | "enabled"
  >,
): ToolDefinition<ToolInput, ToolOutput> {
  return {
    slug,
    name,
    description,
    inputSchema: passthroughObject,
    outputSchema: z.object({
      status: z.literal("stubbed"),
      toolSlug: z.string(),
    }),
    ...options,
    invoke: async () => ({ status: "stubbed", toolSlug: slug }),
  };
}

function notImplementedTool(
  slug: string,
  name: string,
  description: string,
  options: Pick<
    ToolDefinition<ToolInput, ToolOutput>,
    | "ownerWorker"
    | "implementationStatus"
    | "sideEffectType"
    | "riskClass"
    | "requiresApproval"
    | "enabled"
  >,
): ToolDefinition<ToolInput, ToolOutput> {
  return {
    ...stubTool(slug, name, description, options),
    invoke: async () => {
      throw new Error(`${slug} not implemented.`);
    },
  };
}

function realTool<I, O>(
  definition: Omit<ToolDefinition<I, O>, "invoke"> & {
    invoke: ToolDefinition<I, O>["invoke"];
  },
): ToolDefinition<I, O> {
  return definition;
}

const scrubFindingSchema = z.object({
  severity: z.union([z.literal("blocker"), z.literal("warning")]),
  code: z.string(),
  message: z.string(),
  chargeId: z.string().optional(),
  suggestedFix: z.string().optional(),
});

const serviceLineSchema = z.object({
  chargeId: z.string().optional(),
  serviceDateUtcMs: z.number(),
  cpt: z.string(),
  icd10: z.array(z.string()).optional(),
  modifiers: z.array(z.string()).optional(),
  placeOfService: z.string().nullable().optional(),
  authNumber: z.string().nullable().optional(),
  chargeAmountCents: z.number().nullable().optional(),
});

const build837InputSchema = z.object({
  claimControlNumber: z.union([z.string(), z.number()]).optional(),
  batchControlNumber: z.union([z.string(), z.number()]).optional(),
  claimFrequencyCode: z.union([z.literal("1"), z.literal("7")]).optional(),
  originalClaimControlNumber: z.string().nullable().optional(),
  serviceLines: z.array(serviceLineSchema).min(1),
  billingProviderName: z.string().optional(),
  billingProviderNpi: z.string().optional(),
  receiverName: z.string().optional(),
});

const boundedConvexWriteOutputSchema = z.object({
  status: z.literal("requires_convex_mutation"),
  acceptedByRegistry: z.boolean(),
  toolSlug: z.string(),
  reason: z.string(),
});

const batchToolInputSchema = z.object({
  batchId: z.string().min(1),
  scenarioKey: z.string().optional(),
});

const ackToolInputSchema = batchToolInputSchema.extend({
  rawX12: z.string().optional(),
  payloadJson: z.string().optional(),
});

const humanEscalationInputSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  riskClass: z.union([
    z.literal("clinical"),
    z.literal("identity"),
    z.literal("billing"),
    z.literal("coverage"),
    z.literal("legal"),
    z.literal("technical"),
    z.literal("compliance"),
  ]),
  urgency: z.union([
    z.literal("routine"),
    z.literal("same_day"),
    z.literal("urgent"),
  ]),
  summary: z.string().min(1),
  evidenceJson: z.string().min(2),
  recommendedAction: z.string().min(1),
  assignedRole: z.string().min(1),
});

export const toolRegistry = {
  run_eligibility: stubTool(
    "run_eligibility",
    "Run eligibility",
    "Adapter placeholder for eligibility verification.",
    {
      ownerWorker: "ezra",
      implementationStatus: "stub",
      sideEffectType: "external_call",
      riskClass: "coverage",
      requiresApproval: false,
      enabled: false,
    },
  ),
  check_authorization_status: stubTool(
    "check_authorization_status",
    "Check authorization status",
    "Reviews authorization coverage, remaining units, and expiration risk.",
    {
      ownerWorker: "ezra",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "coverage",
      requiresApproval: false,
      enabled: false,
    },
  ),
  draft_authorization_request: stubTool(
    "draft_authorization_request",
    "Draft authorization request",
    "Creates a human-reviewed prior authorization draft.",
    {
      ownerWorker: "ezra",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "coverage",
      requiresApproval: true,
      enabled: false,
    },
  ),
  create_video_room: stubTool(
    "create_video_room",
    "Create video room",
    "Adapter placeholder for creating a session video room.",
    {
      ownerWorker: "nora",
      implementationStatus: "stub",
      sideEffectType: "external_call",
      riskClass: "technical",
      requiresApproval: false,
      enabled: false,
    },
  ),
  rank_matches: stubTool(
    "rank_matches",
    "Rank therapist matches",
    "Ranks therapists for a patient using sandbox matching rules.",
    {
      ownerWorker: "nora",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "technical",
      requiresApproval: false,
      enabled: false,
    },
  ),
  schedule_visit_reminders: stubTool(
    "schedule_visit_reminders",
    "Schedule visit reminders",
    "Queues appointment reminders through the existing reminder scheduler.",
    {
      ownerWorker: "nora",
      implementationStatus: "stub",
      sideEffectType: "notify",
      riskClass: "compliance",
      requiresApproval: false,
      enabled: false,
    },
  ),
  send_sms: stubTool("send_sms", "Send SMS", "Adapter placeholder for SMS.", {
    ownerWorker: "maya",
    implementationStatus: "stub",
    sideEffectType: "notify",
    riskClass: "compliance",
    requiresApproval: false,
    enabled: false,
  }),
  send_email: stubTool(
    "send_email",
    "Send email",
    "Adapter placeholder for email delivery.",
    {
      ownerWorker: "nora",
      implementationStatus: "stub",
      sideEffectType: "notify",
      riskClass: "compliance",
      requiresApproval: false,
      enabled: false,
    },
  ),
  draft_prior_auth_narrative: stubTool(
    "draft_prior_auth_narrative",
    "Draft prior authorization narrative",
    "Drafts a human-reviewed authorization narrative.",
    {
      ownerWorker: "clara",
      implementationStatus: "stub",
      sideEffectType: "none",
      riskClass: "billing",
      requiresApproval: true,
      enabled: false,
    },
  ),
  score_phq9: stubTool("score_phq9", "Score PHQ-9", "Scores PHQ-9 input.", {
    ownerWorker: "iris",
    implementationStatus: "stub",
    sideEffectType: "write",
    riskClass: "clinical",
    requiresApproval: false,
    enabled: false,
  }),
  score_gad7: stubTool("score_gad7", "Score GAD-7", "Scores GAD-7 input.", {
    ownerWorker: "iris",
    implementationStatus: "stub",
    sideEffectType: "write",
    riskClass: "clinical",
    requiresApproval: false,
    enabled: false,
  }),
  score_cssrs: stubTool(
    "score_cssrs",
    "Score C-SSRS",
    "Scores C-SSRS input.",
    {
      ownerWorker: "iris",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "clinical",
      requiresApproval: false,
      enabled: false,
    },
  ),
  run_crisis_classifier: stubTool(
    "run_crisis_classifier",
    "Run crisis classifier",
    "Classifies crisis risk for human review.",
    {
      ownerWorker: "maya",
      implementationStatus: "stub",
      sideEffectType: "clinical",
      riskClass: "clinical",
      requiresApproval: true,
      enabled: false,
    },
  ),
  draft_soap_note: stubTool(
    "draft_soap_note",
    "Draft SOAP note",
    "Drafts clinical note content for clinician sign-off.",
    {
      ownerWorker: "scribe",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "clinical",
      requiresApproval: true,
      enabled: false,
    },
  ),
  build_claim: realTool({
    slug: "build_claim",
    name: "Build claim",
    description:
      "Approval-gated wrapper for existing Convex claim-build mutations.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z
      .object({
        noteId: z.string().optional(),
        chargeIds: z.array(z.string()).optional(),
        claimId: z.string().optional(),
      })
      .passthrough(),
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "build_claim",
      reason:
        "Claim building remains in Convex so role guards, audit rows, and claim events run atomically.",
    }),
  }),
  run_claim_scrubber: realTool({
    slug: "run_claim_scrubber",
    name: "Run claim scrubber",
    description:
      "Normalizes scrub findings into billing readiness without changing claims.",
    ownerWorker: "clara",
    implementationStatus: "implemented",
    inputSchema: z.object({ findings: z.array(scrubFindingSchema) }),
    outputSchema: z.object({
      status: z.union([
        z.literal("batch_ready"),
        z.literal("needs_review"),
        z.literal("blocked"),
      ]),
      blockerCount: z.number(),
      warningCount: z.number(),
      summary: z.string(),
    }),
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => claimReadinessFromFindings(input.findings),
  }),
  scrub_claim: realTool({
    slug: "scrub_claim",
    name: "Scrub claim",
    description:
      "Legacy alias for run_claim_scrubber. Normalizes scrub findings without changing claims.",
    ownerWorker: "clara",
    implementationStatus: "implemented",
    inputSchema: z.object({ findings: z.array(scrubFindingSchema) }),
    outputSchema: z.object({
      status: z.union([
        z.literal("batch_ready"),
        z.literal("needs_review"),
        z.literal("blocked"),
      ]),
      blockerCount: z.number(),
      warningCount: z.number(),
      summary: z.string(),
    }),
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => claimReadinessFromFindings(input.findings),
  }),
  apply_safe_claim_repair: realTool({
    slug: "apply_safe_claim_repair",
    name: "Apply safe claim repair",
    description:
      "Runner-visible wrapper for Clara's deterministic repair loop; durable repairs remain in Convex scrubThenRouteClaim.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z
      .object({
        claimId: z.string().min(1),
        requestedRepairKinds: z.array(z.string()).optional(),
      })
      .passthrough(),
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "apply_safe_claim_repair",
      reason:
        "Safe claim repairs must run inside Clara's Convex scrubThenRouteClaim mutation to enforce the two-attempt limit and audit every change.",
    }),
  }),
  queue_claim_batch: realTool({
    slug: "queue_claim_batch",
    name: "Queue claim batch",
    description:
      "Approval-gated wrapper for existing Convex batch queue mutations.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z.object({
      claimIds: z.array(z.string()).min(1),
      mode: z
        .union([
          z.literal("mock"),
          z.literal("optum_sandbox"),
          z.literal("stedi_test"),
          z.literal("availity_demo"),
          z.literal("production"),
        ])
        .default("mock"),
    }),
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "queue_claim_batch",
      reason:
        "Batch queueing must run inside Convex to preserve claim events and staff role guards.",
    }),
  }),
  group_claim_batch: realTool({
    slug: "group_claim_batch",
    name: "Group claim batch",
    description:
      "Legacy alias for queue_claim_batch. Approval-gated for billing staff.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z.object({ chargeIds: z.array(z.string()).optional() }).passthrough(),
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "group_claim_batch",
      reason:
        "Batch grouping remains in Convex until the worker mutations are fully runner-native.",
    }),
  }),
  generate_837p: realTool({
    slug: "generate_837p",
    name: "Generate 837P",
    description:
      "Builds a test-grade synthetic 837P payload and local structural validation result.",
    ownerWorker: "clara",
    implementationStatus: "implemented",
    inputSchema: build837InputSchema,
    outputSchema: z.object({
      payloadHash: z.string(),
      payloadPreview: z.string(),
      warnings: z.array(z.string()),
      validationOk: z.boolean(),
      validationErrors: z.array(z.string()),
      controlNumbers: z.object({
        interchangeControlNumber: z.string(),
        groupControlNumber: z.string(),
        transactionControlNumber: z.string(),
        claimControlNumber: z.string(),
        batchControlNumber: z.string(),
      }),
    }),
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => {
      const built = build837PTestPayload(input);
      const validation = validate837PLocal(built.payload);
      return {
        payloadHash: built.payloadHash,
        payloadPreview: built.payloadPreview,
        warnings: built.warnings,
        validationOk: validation.ok,
        validationErrors: validation.errors,
        controlNumbers: built.controlNumbers,
      };
    },
  }),
  validate_837p_local: realTool({
    slug: "validate_837p_local",
    name: "Validate 837P locally",
    description:
      "Runs test-grade local structural checks on a synthetic 837P payload without external calls.",
    ownerWorker: "clara",
    implementationStatus: "implemented",
    inputSchema: z.object({ payload: z.string().min(1) }),
    outputSchema: z.object({
      ok: z.boolean(),
      errors: z.array(z.string()),
      warnings: z.array(z.string()),
      payloadHash: z.string(),
    }),
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => {
      const validation = validate837PLocal(input.payload);
      return {
        ...validation,
        payloadHash: hashX12Payload(input.payload),
      };
    },
  }),
  validate_clearinghouse_sandbox: realTool({
    slug: "validate_clearinghouse_sandbox",
    name: "Validate clearinghouse sandbox",
    description:
      "Checks local clearinghouse test-only gates before sandbox validation.",
    ownerWorker: "clara",
    implementationStatus: "implemented",
    inputSchema: z.object({
      claimId: z.string().optional(),
      payloadHash: z.string().optional(),
    }),
    outputSchema: z.object({
      ready: z.boolean(),
      mode: z.string(),
      vendor: z.string(),
      syntheticOnly: z.boolean(),
      payloadHash: z.string().optional(),
    }),
    sideEffectType: "external_call",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => {
      const synthetic = requireSyntheticClaimMode();
      assertNoProductionSubmission();
      return {
        ready: true,
        mode: getClearinghouseMode(),
        vendor: getConfiguredClearinghouseVendor(),
        syntheticOnly: synthetic.claimsTestOnly,
        payloadHash: input.payloadHash,
      };
    },
  }),
  validate_optum_sandbox: realTool({
    slug: "validate_optum_sandbox",
    name: "Validate Optum sandbox",
    description:
      "Checks Optum sandbox safety gates only; actual validation persistence runs through Convex/server actions.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z.object({
      claimId: z.string().optional(),
      payloadHash: z.string().optional(),
    }),
    outputSchema: z.object({
      status: z.literal("requires_convex_mutation"),
      acceptedByRegistry: z.boolean(),
      toolSlug: z.string(),
      reason: z.string(),
    }),
    sideEffectType: "external_call",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation" as const,
      acceptedByRegistry: true,
      toolSlug: "validate_optum_sandbox",
      reason:
        "Optum sandbox validation must run through server/Convex gates so credentials, payload hashes, and safe result metadata are persisted.",
    }),
  }),
  submit_mock_clearinghouse: realTool({
    slug: "submit_mock_clearinghouse",
    name: "Submit mock clearinghouse",
    description:
      "Approval-gated wrapper for mock 837P submission through Convex lifecycle mutations.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: batchToolInputSchema,
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "submit_mock_clearinghouse",
      reason:
        "Mock submission changes claim lifecycle state and must run through Convex mutations.",
    }),
  }),
  ingest_999: realTool({
    slug: "ingest_999",
    name: "Ingest 999",
    description:
      "Approval-gated wrapper for 999 file acknowledgment ingestion.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: ackToolInputSchema,
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async (_ctx, input) => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "ingest_999",
      reason: `999 ingestion for batch ${input.batchId} must run in Convex to update batch and claim state.`,
    }),
  }),
  ingest_277ca: realTool({
    slug: "ingest_277ca",
    name: "Ingest 277CA",
    description:
      "Approval-gated wrapper for claim-level acknowledgment ingestion.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: ackToolInputSchema,
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async (_ctx, input) => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "ingest_277ca",
      reason: `277CA ingestion for batch ${input.batchId} must run in Convex to update claim delivery state.`,
    }),
  }),
  ingest_835: realTool({
    slug: "ingest_835",
    name: "Ingest 835",
    description:
      "Approval-gated wrapper for ERA posting and denial/patient-balance updates.",
    ownerWorker: "clara",
    implementationStatus: "requires_convex_mutation",
    inputSchema: ackToolInputSchema,
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "financial",
    riskClass: "billing",
    requiresApproval: true,
    enabled: true,
    invoke: async (_ctx, input) => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "ingest_835",
      reason: `835 ingestion for batch ${input.batchId} must run in Convex because it can alter balances and denial workflow.`,
    }),
  }),
  calculate_patient_responsibility: stubTool(
    "calculate_patient_responsibility",
    "Calculate patient responsibility",
    "Calculates patient balance from charge, payment, and write-off fields.",
    {
      ownerWorker: "clara",
      implementationStatus: "stub",
      sideEffectType: "financial",
      riskClass: "billing",
      requiresApproval: false,
      enabled: false,
    },
  ),
  draft_appeal: stubTool(
    "draft_appeal",
    "Draft appeal",
    "Drafts a denial appeal packet for review.",
    {
      ownerWorker: "dina",
      implementationStatus: "stub",
      sideEffectType: "none",
      riskClass: "billing",
      requiresApproval: true,
      enabled: false,
    },
  ),
  classify_denial: realTool({
    slug: "classify_denial",
    name: "Classify denial",
    description:
      "Classifies payer denial metadata into recovery categories without writing claim state.",
    ownerWorker: "dina",
    implementationStatus: "implemented",
    inputSchema: z.object({
      carcCodes: z.array(z.string()).nullable().optional(),
      rarcCodes: z.array(z.string()).nullable().optional(),
      denialCodesJson: z.string().nullable().optional(),
      reasonText: z.string().nullable().optional(),
      currentCategory: z.string().nullable().optional(),
    }),
    outputSchema: z.object({
      category: z.union([
        z.literal("eligibility"),
        z.literal("authorization"),
        z.literal("coding"),
        z.literal("documentation"),
        z.literal("medical_necessity"),
        z.literal("timely_filing"),
        z.literal("COB"),
        z.literal("duplicate"),
        z.literal("other"),
      ]),
      confidence: z.number(),
      evidence: z.array(z.string()),
    }),
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => classifyDenialReason(input),
  }),
  assemble_denial_evidence: realTool({
    slug: "assemble_denial_evidence",
    name: "Assemble denial evidence",
    description:
      "Runner-visible wrapper for Dina evidence assembly; durable packet creation remains in Convex.",
    ownerWorker: "dina",
    implementationStatus: "requires_convex_mutation",
    inputSchema: z
      .object({
        claimId: z.string().optional(),
        remittanceLineId: z.string().optional(),
      })
      .passthrough(),
    outputSchema: boundedConvexWriteOutputSchema,
    sideEffectType: "none",
    riskClass: "billing",
    requiresApproval: false,
    enabled: true,
    invoke: async () => ({
      status: "requires_convex_mutation",
      acceptedByRegistry: true,
      toolSlug: "assemble_denial_evidence",
      reason:
        "Evidence packets are assembled in Convex so claim, remittance, acknowledgment, and audit references stay consistent.",
    }),
  }),
  assemble_evidence_packet: stubTool(
    "assemble_evidence_packet",
    "Assemble evidence packet",
    "Collects claim, charge, authorization, note, and denial evidence for billing review.",
    {
      ownerWorker: "dina",
      implementationStatus: "stub",
      sideEffectType: "none",
      riskClass: "billing",
      requiresApproval: false,
      enabled: false,
    },
  ),
  recommend_recovery_path: stubTool(
    "recommend_recovery_path",
    "Recommend recovery path",
    "Recommends corrected claim, appeal, authorization follow-up, eligibility update, or write-off review.",
    {
      ownerWorker: "dina",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "billing",
      requiresApproval: true,
      enabled: false,
    },
  ),
  draft_procedural_memory: stubTool(
    "draft_procedural_memory",
    "Draft procedural memory",
    "Drafts a human-reviewed payer playbook update from denial outcomes.",
    {
      ownerWorker: "dina",
      implementationStatus: "stub",
      sideEffectType: "none",
      riskClass: "billing",
      requiresApproval: true,
      enabled: false,
    },
  ),
  book_appointment: stubTool(
    "book_appointment",
    "Book appointment",
    "Books an appointment through the scheduling adapter.",
    {
      ownerWorker: "nora",
      implementationStatus: "stub",
      sideEffectType: "write",
      riskClass: "technical",
      requiresApproval: false,
      enabled: false,
    },
  ),
  lookup_caller_by_phone: notImplementedTool(
    "lookup_caller_by_phone",
    "Lookup caller by phone",
    "Prompt 10 sandbox caller lookup.",
    {
      ownerWorker: "maya",
      implementationStatus: "disabled",
      sideEffectType: "none",
      riskClass: "identity",
      requiresApproval: false,
      enabled: false,
    },
  ),
  create_lead_from_call: notImplementedTool(
    "create_lead_from_call",
    "Create lead from call",
    "Prompt 10 sandbox lead creation.",
    {
      ownerWorker: "maya",
      implementationStatus: "disabled",
      sideEffectType: "write",
      riskClass: "identity",
      requiresApproval: false,
      enabled: false,
    },
  ),
  dispatch_intake_sms_sandbox: stubTool(
    "dispatch_intake_sms_sandbox",
    "Dispatch intake SMS sandbox",
    "Prompt 10 sandbox intake SMS dispatch.",
    {
      ownerWorker: "maya",
      implementationStatus: "stub",
      sideEffectType: "notify",
      riskClass: "compliance",
      requiresApproval: false,
      enabled: false,
    },
  ),
  create_human_escalation: realTool({
    slug: "create_human_escalation",
    name: "Create human escalation",
    description:
      "Validates a human-review escalation request for runner escalation routing.",
    ownerWorker: "ramon",
    implementationStatus: "implemented",
    inputSchema: humanEscalationInputSchema,
    outputSchema: z.object({
      status: z.literal("ready_for_runner_escalation"),
      entityType: z.string(),
      entityId: z.string(),
      riskClass: z.string(),
      urgency: z.string(),
      summary: z.string(),
    }),
    sideEffectType: "write",
    riskClass: "compliance",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => ({
      status: "ready_for_runner_escalation" as const,
      entityType: input.entityType,
      entityId: input.entityId,
      riskClass: input.riskClass,
      urgency: input.urgency,
      summary: input.summary,
    }),
  }),
  escalate_to_human: realTool({
    slug: "escalate_to_human",
    name: "Escalate to human",
    description:
      "Legacy alias for create_human_escalation. Validates escalation input for runner routing.",
    ownerWorker: "ramon",
    implementationStatus: "implemented",
    inputSchema: humanEscalationInputSchema,
    outputSchema: z.object({
      status: z.literal("ready_for_runner_escalation"),
      entityType: z.string(),
      entityId: z.string(),
      riskClass: z.string(),
      urgency: z.string(),
      summary: z.string(),
    }),
    sideEffectType: "write",
    riskClass: "compliance",
    requiresApproval: false,
    enabled: true,
    invoke: async (_ctx, input) => ({
      status: "ready_for_runner_escalation" as const,
      entityType: input.entityType,
      entityId: input.entityId,
      riskClass: input.riskClass,
      urgency: input.urgency,
      summary: input.summary,
    }),
  }),
};

export type ToolSlug = keyof typeof toolRegistry;

export function getRegisteredTool(slug: string) {
  return toolRegistry[slug as ToolSlug];
}
