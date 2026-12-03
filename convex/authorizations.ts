import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { createAgentEscalation } from "./agentEscalationHelpers";
import { authorizationRisk } from "../lib/agents/ezra-worker";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type ServiceType = "initial" | "individual" | "family" | "group";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function assertIsoDate(value: string) {
  const dt = DateTime.fromISO(value, { zone: "utc" });
  if (!dt.isValid) throw new ConvexError("Invalid date format.");
  return dt.toISODate()!;
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  authId: Id<"authorizations">,
  eventType: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("authorizationEvents", {
    authorizationId: authId,
    actorClerkUserId: actorId,
    eventType,
    metadataJson: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
  await ctx.db.insert("auditEvents", {
    actorId,
    action: `authorization.${eventType}`,
    resourceType: "authorization",
    resourceId: String(authId),
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function isActiveForDate(args: {
  status: string;
  startDateIso: string;
  endDateIso: string;
  dateIso: string;
}) {
  if (args.status !== "approved" && args.status !== "partial_approved")
    return false;
  return args.dateIso >= args.startDateIso && args.dateIso <= args.endDateIso;
}

async function countReservedUnits(args: {
  ctx: QueryCtx;
  patientId: Id<"patients">;
  authorizationId: Id<"authorizations">;
  serviceType: ServiceType;
  startDateIso: string;
  endDateIso: string;
}) {
  // Conservative: count scheduled + completed appointments tied to this authorization and within date range.
  const startUtc = DateTime.fromISO(args.startDateIso, { zone: "utc" })
    .startOf("day")
    .toMillis();
  const endUtcExclusive = DateTime.fromISO(args.endDateIso, { zone: "utc" })
    .plus({ days: 1 })
    .startOf("day")
    .toMillis();

  const appts = await args.ctx.db
    .query("appointments")
    .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
    .filter((q) => q.gte(q.field("startsAt"), startUtc))
    .filter((q) => q.lt(q.field("startsAt"), endUtcExclusive))
    .filter((q) =>
      q.or(
        q.eq(q.field("status"), "scheduled"),
        q.eq(q.field("status"), "completed"),
      ),
    )
    .filter((q) => q.eq(q.field("visitType"), args.serviceType))
    .filter((q) => q.eq(q.field("authorizationId"), args.authorizationId))
    .collect();

  return appts.length;
}

export const listForPatient = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const rows = await ctx.db
      .query("authorizations")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(50);

    return rows;
  },
});

export const upsert = mutation({
  args: {
    actorClerkUserId: v.string(),
    authorizationId: v.optional(v.id("authorizations")),
    patientId: v.id("patients"),
    payerName: v.string(),
    serviceTypes: v.array(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    status: v.union(
      v.literal("draft"),
      v.literal("requested"),
      v.literal("submitted"),
      v.literal("approved"),
      v.literal("partial_approved"),
      v.literal("denied"),
      v.literal("expired"),
      v.literal("cancelled"),
    ),
    authorizedUnits: v.number(),
    startDateIso: v.string(),
    endDateIso: v.string(),
    authorizationNumber: v.optional(v.string()),
    clinicalJustification: v.optional(v.string()),
    denialReason: v.optional(v.string()),
    partialApprovedUnits: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const startDateIso = assertIsoDate(args.startDateIso);
    const endDateIso = assertIsoDate(args.endDateIso);
    if (endDateIso < startDateIso)
      throw new ConvexError("End date must be on or after start date.");

    const units = Math.max(0, Math.floor(args.authorizedUnits));
    const partialUnits =
      args.partialApprovedUnits !== undefined
        ? Math.max(0, Math.floor(args.partialApprovedUnits))
        : undefined;

    const now = Date.now();
    if (args.authorizationId) {
      const existing = await ctx.db.get(args.authorizationId);
      if (!existing) throw new ConvexError("Authorization not found.");
      if (existing.patientId !== args.patientId)
        throw new ConvexError("Authorization patient mismatch.");

      await ctx.db.patch(existing._id, {
        payerName: args.payerName.trim().slice(0, 120),
        serviceTypes: args.serviceTypes,
        status: args.status,
        authorizedUnits: units,
        startDateIso,
        endDateIso,
        authorizationNumber: args.authorizationNumber?.trim().slice(0, 80),
        clinicalJustification: args.clinicalJustification
          ?.trim()
          .slice(0, 5000),
        denialReason: args.denialReason?.trim().slice(0, 5000),
        partialApprovedUnits: partialUnits,
        updatedByClerkUserId: args.actorClerkUserId,
        updatedAt: now,
        requestedAt:
          args.status === "requested"
            ? (existing.requestedAt ?? now)
            : existing.requestedAt,
        submittedAt:
          args.status === "submitted"
            ? (existing.submittedAt ?? now)
            : existing.submittedAt,
        decidedAt:
          args.status === "approved" ||
          args.status === "partial_approved" ||
          args.status === "denied"
            ? (existing.decidedAt ?? now)
            : existing.decidedAt,
      });

      await audit(ctx, args.actorClerkUserId, existing._id, "updated", {
        status: args.status,
      });
      return await ctx.db.get(existing._id);
    }

    const id = await ctx.db.insert("authorizations", {
      patientId: args.patientId,
      payerName: args.payerName.trim().slice(0, 120),
      serviceTypes: args.serviceTypes,
      status: args.status,
      authorizedUnits: units,
      startDateIso,
      endDateIso,
      authorizationNumber: args.authorizationNumber?.trim().slice(0, 80),
      clinicalJustification: args.clinicalJustification?.trim().slice(0, 5000),
      denialReason: args.denialReason?.trim().slice(0, 5000),
      partialApprovedUnits: partialUnits,
      requestedAt: args.status === "requested" ? now : undefined,
      submittedAt: args.status === "submitted" ? now : undefined,
      decidedAt:
        args.status === "approved" ||
        args.status === "partial_approved" ||
        args.status === "denied"
          ? now
          : undefined,
      parentAuthorizationId: undefined,
      createdByClerkUserId: args.actorClerkUserId,
      updatedByClerkUserId: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, id, "created", {
      status: args.status,
    });
    return await ctx.db.get(id);
  },
});

export const startReauth = mutation({
  args: {
    actorClerkUserId: v.string(),
    authorizationId: v.id("authorizations"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const existing = await ctx.db.get(args.authorizationId);
    if (!existing) throw new ConvexError("Authorization not found.");

    const now = Date.now();
    const newId = await ctx.db.insert("authorizations", {
      patientId: existing.patientId,
      payerName: existing.payerName,
      serviceTypes: existing.serviceTypes,
      status: "draft",
      authorizedUnits: existing.authorizedUnits,
      startDateIso: existing.endDateIso,
      endDateIso: existing.endDateIso,
      authorizationNumber: undefined,
      clinicalJustification: existing.clinicalJustification,
      denialReason: undefined,
      partialApprovedUnits: undefined,
      requestedAt: now,
      submittedAt: undefined,
      decidedAt: undefined,
      parentAuthorizationId: existing._id,
      createdByClerkUserId: args.actorClerkUserId,
      updatedByClerkUserId: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await audit(ctx, args.actorClerkUserId, newId, "reauth_started", {
      parentAuthorizationId: existing._id,
    });
    return { authorizationId: newId };
  },
});

export const getCoverageSummaryForPatient = query({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    serviceType: v.optional(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    dateIso: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const dateIso = args.dateIso
      ? assertIsoDate(args.dateIso)
      : DateTime.now().toUTC().toISODate()!;
    const rows = await ctx.db
      .query("authorizations")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();

    const relevant = rows.filter((r) =>
      !args.serviceType ? true : r.serviceTypes.includes(args.serviceType),
    );
    const active = relevant.filter((r) =>
      isActiveForDate({
        status: r.status,
        startDateIso: r.startDateIso,
        endDateIso: r.endDateIso,
        dateIso,
      }),
    );

    if (active.length === 0) {
      return {
        statusColor: "red" as const,
        message: "No active authorization found.",
        activeAuthorizationId: null,
      };
    }

    // Pick the authorization with the latest end date.
    active.sort((a, b) =>
      a.endDateIso > b.endDateIso ? -1 : a.endDateIso < b.endDateIso ? 1 : 0,
    );
    const chosen = active[0]!;

    const unitsCap =
      chosen.status === "partial_approved" &&
      typeof chosen.partialApprovedUnits === "number"
        ? chosen.partialApprovedUnits
        : chosen.authorizedUnits;

    const reserved = args.serviceType
      ? await countReservedUnits({
          ctx,
          patientId: args.patientId,
          authorizationId: chosen._id,
          serviceType: args.serviceType,
          startDateIso: chosen.startDateIso,
          endDateIso: chosen.endDateIso,
        })
      : 0;

    const remaining = args.serviceType
      ? Math.max(0, unitsCap - reserved)
      : null;
    const daysToEnd = DateTime.fromISO(chosen.endDateIso, { zone: "utc" }).diff(
      DateTime.fromISO(dateIso, { zone: "utc" }),
      "days",
    ).days;
    const expiringSoon = daysToEnd <= 14;

    const statusColor =
      remaining !== null && remaining === 0
        ? ("red" as const)
        : expiringSoon
          ? ("yellow" as const)
          : ("green" as const);

    return {
      statusColor,
      message:
        remaining !== null
          ? remaining === 0
            ? "Authorization has no units remaining."
            : expiringSoon
              ? "Authorization is expiring soon."
              : "Authorization is active."
          : "Authorization is active.",
      activeAuthorizationId: chosen._id,
      authorizationNumber: chosen.authorizationNumber ?? null,
      payerName: chosen.payerName,
      startDateIso: chosen.startDateIso,
      endDateIso: chosen.endDateIso,
      unitsAuthorized: unitsCap,
      unitsReserved: args.serviceType ? reserved : null,
      unitsRemaining: remaining,
      expiringSoon,
    };
  },
});

export const listExpiringSoonForStaff = query({
  args: { actorClerkUserId: v.string(), days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(60, Math.floor(args.days ?? 14)));
    const todayIso = DateTime.now().toUTC().toISODate()!;
    const cutoffIso = DateTime.now().toUTC().plus({ days }).toISODate()!;

    const rows = await ctx.db
      .query("authorizations")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").gte("endDateIso", todayIso),
      )
      .collect();

    const partial = await ctx.db
      .query("authorizations")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "partial_approved").gte("endDateIso", todayIso),
      )
      .collect();

    const merged = [...rows, ...partial]
      .filter((a) => a.endDateIso <= cutoffIso)
      .sort((a, b) =>
        a.endDateIso < b.endDateIso ? -1 : a.endDateIso > b.endDateIso ? 1 : 0,
      )
      .slice(0, 200);

    return merged.map((a) => ({
      authorizationId: a._id,
      patientId: a.patientId,
      payerName: a.payerName,
      endDateIso: a.endDateIso,
      startDateIso: a.startDateIso,
      authorizedUnits:
        a.status === "partial_approved" &&
        typeof a.partialApprovedUnits === "number"
          ? a.partialApprovedUnits
          : a.authorizedUnits,
      serviceTypes: a.serviceTypes,
      authorizationNumber: a.authorizationNumber ?? null,
      status: a.status,
    }));
  },
});

export const listBurnDownAlertsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    days: v.optional(v.number()),
    lowUnitPercent: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(60, Math.floor(args.days ?? 14)));
    const lowUnitPercent = Math.max(
      0.01,
      Math.min(1, args.lowUnitPercent ?? 0.2),
    );
    const today = DateTime.now().toUTC().startOf("day");
    const todayIso = today.toISODate()!;

    const approved = await ctx.db
      .query("authorizations")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").gte("endDateIso", todayIso),
      )
      .collect();
    const partial = await ctx.db
      .query("authorizations")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "partial_approved").gte("endDateIso", todayIso),
      )
      .collect();

    const alerts = await Promise.all(
      [...approved, ...partial].map(async (authorization) => {
        const unitsAuthorized =
          authorization.status === "partial_approved" &&
          typeof authorization.partialApprovedUnits === "number"
            ? authorization.partialApprovedUnits
            : authorization.authorizedUnits;
        const unitsReserved = (
          await Promise.all(
            authorization.serviceTypes.map((serviceType) =>
              countReservedUnits({
                ctx,
                patientId: authorization.patientId,
                authorizationId: authorization._id,
                serviceType,
                startDateIso: authorization.startDateIso,
                endDateIso: authorization.endDateIso,
              }),
            ),
          )
        ).reduce((sum, count) => sum + count, 0);
        const unitsRemaining = Math.max(0, unitsAuthorized - unitsReserved);
        const remainingPercent =
          unitsAuthorized > 0 ? unitsRemaining / unitsAuthorized : 0;
        const daysToExpiration = Math.ceil(
          DateTime.fromISO(authorization.endDateIso, { zone: "utc" })
            .startOf("day")
            .diff(today, "days").days,
        );
        const lowUnits = remainingPercent <= lowUnitPercent;
        const expiringSoon = daysToExpiration <= days;

        if (!lowUnits && !expiringSoon) return null;

        const patient = await ctx.db.get(authorization.patientId);
        return {
          authorizationId: authorization._id,
          patientId: authorization.patientId,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          payerName: authorization.payerName,
          authorizationNumber: authorization.authorizationNumber ?? null,
          startDateIso: authorization.startDateIso,
          endDateIso: authorization.endDateIso,
          status: authorization.status,
          serviceTypes: authorization.serviceTypes,
          unitsAuthorized,
          unitsReserved,
          unitsRemaining,
          remainingPercent,
          daysToExpiration,
          reasons: {
            lowUnits,
            expiringSoon,
          },
        };
      }),
    );

    return alerts
      .filter((alert) => alert !== null)
      .sort((a, b) => {
        if (a.unitsRemaining !== b.unitsRemaining)
          return a.unitsRemaining - b.unitsRemaining;
        return a.daysToExpiration - b.daysToExpiration;
      })
      .slice(0, 200);
  },
});

