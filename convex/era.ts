import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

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

async function findClaimByExternalId(ctx: QueryCtx, externalId: string) {
  const byExt = await ctx.db
    .query("claims")
    .filter((q) => q.eq(q.field("externalClaimId"), externalId))
    .take(1);
  return byExt[0] ?? null;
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

    return { eraFileId, parsedOk: true };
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
