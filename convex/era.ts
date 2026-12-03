import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { makeFunctionReference } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";
import {
  denialCategoryFromEraLine,
  normalize835Report as normalize835ReportPayload,
  reportStatusFromLines,
  type Normalized835Line,
  type Normalized835Report,
} from "../lib/billing/era-normalizer";
import { calculatePatientResponsibilityFromEraLine } from "../lib/billing/patient-responsibility";
import { hashX12Payload } from "../lib/x12/hash-payload";
import { createAgentEscalation } from "./agentEscalationHelpers";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const createDenialFromEraLineRef = makeFunctionReference<
  "mutation",
  {
    actorClerkUserId: string;
    remittanceLineId: Id<"remittanceLines">;
  },
  unknown
>("denialReplay:createDenialFromEraLine");

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function toCents(value: string | undefined) {
  if (!value) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

function splitSegments(raw: string) {
  const cleaned = raw.trim();
  // Most 835 files use ~, but some use newline. We accept either.
  const segs = cleaned.includes("~")
    ? cleaned.split("~")
    : cleaned.split(/\r?\n/);
  return segs.map((s) => s.trim()).filter(Boolean);
}

function fnv1aHex(input: string) {
  // Non-cryptographic hash for dedupe/logging only.
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Convert to unsigned 32-bit hex.
  return (h >>> 0).toString(16).padStart(8, "0");
}

function safePreview(value?: string) {
  if (!value) return undefined;
  return value
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted-ssn]")
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "[redacted-date]")
    .replace(/\bTEST-MBR-\d+\b/g, "TEST-MBR-[id]")
    .slice(0, 1000);
}

function shortText(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 500) : undefined;
}

function parsePayloadInput(args: { raw835?: string; payloadJson?: string }) {
  if (args.raw835?.trim()) return args.raw835;
  if (!args.payloadJson?.trim()) {
    throw new ConvexError("Provide raw835 or payloadJson.");
  }
  try {
    return JSON.parse(args.payloadJson) as unknown;
  } catch {
    throw new ConvexError("payloadJson must be valid JSON.");
  }
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

function remittanceModeValidator() {
  return v.union(
    v.literal("mock"),
    v.literal("optum_sandbox"),
    v.literal("stedi_test"),
    v.literal("availity_demo"),
    v.literal("production"),
  );
}

function remittanceLineStatusValidator() {
  return v.union(
    v.literal("paid"),
    v.literal("partial"),
    v.literal("denied"),
    v.literal("cob"),
    v.literal("overpayment"),
    v.literal("unmatched"),
    v.literal("review"),
  );
}

type ParsedLineAdj = { group: string; code: string; amountCents: number };
type ParsedSvc = {
  cpt: string | null;
  modifiers: string[];
  lineChargeCents: number | null;
  linePaidCents: number;
  allowedCents: number | null;
  adjustments: ParsedLineAdj[];
};
type ParsedClp = {
  claimControlNumber: string | null;
  clearinghouseClaimId: string | null;
  status: "paid" | "denied" | "reversed" | "other";
  totalChargeCents: number | null;
  totalPaidCents: number;
  patientRespCents: number | null;
  adjustments: ParsedLineAdj[];
  services: ParsedSvc[];
};

function parse835(raw: string): {
  payerName: string | null;
  claims: ParsedClp[];
} {
  const segments = splitSegments(raw);
  let payerName: string | null = null;
  const claims: ParsedClp[] = [];

  let current: ParsedClp | null = null;
  let currentSvc: ParsedSvc | null = null;

  for (const seg of segments) {
    const parts = seg.split("*");
    const tag = parts[0];
    if (tag === "N1" && parts[1] === "PR") {
      payerName = parts[2] ? parts[2].trim() : payerName;
      continue;
    }

    if (tag === "CLP") {
      // Close prior claim.
      if (current) {
        if (currentSvc) current.services.push(currentSvc);
        currentSvc = null;
        claims.push(current);
      }

      const clp02 = parts[2] ?? "";
      const status =
        clp02 === "1"
          ? "paid"
          : clp02 === "2"
            ? "denied"
            : clp02 === "22"
              ? "reversed"
              : "other";

      current = {
        claimControlNumber: parts[1]?.trim() ?? null,
        clearinghouseClaimId: parts[7]?.trim() ?? null,
        status,
        totalChargeCents: toCents(parts[3]),
        totalPaidCents: toCents(parts[4]) ?? 0,
        patientRespCents: toCents(parts[5]),
        adjustments: [],
        services: [],
      };
      continue;
    }

    if (!current) continue;

    if (tag === "CAS") {
      // CAS*CO*45*12.34*1~
      const group = parts[1] ?? "";
      // repeating triplets: code, amount, quantity
      for (let i = 2; i < parts.length; i += 3) {
        const code = parts[i];
        const amt = parts[i + 1];
        if (!code || !amt) continue;
        const cents = toCents(amt);
        if (cents === null) continue;
        if (currentSvc) {
          currentSvc.adjustments.push({ group, code, amountCents: cents });
        } else {
          current.adjustments.push({ group, code, amountCents: cents });
        }
      }
      continue;
    }

    if (tag === "SVC") {
      if (currentSvc) current.services.push(currentSvc);
      currentSvc = null;

      const comp = parts[1] ?? "";
      // HC:99213:25:95
      const [qual, cpt, ...mods] = comp.split(":");
      const normalizedCpt =
        qual === "HC" ? (cpt ?? "").trim() : (cpt?.trim() ?? null);
      currentSvc = {
        cpt: normalizedCpt || null,
        modifiers: mods.filter(Boolean).map((m) => m.trim()),
        lineChargeCents: toCents(parts[2]),
        linePaidCents: toCents(parts[3]) ?? 0,
        allowedCents: toCents(parts[4]),
        adjustments: [],
      };
      continue;
    }
  }

  if (current) {
    if (currentSvc) current.services.push(currentSvc);
    claims.push(current);
  }

  return { payerName, claims };
}

function categorizeDenial(args: {
  status: string;
  adjustmentsJson?: string | null;
  reasonText?: string | null;
}) {
  // Heuristic-only starter. We'll refine with payer rules later.
  const text =
    `${args.reasonText ?? ""} ${args.adjustmentsJson ?? ""}`.toLowerCase();
  if (args.status !== "denied") return null;
  if (
    text.includes("auth") ||
    text.includes("prior authorization") ||
    text.includes("requires_prior_auth")
  )
    return "auth" as const;
  if (
    text.includes("eligib") ||
    text.includes("member") ||
    text.includes("coverage") ||
    text.includes("plan terminated")
  )
    return "eligibility" as const;
  if (text.includes("timely") || text.includes("filing"))
    return "timely_filing" as const;
  if (text.includes("medical necessity") || text.includes("necessity"))
    return "medical_necessity" as const;
  if (
    text.includes("document") ||
    text.includes("note") ||
    text.includes("records")
  )
    return "documentation" as const;
  if (
    text.includes("coding") ||
    text.includes("cpt") ||
    text.includes("modifier") ||
    text.includes("pos")
  )
    return "coding" as const;
  return "other" as const;
}

async function findClaimByExternalId(
  ctx: QueryCtx | MutationCtx,
  externalId: string,
) {
  const byExt = await ctx.db
    .query("claims")
    .filter((q) => q.eq(q.field("externalClaimId"), externalId))
    .take(1);
  return byExt[0] ?? null;
}

async function findClaimForRemittanceLine(
  ctx: QueryCtx | MutationCtx,
  line: Normalized835Line,
) {
  if (line.claimId) {
    const claim = await ctx.db.get(line.claimId as Id<"claims">);
    if (claim) return claim;
  }
  const byExternal = await ctx.db
    .query("claims")
    .filter((q) => q.eq(q.field("externalClaimId"), line.externalClaimId))
    .take(1);
  return byExternal[0] ?? null;
}

function claimStatusFromRemittance(line: Normalized835Line) {
  if (line.status === "paid") return "paid" as const;
  if (line.status === "partial") return "accepted_by_payer" as const;
  if (line.status === "denied") return "denied" as const;
  if (line.status === "cob") return "accepted_by_payer" as const;
  return undefined;
}

async function insertRemittanceReport(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    vendor: string;
    mode:
      | "mock"
      | "optum_sandbox"
      | "stedi_test"
      | "availity_demo"
      | "production";
    report: Normalized835Report;
  },
) {
  const status = reportStatusFromLines(args.report.lines);
  return await ctx.db.insert("remittanceReports", {
    vendor: args.vendor.slice(0, 80),
    mode: args.mode,
    eraTraceId: args.report.traceId.slice(0, 120),
    checkOrEftNumber: shortText(args.report.checkOrEftNumber),
    payerName: shortText(args.report.payerName),
    receivedAt: args.report.receivedAt,
    totalPaidCents: Math.max(0, Math.round(args.report.totalPaidCents)),
    status,
    rawPayloadHash: shortText(args.report.rawPayloadHash),
    payloadPreview: safePreview(args.report.payloadPreview),
    createdByClerkUserId: args.actorClerkUserId,
    createdAt: Date.now(),
  });
}

