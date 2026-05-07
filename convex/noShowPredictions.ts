import { v } from "convex/values";
import { DateTime } from "luxon";

import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const PROMPT_VERSION = "noshow_v1_2026-05-07";

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

export const getLatestForAppointment = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (!isStaff(actor.role as AppRole)) return null;

    const rows = await ctx.db
      .query("appointmentNoShowPredictions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .order("desc")
      .take(1);
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt < Date.now()) return null;
    return row;
  },
});

export const getLatestForAppointmentInternal = query({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("appointmentNoShowPredictions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .order("desc")
      .take(1);
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt < Date.now()) return null;
    return row;
  },
});

export const savePrediction = mutation({
  args: {
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    probability: v.number(),
    model: v.string(),
    promptVersion: v.string(),
    rationale: v.string(),
    features: v.optional(v.string()),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const clamped = Math.max(0, Math.min(1, args.probability));
    await ctx.db.insert("appointmentNoShowPredictions", {
      appointmentId: args.appointmentId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      probability: clamped,
      model: args.model,
      promptVersion: args.promptVersion,
      rationale: args.rationale.slice(0, 500),
      features: args.features,
      createdAt: now,
      updatedAt: now,
      expiresAt: args.expiresAt,
    });
  },
});

function simpleTrend(values: number[]) {
  if (values.length < 2) return "flat";
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  if (last > first + 2) return "up";
  if (last < first - 2) return "down";
  return "flat";
}

export const computeForAppointment = action({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const appt = await ctx.runQuery(
      api.noShowPredictions.loadAppointmentContext,
      { appointmentId: args.appointmentId },
    );
    if (!appt) return;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey.includes("<")) {
      // No AI key; fallback heuristic prediction.
      const probability = appt.heuristicProbability;
      await ctx.runMutation(api.noShowPredictions.savePrediction, {
        appointmentId: appt.appointmentId,
        patientId: appt.patientId,
        therapistId: appt.therapistId,
        probability,
        model: "heuristic",
        promptVersion: PROMPT_VERSION,
        rationale: appt.heuristicRationale,
        features: JSON.stringify(appt.features),
        expiresAt: appt.expiresAt,
      });
      return;
    }

    const model =
      process.env.ANTHROPIC_NOSHOW_MODEL ?? "claude-3-5-sonnet-latest";
    const payload = {
      model,
      max_tokens: 500,
      temperature: 0.2,
      system:
        "You are a clinical operations risk model. Output ONLY valid JSON. Do not include any PHI or identifying details. Use only the provided aggregate features.",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                instructions: {
                  output: {
                    shape:
                      "{ probability: number (0..1), rationale: string (<= 250 chars, no PHI) }",
                    rules: [
                      "Probability is the chance the patient will not attend (no-show) without cancelling.",
                      "Rationale must reference only aggregate features (counts, days, trends).",
                      "Never mention diagnoses, free-text intake content, or anything personally identifying.",
                    ],
                  },
                },
                appointment: {
                  startsAtUtcMs: appt.startsAtUtcMs,
                },
                features: appt.features,
              }),
            },
          ],
        },
      ],
    };

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      await ctx.runMutation(api.noShowPredictions.savePrediction, {
        appointmentId: appt.appointmentId,
        patientId: appt.patientId,
        therapistId: appt.therapistId,
        probability: appt.heuristicProbability,
        model: "heuristic_fallback",
        promptVersion: PROMPT_VERSION,
        rationale: appt.heuristicRationale,
        features: JSON.stringify(appt.features),
        expiresAt: appt.expiresAt,
      });
      return;
    }

    type AnthropicTextPart = { type: "text"; text: string };
    type AnthropicResp = { content?: AnthropicTextPart[] };
    const body = (await response.json()) as AnthropicResp;
    const text = body.content?.find((p) => p.type === "text")?.text;
    if (!text) return;

    try {
      const parsed = JSON.parse(text) as {
        probability: number;
        rationale: string;
      };
      const probability = Math.max(
        0,
        Math.min(1, Number(parsed.probability) || 0),
      );
      const rationale =
        String(parsed.rationale || "").slice(0, 250) || appt.heuristicRationale;
      await ctx.runMutation(api.noShowPredictions.savePrediction, {
        appointmentId: appt.appointmentId,
        patientId: appt.patientId,
        therapistId: appt.therapistId,
        probability,
        model,
        promptVersion: PROMPT_VERSION,
        rationale,
        features: JSON.stringify(appt.features),
        expiresAt: appt.expiresAt,
      });
    } catch {
      // Ignore.
    }
  },
});