export const createEzraAuthorizationReview = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    serviceType: v.optional(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    dateIso: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const dateIso = args.dateIso
      ? assertIsoDate(args.dateIso)
      : DateTime.now().toUTC().toISODate()!;
    const rows = await ctx.db
      .query("authorizations")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    const relevant = rows.filter((r) =>
      !args.serviceType ? true : r.serviceTypes.includes(args.serviceType),
    );
    const active = relevant.filter((r) =>
      isActiveForDate({
        status: r.status,
        startDateIso: r.startDateIso,
        endDateIso: r.endDateIso,
        dateIso,
      }),
    );

    let statusColor: "green" | "yellow" | "red" = "red";
    let activeAuthorizationId: Id<"authorizations"> | null = null;
    let payerName: string | null = null;
    let unitsRemaining: number | null = null;
    let expiringSoon = false;

    if (active.length) {
      active.sort((a, b) =>
        a.endDateIso > b.endDateIso ? -1 : a.endDateIso < b.endDateIso ? 1 : 0,
      );
      const chosen = active[0]!;
      activeAuthorizationId = chosen._id;
      payerName = chosen.payerName;
      const unitsCap =
        chosen.status === "partial_approved" &&
        typeof chosen.partialApprovedUnits === "number"
          ? chosen.partialApprovedUnits
          : chosen.authorizedUnits;
      const reserved = args.serviceType
        ? await countReservedUnits({
            ctx,
            patientId: args.patientId,
            authorizationId: chosen._id,
            serviceType: args.serviceType,
            startDateIso: chosen.startDateIso,
            endDateIso: chosen.endDateIso,
          })
        : 0;
      unitsRemaining = args.serviceType ? Math.max(0, unitsCap - reserved) : null;
      const daysToEnd = DateTime.fromISO(chosen.endDateIso, {
        zone: "utc",
      }).diff(DateTime.fromISO(dateIso, { zone: "utc" }), "days").days;
      expiringSoon = daysToEnd <= 14;
      statusColor =
        unitsRemaining !== null && unitsRemaining === 0
          ? "red"
          : expiringSoon
            ? "yellow"
            : "green";
    }

    const risk = authorizationRisk({
      statusColor,
      unitsRemaining,
      expiringSoon,
    });
    const now = Date.now();
    let escalationId: Id<"agentEscalations"> | undefined;

    if (statusColor !== "green") {
      escalationId = await createAgentEscalation(ctx, {
        workerSlug: "ezra",
        workflowKey: "authorization.sandbox_review",
        entityType: "patient",
        entityId: String(args.patientId),
        riskClass: "coverage",
        urgency: risk.urgency,
        summary: risk.summary,
        evidenceJson: JSON.stringify({
          patientId: String(args.patientId),
          serviceType: args.serviceType ?? null,
          dateIso,
          statusColor,
          activeAuthorizationId: activeAuthorizationId
            ? String(activeAuthorizationId)
            : null,
          payerName,
          unitsRemaining,
          expiringSoon,
        }),
        recommendedAction: risk.recommendedAction,
        assignedRole: "admin",
        dueAt:
          risk.urgency === "same_day"
            ? now + 24 * 60 * 60 * 1000
            : now + 7 * 24 * 60 * 60 * 1000,
        sourceAlertRef: activeAuthorizationId
          ? `authorizations:${String(activeAuthorizationId)}`
          : `patients:${String(args.patientId)}:authorization`,
        createdAt: now,
      });
    }

    await ctx.db.insert("agentActions", {
      workerSlug: "ezra",
      workflowKey: "authorization.sandbox_review",
      actionType: "tool_call",
      toolSlug: "check_authorization_status",
      costCents: 0,
      outcome: escalationId ? "escalated" : "ok",
      entityType: "patient",
      entityId: String(args.patientId),
      outputSummary: statusColor,
      escalationId,
      createdAt: now,
    });

    return {
      statusColor,
      activeAuthorizationId,
      escalationId: escalationId ?? null,
      unitsRemaining,
      expiringSoon,
      recommendedAction: risk.recommendedAction,
    };
  },
});