async function insertRemittanceLines(
  ctx: MutationCtx,
  args: {
    reportId: Id<"remittanceReports">;
    report: Normalized835Report;
  },
) {
  const lineIds: Id<"remittanceLines">[] = [];
  for (const line of args.report.lines) {
    const claim = await findClaimForRemittanceLine(ctx, line);
    const lineId = await ctx.db.insert("remittanceLines", {
      remittanceReportId: args.reportId,
      claimId: claim?._id,
      externalClaimId: line.externalClaimId.slice(0, 120),
      serviceDate: shortText(line.serviceDate),
      cpt: shortText(line.cpt),
      billedCents: Math.max(0, Math.round(line.billedCents)),
      allowedCents:
        line.allowedCents === undefined
          ? undefined
          : Math.max(0, Math.round(line.allowedCents)),
      paidCents: Math.max(0, Math.round(line.paidCents)),
      adjustmentCents:
        line.adjustmentCents === undefined
          ? undefined
          : Math.round(line.adjustmentCents),
      patientResponsibilityCents:
        line.patientResponsibilityCents === undefined
          ? undefined
          : Math.max(0, Math.round(line.patientResponsibilityCents)),
      carcCodes: line.carcCodes.map((code) => code.slice(0, 20)),
      rarcCodes: line.rarcCodes.map((code) => code.slice(0, 20)),
      status: claim ? line.status : "unmatched",
      createdAt: Date.now(),
    });
    lineIds.push(lineId);
  }
  return lineIds;
}