export const loadAppointmentContext = query({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;
    if (appt.status !== "scheduled") return null;

    const patient = await ctx.db.get(appt.patientId);
    const therapist = await ctx.db.get(appt.therapistId);
    if (!patient || !therapist) return null;

    const appUser = patient.clerkUserId
      ? await ctx.db
          .query("appUsers")
          .withIndex("by_clerk_user_id", (q) =>
            q.eq("clerkUserId", patient.clerkUserId ?? ""),
          )
          .unique()
      : null;

    const stats = await ctx.db
      .query("patientAppointmentStats")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .unique();

    const lastFive = stats?.lastFiveOutcomes ?? [];
    const recentMissed = lastFive.filter(
      (v) => v === "no_show" || v === "late_cancel",
    ).length;

    const daysSincePatientCreated = Math.max(
      0,
      Math.floor((Date.now() - patient.createdAt) / (24 * 60 * 60 * 1000)),
    );
    const daysSinceSignIn = appUser?.lastSignInAt
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - appUser.lastSignInAt) / (24 * 60 * 60 * 1000),
          ),
        )
      : null;

    const recentScreenings = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .order("desc")
      .take(8);

    const phq = recentScreenings
      .filter((s) => s.screeningType === "phq9")
      .slice(0, 3)
      .map((s) => s.totalScore);
    const gad = recentScreenings
      .filter((s) => s.screeningType === "gad7")
      .slice(0, 3)
      .map((s) => s.totalScore);

    const now = Date.now();
    const hoursUntil =
      Math.round(((appt.startsAt - now) / (60 * 60 * 1000)) * 10) / 10;

    const features = {
      daysSincePatientCreated,
      daysSinceSignIn,
      noShowCount: stats?.noShowCount ?? 0,
      lateCancelCount: stats?.lateCancelCount ?? 0,
      sameDayRescheduleCount: stats?.sameDayRescheduleCount ?? 0,
      recentMissed,
      hoursUntilAppointment: hoursUntil,
      phq9Trend: simpleTrend([...phq].reverse()),
      gad7Trend: simpleTrend([...gad].reverse()),
      lastConfirmedAtHoursAgo: appt.patientConfirmedAt
        ? Math.round(((now - appt.patientConfirmedAt) / 3600000) * 10) / 10
        : null,
    };

    // Heuristic baseline probability.
    let p = 0.18;
    if ((stats?.noShowCount ?? 0) >= 2) p += 0.18;
    if (recentMissed >= 2) p += 0.18;
    if (daysSincePatientCreated <= 7) p += 0.08;
    if (daysSinceSignIn !== null && daysSinceSignIn >= 14) p += 0.08;
    if (appt.patientConfirmedAt) p -= 0.08;
    p = Math.max(0.05, Math.min(0.85, p));

    const heuristicRationale =
      p >= 0.4
        ? "Elevated missed-visit pattern and engagement timing."
        : "Baseline risk based on recent attendance and engagement.";

    const expiresAt = appt.startsAt + 2 * 60 * 60 * 1000;

    return {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      startsAtUtcMs: appt.startsAt,
      therapistName: therapist.displayName ?? "Therapist",
      features,
      heuristicProbability: p,
      heuristicRationale,
      expiresAt,
    };
  },
});

export const recordOutcome = mutation({
  args: {
    appointmentId: v.id("appointments"),
    outcome: v.union(
      v.literal("kept"),
      v.literal("no_show"),
      v.literal("cancelled"),
    ),
    occurredAt: v.number(),
  },
  handler: async (ctx, args) => {
    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return;

    const latest = await ctx.db
      .query("appointmentNoShowPredictions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", args.appointmentId),
      )
      .order("desc")
      .take(1);
    const pred = latest[0];

    await ctx.db.insert("appointmentNoShowOutcomes", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      predictedProbability: pred?.probability,
      outcome: args.outcome,
      occurredAt: args.occurredAt,
      createdAt: Date.now(),
    });
  },
});

export const performanceSummary = query({
  args: { actorClerkUserId: v.string(), lookbackDays: v.number() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    if (actor.role !== "admin" && actor.role !== "supervisor") return null;

    const days = Math.max(7, Math.min(365, Math.floor(args.lookbackDays)));
    const start = DateTime.now().minus({ days }).toMillis();

    const outcomes = await ctx.db
      .query("appointmentNoShowOutcomes")
      .withIndex("by_occurred_at", (q) => q.gte("occurredAt", start))
      .collect();

    const scored = outcomes.filter(
      (o) => typeof o.predictedProbability === "number",
    );
    const total = scored.length;
    const noShows = scored.filter((o) => o.outcome === "no_show").length;

    const brier = total
      ? scored.reduce((sum, o) => {
          const y = o.outcome === "no_show" ? 1 : 0;
          const p = Math.max(0, Math.min(1, o.predictedProbability ?? 0));
          return sum + (p - y) * (p - y);
        }, 0) / total
      : null;

    const threshold = 0.4;
    const flagged = scored.filter(
      (o) => (o.predictedProbability ?? 0) >= threshold,
    );
    const flaggedCount = flagged.length;
    const flaggedNoShows = flagged.filter(
      (o) => o.outcome === "no_show",
    ).length;

    const notFlagged = scored.filter(
      (o) => (o.predictedProbability ?? 0) < threshold,
    );
    const notFlaggedNoShows = notFlagged.filter(
      (o) => o.outcome === "no_show",
    ).length;

    const precision = flaggedCount ? flaggedNoShows / flaggedCount : null;
    const recall = noShows ? flaggedNoShows / noShows : null;
    const baseRate = total ? noShows / total : null;

    return {
      lookbackDays: days,
      total,
      noShows,
      baseRate,
      threshold,
      flaggedCount,
      precision,
      recall,
      brier,
      notFlaggedNoShows,
    };
  },
});

export const computeSoonForTherapist = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new Error("Not authorized.");
    if (!isStaff(actor.role as AppRole)) throw new Error("Not authorized.");

    // Compute for the next 14 days of this therapist's scheduled appointments (best effort).
    const therapist = actor.email
      ? await ctx.db
          .query("therapists")
          .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
          .unique()
      : null;
    if (!therapist) return;

    const now = Date.now();
    const horizon = now + 14 * 24 * 60 * 60 * 1000;
    const appts = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapist._id))
      .filter((q) => q.eq(q.field("status"), "scheduled"))
      .filter((q) => q.gte(q.field("startsAt"), now))
      .filter((q) => q.lt(q.field("startsAt"), horizon))
      .order("asc")
      .take(50);

    for (const appt of appts) {
      await ctx.scheduler.runAfter(
        0,
        api.noShowPredictions.computeForAppointment,
        { appointmentId: appt._id },
      );
    }
  },
});