async function createDenialAppealIfNeeded(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claimId: Id<"claims">;
    line: Normalized835Line;
    reportId: Id<"remittanceReports">;
  },
) {
  const claim = await ctx.db.get(args.claimId);
  if (!claim || args.line.status !== "denied") return null;
  const existing = await ctx.db
    .query("appeals")
    .withIndex("by_claim", (q) => q.eq("claimId", args.claimId))
    .unique();
  if (existing) return existing._id;

  const now = Date.now();
  const deadline = new Date(now);
  deadline.setUTCDate(deadline.getUTCDate() + 120);
  const category = denialCategoryFromEraLine(args.line);
  const appealId = await ctx.db.insert("appeals", {
    claimId: args.claimId,
    payerName: claim.payerName,
    status: "draft",
    category,
    denialCodesJson: JSON.stringify({
      carc: args.line.carcCodes,
      rarc: args.line.rarcCodes,
    }),
    denialReasonText: `Denied on 835 ERA: ${args.line.carcCodes.join(", ") || "no CARC"}`,
    dateOfServiceUtcMs: claim.earliestDosUtcMs,
    deniedAmountCents: Math.max(0, args.line.billedCents - args.line.paidCents),
    timelyFilingDeadlineIso: deadline.toISOString().slice(0, 10),
    filedAt: undefined,
    decidedAt: undefined,
    draftLetterText: undefined,
    draftModel: undefined,
    draftPromptVersion: undefined,
    draftGeneratedAt: undefined,
    lastEditedAt: undefined,
    lastEditedByClerkUserId: undefined,
    batchId: String(args.reportId),
    createdByClerkUserId: args.actorClerkUserId,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("appealEvents", {
    appealId,
    actorClerkUserId: args.actorClerkUserId,
    eventType: "created_from_era",
    metadataJson: JSON.stringify({
      remittanceReportId: String(args.reportId),
      externalClaimId: args.line.externalClaimId,
      carcCodes: args.line.carcCodes,
      rarcCodes: args.line.rarcCodes,
    }),
    createdAt: now,
  });
  await audit(
    ctx,
    args.actorClerkUserId,
    "appeal.created_from_era",
    "appeal",
    String(appealId),
    {
      claimId: String(args.claimId),
      remittanceReportId: String(args.reportId),
    },
  );
  return appealId;
}

async function getPolicy(ctx: QueryCtx) {
  const existing = await ctx.db
    .query("practicePolicies")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  return existing ?? { autoWriteOffSmallBalanceCents: 0 };
}

export const ingest835 = mutation({
  args: {
    actorClerkUserId: v.string(),
    raw835: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const receivedAt = Date.now();
    const fileHash = fnv1aHex(args.raw835);

    let parsed: ReturnType<typeof parse835> | null = null;
    let parseError: string | undefined = undefined;
    try {
      parsed = parse835(args.raw835);
    } catch (e) {
      parseError = e instanceof Error ? e.message : "Parse failed.";
    }

    const eraFileId = await ctx.db.insert("eraFiles", {
      payerName: parsed?.payerName ?? undefined,
      raw835: args.raw835,
      fileHash,
      receivedAt,
      parsedOk: Boolean(parsed && !parseError),
      parseError,
      totalClaimPayments: parsed ? parsed.claims.length : 0,
      totalPaidCents: parsed
        ? parsed.claims.reduce((s, c) => s + (c.totalPaidCents ?? 0), 0)
        : 0,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: receivedAt,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "era.ingested",
      "eraFile",
      String(eraFileId),
      {
        payerName: parsed?.payerName ?? null,
        claimCount: parsed?.claims.length ?? 0,
      },
    );

    if (!parsed || parseError) {
      return { eraFileId, parsedOk: false };
    }

    const normalizedReport = normalize835ReportPayload(args.raw835);
    const remittanceReportId = await insertRemittanceReport(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      vendor: "legacy_835",
      mode: "mock",
      report: normalizedReport,
    });
    const remittanceLineIds = await insertRemittanceLines(ctx, {
      reportId: remittanceReportId,
      report: normalizedReport,
    });
    await ctx.db.insert("clearinghouseTransactions", {
      vendor: "legacy_835",
      mode: "mock",
      transactionType: "835",
      direction: "inbound",
      relatedBatchId: undefined,
      relatedClaimId: undefined,
      payloadHash: normalizedReport.rawPayloadHash ?? fnv1aHex(args.raw835),
      payloadPreview: safePreview(normalizedReport.payloadPreview),
      responseStatus: reportStatusFromLines(normalizedReport.lines),
      responsePreview: safePreview(normalizedReport.payloadPreview),
      externalTransactionId: normalizedReport.traceId,
      idempotencyKey: `legacy-835:${eraFileId}:${normalizedReport.traceId}`,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: receivedAt,
    });

    const policy = await getPolicy(ctx);
    const writeOffThreshold = Math.max(
      0,
      Math.floor(policy.autoWriteOffSmallBalanceCents ?? 0),
    );

    for (const clp of parsed.claims) {
      const externalId = clp.clearinghouseClaimId
        ? clp.clearinghouseClaimId.trim()
        : null;
      const claim = externalId
        ? await findClaimByExternalId(ctx, externalId)
        : null;

      const submissionToPaymentDays = claim?.submittedAt
        ? Math.max(
            0,
            Math.floor(
              (receivedAt - claim.submittedAt) / (24 * 60 * 60 * 1000),
            ),
          )
        : undefined;

      const eraClaimPaymentId = await ctx.db.insert("eraClaimPayments", {
        eraFileId,
        payerName: parsed.payerName ?? undefined,
        claimControlNumber: clp.claimControlNumber ?? undefined,
        clearinghouseClaimId: externalId ?? undefined,
        claimId: claim?._id,
        matched: Boolean(claim),
        matchNote: claim ? undefined : "No claim matched by externalClaimId.",
        status: clp.status,
        totalChargeCents: clp.totalChargeCents ?? undefined,
        totalPaidCents: clp.totalPaidCents,
        patientResponsibilityCents: clp.patientRespCents ?? undefined,
        adjustmentsJson: clp.adjustments.length
          ? JSON.stringify(clp.adjustments)
          : undefined,
        submissionToPaymentDays,
        createdAt: receivedAt,
      });

      // Update claim status when matched.
      if (claim) {
        const next =
          clp.status === "paid"
            ? "paid"
            : clp.status === "denied"
              ? "denied"
              : clp.status === "reversed"
                ? "rejected_by_payer"
                : "accepted_by_payer";
        const denialCodesJson =
          clp.status === "denied"
            ? JSON.stringify(
                (clp.adjustments ?? []).map((a) => ({
                  system: "CARC",
                  group: a.group,
                  code: a.code,
                  amountCents: a.amountCents,
                })),
              )
            : undefined;
        const denialCategory =
          clp.status === "denied"
            ? categorizeDenial({
                status: clp.status,
                adjustmentsJson: denialCodesJson ?? null,
                reasonText: null,
              })
            : null;

        await ctx.db.patch(claim._id, {
          status: next,
          denialCodesJson: denialCodesJson ?? claim.denialCodesJson,
          denialCategory: denialCategory ?? claim.denialCategory,
          denialReasonText:
            clp.status === "denied"
              ? "Denied (835 ERA)"
              : claim.denialReasonText,
          denialReceivedAt:
            clp.status === "denied" ? receivedAt : claim.denialReceivedAt,
          updatedAt: receivedAt,
        });
      }

      // Auto-post to charges by claim linkage (batch).
      const claimChargeIds: Id<"charges">[] = claim
        ? (claim.chargeIds as Id<"charges">[])
        : [];

      // Patient responsibility (coinsurance/deductible) can be billed to the patient after ERA.
      // We store it on charges (split evenly for now) so statements can be generated.
      if (
        claim &&
        (claim.payerSequence ?? "primary") === "primary" &&
        typeof clp.patientRespCents === "number" &&
        clp.patientRespCents > 0 &&
        claimChargeIds.length
      ) {
        const each = Math.ceil(clp.patientRespCents / claimChargeIds.length);
        for (const chargeId of claimChargeIds) {
          const charge = await ctx.db.get(chargeId);
          if (!charge) continue;
          await ctx.db.patch(chargeId, {
            patientOwesCents: (charge.patientOwesCents ?? 0) + each,
            updatedAt: receivedAt,
          });
        }

        const firstCharge = await ctx.db.get(claimChargeIds[0]);
        const secondaryPolicies = firstCharge
          ? await ctx.db
              .query("patientInsurance")
              .withIndex("by_patient", (q) =>
                q.eq("patientId", firstCharge.patientId),
              )
              .filter((q) => q.eq(q.field("coverageOrder"), "secondary"))
              .collect()
          : [];
        const hasSecondaryPolicy = secondaryPolicies.some(
          (policy) => policy.coverageStatus === "insured",
        );
        const existingSecondary = await ctx.db
          .query("claims")
          .withIndex("by_previous_claim", (q) =>
            q.eq("previousClaimId", claim._id),
          )
          .filter((q) => q.eq(q.field("payerSequence"), "secondary"))
          .take(1);

        if (hasSecondaryPolicy && existingSecondary.length === 0) {
          const secondaryClaimId = await ctx.db.insert("claims", {
            chargeIds: claimChargeIds,
            status: "draft",
            previousClaimId: claim._id,
            payerSequence: "secondary",
            clearinghouse: claim.clearinghouse,
            payerName: "Secondary payer",
            payerCategory: "unknown",
            edi837p: "DRAFT SECONDARY CLAIM - awaiting submission",
            edi277ca: undefined,
            submittedAt: undefined,
            acceptedAt: undefined,
            rejectedAt: undefined,
            externalClaimId: undefined,
            rejectionReason: undefined,
            earliestDosUtcMs: claim.earliestDosUtcMs,
            daysFromDosToSubmission: undefined,
            createdByClerkUserId: args.actorClerkUserId,
            createdAt: receivedAt,
            updatedAt: receivedAt,
          });
          await ctx.db.insert("claimEvents", {
            claimId: secondaryClaimId,
            actorClerkUserId: args.actorClerkUserId,
            eventType: "secondary_draft_created",
            metadataJson: JSON.stringify({
              primaryClaimId: String(claim._id),
              patientResponsibilityCents: clp.patientRespCents,
            }),
            createdAt: receivedAt,
          });
        }
      }

      // If there are no service lines, treat as claim-level paid and split across charges evenly (placeholder).
      const services = clp.services.length ? clp.services : [];
      if (services.length === 0 && claimChargeIds.length) {
        const each = Math.floor(clp.totalPaidCents / claimChargeIds.length);
        for (const chargeId of claimChargeIds) {
          const charge = await ctx.db.get(chargeId);
          if (!charge) continue;
          const postingId = await ctx.db.insert("chargePaymentPostings", {
            chargeId,
            eraServiceLineId: undefined,
            postedByClerkUserId: args.actorClerkUserId,
            paidCents: each,
            adjustmentCents: undefined,
            postedAt: receivedAt,
          });
          void postingId;
          await ctx.db.patch(chargeId, {
            status:
              clp.status === "paid"
                ? "paid"
                : clp.status === "denied"
                  ? "denied"
                  : charge.status,
            paidAt: clp.status === "paid" ? receivedAt : charge.paidAt,
            deniedAt: clp.status === "denied" ? receivedAt : charge.deniedAt,
            updatedAt: receivedAt,
          });
        }
      }

      // SVC lines: try to match by CPT to a charge in the claim batch. (Placeholder matching.)
      for (const svc of services) {
        const matchChargeId =
          claimChargeIds.length === 1 ? claimChargeIds[0] : null;

        const eraSvcId = await ctx.db.insert("eraServiceLines", {
          eraClaimPaymentId,
          claimId: claim?._id,
          chargeId: matchChargeId ?? undefined,
          matched: Boolean(matchChargeId),
          matchNote: matchChargeId
            ? undefined
            : "No charge match (placeholder matching).",
          cpt: svc.cpt ?? undefined,
          modifiers: svc.modifiers.length ? svc.modifiers : undefined,
          revenueCode: undefined,
          lineChargeCents: svc.lineChargeCents ?? undefined,
          linePaidCents: svc.linePaidCents,
          allowedCents: svc.allowedCents ?? undefined,
          adjustmentsJson: svc.adjustments.length
            ? JSON.stringify(svc.adjustments)
            : undefined,
          createdAt: receivedAt,
        });

        if (matchChargeId) {
          await ctx.db.insert("chargePaymentPostings", {
            chargeId: matchChargeId,
            eraServiceLineId: eraSvcId,
            postedByClerkUserId: args.actorClerkUserId,
            paidCents: svc.linePaidCents,
            adjustmentCents: undefined,
            postedAt: receivedAt,
          });

          const charge = await ctx.db.get(matchChargeId);
          if (charge) {
            const expected = charge.expectedReimbursementCents ?? null;
            const delta =
              expected !== null ? expected - svc.linePaidCents : null;
            const autoWriteOff =
              delta !== null && delta > 0 && delta <= writeOffThreshold;

            await ctx.db.patch(matchChargeId, {
              status: svc.linePaidCents > 0 ? "paid" : charge.status,
              paidAt: svc.linePaidCents > 0 ? receivedAt : charge.paidAt,
              writtenOffAt: autoWriteOff ? receivedAt : charge.writtenOffAt,
              updatedAt: receivedAt,
            });
          }
        }
      }
    }

    return { eraFileId, parsedOk: true, remittanceReportId, remittanceLineIds };
  },
});

export const normalize835Report = query({
  args: {
    actorClerkUserId: v.string(),
    raw835: v.optional(v.string()),
    payloadJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    return normalize835ReportPayload(parsePayloadInput(args));
  },
});

export const ingestMock835 = mutation({
  args: {
    actorClerkUserId: v.string(),
    payloadJson: v.string(),
    vendor: v.optional(v.string()),
    mode: v.optional(remittanceModeValidator()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const report = normalize835ReportPayload(parsePayloadInput(args));
    const remittanceReportId = await insertRemittanceReport(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      vendor: args.vendor ?? "mock",
      mode: args.mode ?? "mock",
      report,
    });
    const remittanceLineIds = await insertRemittanceLines(ctx, {
      reportId: remittanceReportId,
      report,
    });

    await ctx.db.insert("clearinghouseTransactions", {
      vendor: args.vendor ?? "mock",
      mode: args.mode ?? "mock",
      transactionType: "835",
      direction: "inbound",
      relatedBatchId: undefined,
      relatedClaimId: undefined,
      payloadHash:
        report.rawPayloadHash ?? hashX12Payload(args.payloadJson).slice(0, 120),
      payloadPreview: safePreview(report.payloadPreview),
      responseStatus: reportStatusFromLines(report.lines),
      responsePreview: safePreview(report.payloadPreview),
      externalTransactionId: report.traceId,
      idempotencyKey: `mock-835:${report.traceId}`,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: Date.now(),
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "remittance_report.mock_835_ingested",
      "remittanceReport",
      String(remittanceReportId),
      {
        traceId: report.traceId,
        lineCount: remittanceLineIds.length,
        totalPaidCents: report.totalPaidCents,
      },
    );
    return { remittanceReportId, remittanceLineIds, parsed: report };
  },
});

export const matchEraLinesToClaims = mutation({
  args: {
    actorClerkUserId: v.string(),
    remittanceReportId: v.id("remittanceReports"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const lines = await ctx.db
      .query("remittanceLines")
      .withIndex("by_report", (q) =>
        q.eq("remittanceReportId", args.remittanceReportId),
      )
      .collect();
    let matchedCount = 0;
    for (const line of lines) {
      if (line.claimId) continue;
      const claim = await findClaimByExternalId(ctx, line.externalClaimId);
      if (!claim) continue;
      await ctx.db.patch(line._id, {
        claimId: claim._id,
        status: line.status === "unmatched" ? "review" : line.status,
      });
      matchedCount += 1;
    }
    await audit(
      ctx,
      args.actorClerkUserId,
      "remittance_lines.matched",
      "remittanceReport",
      String(args.remittanceReportId),
      { matchedCount },
    );
    return { matchedCount };
  },
});

export const calculatePatientResponsibilityFromEra = mutation({
  args: {
    actorClerkUserId: v.string(),
    remittanceLineId: v.id("remittanceLines"),
    applyToCharges: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const line = await ctx.db.get(args.remittanceLineId);
    if (!line) throw new ConvexError("Remittance line not found.");
    const result = calculatePatientResponsibilityFromEraLine({
      externalClaimId: line.externalClaimId,
      claimId: line.claimId ? String(line.claimId) : undefined,
      cpt: line.cpt,
      serviceDate: line.serviceDate,
      billedCents: line.billedCents,
      allowedCents: line.allowedCents,
      paidCents: line.paidCents,
      adjustmentCents: line.adjustmentCents,
      patientResponsibilityCents: line.patientResponsibilityCents,
      carcCodes: line.carcCodes ?? [],
      rarcCodes: line.rarcCodes ?? [],
      status: line.status,
    });

    if (
      args.applyToCharges &&
      line.claimId &&
      result.patientResponsibilityCents > 0
    ) {
      const claim = await ctx.db.get(line.claimId);
      const chargeIds = claim?.chargeIds ?? [];
      if (chargeIds.length > 0) {
        const each = Math.ceil(
          result.patientResponsibilityCents / chargeIds.length,
        );
        for (const chargeId of chargeIds) {
          const charge = await ctx.db.get(chargeId);
          if (!charge) continue;
          await ctx.db.patch(chargeId, {
            patientOwesCents: (charge.patientOwesCents ?? 0) + each,
            updatedAt: Date.now(),
          });
        }
      }
    }
    return result;
  },
});

export const postEraPayments = mutation({
  args: {
    actorClerkUserId: v.string(),
    remittanceReportId: v.id("remittanceReports"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const report = await ctx.db.get(args.remittanceReportId);
    if (!report) throw new ConvexError("Remittance report not found.");
    const lines = await ctx.db
      .query("remittanceLines")
      .withIndex("by_report", (q) =>
        q.eq("remittanceReportId", args.remittanceReportId),
      )
      .collect();

    let postedCount = 0;
    let reviewCount = 0;
    const now = Date.now();
    for (const line of lines) {
      if (!line.claimId) {
        reviewCount += 1;
        continue;
      }
      const claim = await ctx.db.get(line.claimId);
      if (!claim) {
        reviewCount += 1;
        continue;
      }

      const normalizedLine: Normalized835Line = {
        externalClaimId: line.externalClaimId,
        claimId: String(line.claimId),
        cpt: line.cpt,
        serviceDate: line.serviceDate,
        billedCents: line.billedCents,
        allowedCents: line.allowedCents,
        paidCents: line.paidCents,
        adjustmentCents: line.adjustmentCents,
        patientResponsibilityCents: line.patientResponsibilityCents,
        carcCodes: line.carcCodes ?? [],
        rarcCodes: line.rarcCodes ?? [],
        status: line.status,
      };
      const nextStatus = claimStatusFromRemittance(normalizedLine);
      if (nextStatus) {
        await ctx.db.patch(claim._id, {
          status: nextStatus,
          denialCategory:
            line.status === "denied"
              ? denialCategoryFromEraLine(normalizedLine)
              : claim.denialCategory,
          denialCodesJson:
            line.status === "denied"
              ? JSON.stringify({
                  carc: line.carcCodes ?? [],
                  rarc: line.rarcCodes ?? [],
                })
              : claim.denialCodesJson,
          denialReasonText:
            line.status === "denied"
              ? "Denied on canonical 835 remittance line."
              : claim.denialReasonText,
          denialReceivedAt:
            line.status === "denied"
              ? report.receivedAt
              : claim.denialReceivedAt,
          updatedAt: now,
        });
      }

      const chargeIds = claim.chargeIds ?? [];
      const eachPaid = chargeIds.length
        ? Math.floor(line.paidCents / chargeIds.length)
        : 0;
      const responsibility =
        calculatePatientResponsibilityFromEraLine(
          normalizedLine,
        ).patientResponsibilityCents;
      const eachResponsibility =
        chargeIds.length && responsibility > 0
          ? Math.ceil(responsibility / chargeIds.length)
          : 0;

      for (const chargeId of chargeIds) {
        const charge = await ctx.db.get(chargeId);
        if (!charge) continue;
        await ctx.db.insert("chargePaymentPostings", {
          chargeId,
          eraServiceLineId: undefined,
          postedByClerkUserId: args.actorClerkUserId,
          source: "era",
          paidCents: eachPaid,
          adjustmentCents: line.adjustmentCents,
          adjustmentReason: undefined,
          patientResponsibilityCents: eachResponsibility || undefined,
          writeOffCents: undefined,
          denialCodesJson:
            line.status === "denied"
              ? JSON.stringify({
                  carc: line.carcCodes ?? [],
                  rarc: line.rarcCodes ?? [],
                })
              : undefined,
          note: `Canonical remittance line ${String(line._id)}`,
          postedAt: now,
        });
        await ctx.db.patch(chargeId, {
          status:
            line.status === "paid"
              ? "paid"
              : line.status === "denied"
                ? "denied"
                : line.status === "partial"
                  ? "accepted"
                  : charge.status,
          paidAt: line.status === "paid" ? now : charge.paidAt,
          deniedAt: line.status === "denied" ? now : charge.deniedAt,
          patientOwesCents:
            eachResponsibility > 0
              ? (charge.patientOwesCents ?? 0) + eachResponsibility
              : charge.patientOwesCents,
          updatedAt: now,
        });
      }

      if (line.status === "denied") {
        await createDenialAppealIfNeeded(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          claimId: line.claimId,
          line: normalizedLine,
          reportId: args.remittanceReportId,
        });
      }
      if (line.status === "denied" || line.status === "partial") {
        await ctx.runMutation(createDenialFromEraLineRef, {
          actorClerkUserId: args.actorClerkUserId,
          remittanceLineId: line._id,
        });
      }
      if (line.status === "cob" || line.status === "overpayment") {
        await createAgentEscalation(ctx, {
          workerSlug: "dina",
          workflowKey: "billing.era_human_review",
          entityType: "claim",
          entityId: String(line.claimId),
          riskClass: line.status === "cob" ? "coverage" : "billing",
          urgency: "same_day",
          summary: `${line.status} remittance line requires human review.`,
          evidenceJson: JSON.stringify({
            remittanceReportId: String(args.remittanceReportId),
            remittanceLineId: String(line._id),
            externalClaimId: line.externalClaimId,
            status: line.status,
          }),
          recommendedAction:
            line.status === "overpayment"
              ? "Review overpayment/refund risk manually. Do not auto-refund."
              : "Review coordination of benefits and patient insurance before rebilling.",
          assignedRole: "billing",
          createdAt: now,
        });
      }
      postedCount += 1;
    }

    await ctx.db.patch(args.remittanceReportId, {
      status: reviewCount > 0 ? "review" : "posted",
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "remittance_report.posted",
      "remittanceReport",
      String(args.remittanceReportId),
      { postedCount, reviewCount },
    );
    return { postedCount, reviewCount };
  },
});

export const createDenialWorkItemsFromEra = mutation({
  args: {
    actorClerkUserId: v.string(),
    remittanceReportId: v.id("remittanceReports"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const lines = await ctx.db
      .query("remittanceLines")
      .withIndex("by_report", (q) =>
        q.eq("remittanceReportId", args.remittanceReportId),
      )
      .collect();
    const created: Id<"appeals">[] = [];
    for (const line of lines) {
      if (line.status !== "denied" || !line.claimId) continue;
      const appealId = await createDenialAppealIfNeeded(ctx, {
        actorClerkUserId: args.actorClerkUserId,
        claimId: line.claimId,
        reportId: args.remittanceReportId,
        line: {
          externalClaimId: line.externalClaimId,
          claimId: String(line.claimId),
          cpt: line.cpt,
          serviceDate: line.serviceDate,
          billedCents: line.billedCents,
          allowedCents: line.allowedCents,
          paidCents: line.paidCents,
          adjustmentCents: line.adjustmentCents,
          patientResponsibilityCents: line.patientResponsibilityCents,
          carcCodes: line.carcCodes ?? [],
          rarcCodes: line.rarcCodes ?? [],
          status: line.status,
        },
      });
      await ctx.runMutation(createDenialFromEraLineRef, {
        actorClerkUserId: args.actorClerkUserId,
        remittanceLineId: line._id,
      });
      if (appealId) created.push(appealId);
    }
    return { createdAppealIds: created };
  },
});

export const listUnmatchedEraLines = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(remittanceLineStatusValidator()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const status = args.status ?? "unmatched";
    return await ctx.db
      .query("remittanceLines")
      .withIndex("by_status", (q) => q.eq("status", status).gte("createdAt", 0))
      .order("desc")
      .take(limit);
  },
});

export const listUnmatched = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("eraClaimPayments")
      .withIndex("by_matched", (q) =>
        q.eq("matched", false).gte("createdAt", 0),
      )
      .order("desc")
      .take(limit);
    return rows;
  },
});

export const listRecentFiles = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 10)));
    return await ctx.db
      .query("eraFiles")
      .withIndex("by_received_at", (q) => q.gte("receivedAt", 0))
      .order("desc")
      .take(limit);
  },
});

export const listRecentPayments = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    return await ctx.db
      .query("eraClaimPayments")
      .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
      .order("desc")
      .take(limit);
  },
});

export const manualMatchClaimPayment = mutation({
  args: {
    actorClerkUserId: v.string(),
    eraClaimPaymentId: v.id("eraClaimPayments"),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const payment = await ctx.db.get(args.eraClaimPaymentId);
    if (!payment) throw new ConvexError("ERA payment not found.");
    if (payment.matched)
      throw new ConvexError("ERA payment is already matched.");

    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (claim.status === "voided")
      throw new ConvexError("Cannot match ERA payment to a voided claim.");

    const now = Date.now();
    const nextStatus =
      payment.status === "paid"
        ? "paid"
        : payment.status === "denied"
          ? "denied"
          : payment.status === "reversed"
            ? "rejected_by_payer"
            : "accepted_by_payer";

    await ctx.db.patch(payment._id, {
      claimId: claim._id,
      matched: true,
      matchNote: "Manually matched by billing staff.",
    });
    await ctx.db.patch(claim._id, {
      status: nextStatus,
      updatedAt: now,
      denialReasonText:
        payment.status === "denied"
          ? "Denied (manually matched ERA)"
          : claim.denialReasonText,
      denialReceivedAt:
        payment.status === "denied" ? now : claim.denialReceivedAt,
    });

    const services = await ctx.db
      .query("eraServiceLines")
      .withIndex("by_era_claim_payment", (q) =>
        q.eq("eraClaimPaymentId", payment._id),
      )
      .collect();
    const claimChargeIds = claim.chargeIds as Id<"charges">[];

    if (services.length === 0 && claimChargeIds.length) {
      const each = Math.floor(payment.totalPaidCents / claimChargeIds.length);
      for (const chargeId of claimChargeIds) {
        const charge = await ctx.db.get(chargeId);
        if (!charge) continue;
        await ctx.db.insert("chargePaymentPostings", {
          chargeId,
          eraServiceLineId: undefined,
          postedByClerkUserId: args.actorClerkUserId,
          paidCents: each,
          adjustmentCents: undefined,
          postedAt: now,
        });
        await ctx.db.patch(chargeId, {
          status:
            payment.status === "paid"
              ? "paid"
              : payment.status === "denied"
                ? "denied"
                : charge.status,
          paidAt: payment.status === "paid" ? now : charge.paidAt,
          deniedAt: payment.status === "denied" ? now : charge.deniedAt,
          patientOwesCents:
            typeof payment.patientResponsibilityCents === "number"
              ? Math.ceil(
                  payment.patientResponsibilityCents / claimChargeIds.length,
                )
              : charge.patientOwesCents,
          updatedAt: now,
        });
      }
    }

    for (const service of services) {
      const chargeId = claimChargeIds.length === 1 ? claimChargeIds[0] : null;
      await ctx.db.patch(service._id, {
        claimId: claim._id,
        chargeId: chargeId ?? service.chargeId,
        matched: Boolean(chargeId),
        matchNote: chargeId
          ? "Manually matched by billing staff."
          : "Claim matched manually; service line still needs charge match.",
      });
      if (!chargeId) continue;
      const charge = await ctx.db.get(chargeId);
      if (!charge) continue;
      await ctx.db.insert("chargePaymentPostings", {
        chargeId,
        eraServiceLineId: service._id,
        postedByClerkUserId: args.actorClerkUserId,
        paidCents: service.linePaidCents,
        adjustmentCents: undefined,
        postedAt: now,
      });
      await ctx.db.patch(chargeId, {
        status: service.linePaidCents > 0 ? "paid" : charge.status,
        paidAt: service.linePaidCents > 0 ? now : charge.paidAt,
        updatedAt: now,
      });
    }

    await ctx.db.insert("claimEvents", {
      claimId: claim._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "era_manually_matched",
      metadataJson: JSON.stringify({
        eraClaimPaymentId: String(payment._id),
        status: payment.status,
        totalPaidCents: payment.totalPaidCents,
      }),
      createdAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "era.manually_matched",
      "eraClaimPayment",
      String(payment._id),
      { claimId: String(claim._id) },
    );

    return { eraClaimPaymentId: payment._id, claimId: claim._id };
  },
});

export const opsMetrics = query({
  args: { actorClerkUserId: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(90, Math.floor(args.days ?? 30)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const payments = await ctx.db
      .query("eraClaimPayments")
      .withIndex("by_created_at", (q) => q.gte("createdAt", since))
      .collect();

    const byPayer: Record<
      string,
      {
        total: number;
        paid: number;
        denied: number;
        avgDaysToPay: number | null;
      }
    > = {};
    for (const p of payments) {
      const payer = p.payerName ?? "Unknown";
      const bucket = (byPayer[payer] ??= {
        total: 0,
        paid: 0,
        denied: 0,
        avgDaysToPay: null,
      });
      bucket.total += 1;
      if (p.status === "paid") bucket.paid += 1;
      if (p.status === "denied") bucket.denied += 1;
    }

    // Compute simple avg timeliness per payer.
    for (const payer of Object.keys(byPayer)) {
      const rows = payments
        .filter((p) => (p.payerName ?? "Unknown") === payer)
        .filter((p) => typeof p.submissionToPaymentDays === "number");
      if (!rows.length) {
        byPayer[payer]!.avgDaysToPay = null;
      } else {
        const avg =
          rows.reduce((s, r) => s + (r.submissionToPaymentDays ?? 0), 0) /
          rows.length;
        byPayer[payer]!.avgDaysToPay = Math.round(avg * 10) / 10;
      }
    }

    return {
      windowDays: days,
      totalPayments: payments.length,
      unmatched: payments.filter((p) => !p.matched).length,
      byPayer,
    };
  },
});

export const revenueSummary = query({
  args: { actorClerkUserId: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(365, Math.floor(args.days ?? 30)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const postings = await ctx.db
      .query("chargePaymentPostings")
      .withIndex("by_posted_at", (q) => q.gte("postedAt", since))
      .collect();

    // Preload referenced charges and ERA service lines.
    const chargeIds = Array.from(new Set(postings.map((p) => p.chargeId)));
    const charges = await Promise.all(
      chargeIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const chargeById = new Map(
      charges.filter((c) => c.row).map((c) => [c.id, c.row!]),
    );

    const eraSvcIds = Array.from(
      new Set(postings.map((p) => p.eraServiceLineId).filter(Boolean)),
    ) as Array<Id<"eraServiceLines">>;
    const eraSvcs = await Promise.all(
      eraSvcIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const svcById = new Map(
      eraSvcs.filter((s) => s.row).map((s) => [s.id, s.row!]),
    );

    const claimPaymentIds = Array.from(
      new Set(eraSvcs.map((s) => s.row?.eraClaimPaymentId).filter(Boolean)),
    ) as Array<Id<"eraClaimPayments">>;
    const claimPayments = await Promise.all(
      claimPaymentIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const payById = new Map(
      claimPayments.filter((p) => p.row).map((p) => [p.id, p.row!]),
    );

    const byTherapist: Record<string, number> = {};
    const byPayer: Record<string, number> = {};
    const byTherapistPayer: Record<string, number> = {};

    for (const p of postings) {
      const ch = chargeById.get(p.chargeId);
      if (!ch) continue;
      const therapistKey = String(ch.therapistId);
      byTherapist[therapistKey] =
        (byTherapist[therapistKey] ?? 0) + p.paidCents;

      let payerName = "Unknown";
      if (p.eraServiceLineId) {
        const svc = svcById.get(p.eraServiceLineId);
        const cp = svc ? payById.get(svc.eraClaimPaymentId) : null;
        payerName = cp?.payerName ?? "Unknown";
      }
      byPayer[payerName] = (byPayer[payerName] ?? 0) + p.paidCents;
      byTherapistPayer[`${therapistKey}::${payerName}`] =
        (byTherapistPayer[`${therapistKey}::${payerName}`] ?? 0) + p.paidCents;
    }

    return {
      windowDays: days,
      totalPaidCents: postings.reduce((s, p) => s + p.paidCents, 0),
      byTherapist,
      byPayer,
      byTherapistPayer,
    };
  },
});

export const sendDailyEraSummaryEmail = action({
  args: { actorClerkUserId: v.string(), lookbackHours: v.optional(v.number()) },
  handler: async (ctx, args) => {
    // We keep this action staff-only by requiring an API key and recipient, rather than role-gating via DB lookups in an action.
    const apiKey = process.env.RESEND_API_KEY;
    const toEmail = process.env.BILLING_DAILY_SUMMARY_TO_EMAIL;
    if (!apiKey || !toEmail) return { status: "skipped" as const };

    const hours = Math.max(
      1,
      Math.min(72, Math.floor(args.lookbackHours ?? 24)),
    );
    const since = Date.now() - hours * 60 * 60 * 1000;
    const payments = await ctx.runQuery(api.era._listPaymentsSinceInternal, {
      since,
    });

    const total = payments.length;
    const matched = payments.filter((p) => p.matched).length;
    const unmatched = total - matched;
    const totalPaidCents = payments.reduce((s, p) => s + p.totalPaidCents, 0);

    const byPayer: Record<string, { count: number; paidCents: number }> = {};
    for (const p of payments) {
      const payer = p.payerName ?? "Unknown";
      const bucket = (byPayer[payer] ??= { count: 0, paidCents: 0 });
      bucket.count += 1;
      bucket.paidCents += p.totalPaidCents;
    }

    const lines = Object.entries(byPayer)
      .sort((a, b) => b[1].paidCents - a[1].paidCents)
      .slice(0, 10)
      .map(
        ([payer, s]) =>
          `- ${payer}: ${s.count} payments, $${(s.paidCents / 100).toFixed(2)}`,
      )
      .join("\n");

    const text = [
      `ERA summary (last ${hours}h)`,
      ``,
      `Total claim payments: ${total}`,
      `Matched: ${matched}`,
      `Unmatched: ${unmatched}`,
      `Total paid: $${(totalPaidCents / 100).toFixed(2)}`,
      ``,
      `Top payers:`,
      lines || "- (none)",
      ``,
      `Unmatched items require manual review in the billing dashboard.`,
    ].join("\n");

    try {
      const { Resend } = await import("resend");
      const resend = new Resend(apiKey);
      await resend.emails.send({
        from:
          process.env.BILLING_DAILY_SUMMARY_FROM_EMAIL ??
          "Teletherapy <billing@resend.dev>",
        to: toEmail,
        subject: `ERA summary - last ${hours}h`,
        text,
      });
      return { status: "sent" as const };
    } catch (e) {
      return {
        status: "failed" as const,
        error: e instanceof Error ? e.message : "Email failed",
      };
    }
  },
});

export const _listPaymentsSinceInternal = query({
  args: { since: v.number() },
  handler: async (ctx, args) => {
    // Internal helper for the daily email action.
    const rows = await ctx.db
      .query("eraClaimPayments")
      .withIndex("by_created_at", (q) => q.gte("createdAt", args.since))
      .collect();
    return rows.map((r) => ({
      payerName: r.payerName ?? null,
      matched: r.matched,
      totalPaidCents: r.totalPaidCents,
    }));
  },
});
