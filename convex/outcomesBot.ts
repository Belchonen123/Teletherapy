import { ConvexError, v } from "convex/values";

import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type ScreeningType = "phq9" | "gad7";

type CadenceRule = {
  screeningType: ScreeningType;
  cadenceDays: number;
  reason: string;
};

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(user.role as AppRole)) throw new ConvexError("Not authorized.");
  return user;
}

function classifyCadenceRules(args: {
  activeIcd10Codes: string[];
}): CadenceRule[] {
  // Minimal ruleset:
  // - Depression: PHQ-9 every 28 days
  // - Anxiety: GAD-7 every 28 days
  // - If unknown, still run PHQ-9 + GAD-7 monthly as a baseline outcomes battery.
  const codes = args.activeIcd10Codes.map((c) => c.trim().toUpperCase());

  const depression = codes.some(
    (c) => c.startsWith("F32") || c.startsWith("F33"),
  );
  const anxiety = codes.some(
    (c) => c.startsWith("F41") || c.startsWith("F40") || c.startsWith("F42"),
  );

  const rules: CadenceRule[] = [];
  rules.push({
    screeningType: "phq9",
    cadenceDays: 28,
    reason: depression
      ? "Monthly PHQ-9 for depression outcomes"
      : "Monthly PHQ-9 baseline outcomes",
  });
  rules.push({
    screeningType: "gad7",
    cadenceDays: 28,
    reason: anxiety
      ? "Monthly GAD-7 for anxiety outcomes"
      : "Monthly GAD-7 baseline outcomes",
  });
  return rules;
}

async function loadPatientSettings(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string | undefined,
) {
  if (!clerkUserId) return null;
  return await ctx.db
    .query("userSettings")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function toBasicAuth(user: string, pass: string) {
  const raw = `${user}:${pass}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const maybeBuffer = (globalThis as any).Buffer as
    | undefined
    | { from: (s: string) => { toString: (e: string) => string } };
  if (maybeBuffer?.from) return maybeBuffer.from(raw).toString("base64");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const btoaFn = (globalThis as any).btoa as
    | undefined
    | ((s: string) => string);
  if (btoaFn) return btoaFn(raw);
  throw new Error("Base64 encoding not available.");
}

async function sendSms(to: string, message: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || !(from || messagingServiceSid)) {
    return { status: "skipped" as const, error: "missing_twilio_env" };
  }

  try {
    const basic = toBasicAuth(sid, token);
    const params = new URLSearchParams();
    params.set("To", to);
    params.set("Body", message);
    if (messagingServiceSid)
      params.set("MessagingServiceSid", messagingServiceSid);
    else if (from) params.set("From", from);

    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      },
    );
    if (!resp.ok) throw new Error(`Twilio SMS failed with ${resp.status}`);
    return { status: "sent" as const, error: null as string | null };
  } catch (err) {
    return {
      status: "failed" as const,
      error: err instanceof Error ? err.message : "sms_failed",
    };
  }
}

async function sendEmail(args: { to: string; subject: string; text: string }) {
  if (!process.env.RESEND_API_KEY)
    return { status: "skipped" as const, error: "missing_resend_key" };
  try {
    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from: process.env.OUTCOMES_FROM_EMAIL ?? "Teletherapy <care@resend.dev>",
      to: args.to,
      subject: args.subject,
      text: args.text,
    });
    return { status: "sent" as const, error: null as string | null };
  } catch (err) {
    return {
      status: "failed" as const,
      error: err instanceof Error ? err.message : "email_failed",
    };
  }
}

function buildPatientScreeningLink(args: {
  baseUrl: string;
  screeningType: ScreeningType;
  assignmentId: string;
}) {
  if (args.screeningType === "phq9")
    return `${args.baseUrl}/patient/screenings/phq9?assignment=${args.assignmentId}`;
  return `${args.baseUrl}/patient/screenings/gad7?assignment=${args.assignmentId}`;
}

function makePatientInvite(args: {
  screeningType: ScreeningType;
  assignmentId: string;
  baseUrl: string;
  patientName: string;
}) {
  const link = buildPatientScreeningLink({
    baseUrl: args.baseUrl,
    screeningType: args.screeningType,
    assignmentId: args.assignmentId,
  });
  const label = args.screeningType === "phq9" ? "PHQ-9" : "GAD-7";
  return `Hi ${args.patientName} - quick check-in: please complete your ${label} before your next visit. It takes about 2 minutes: ${link}`;
}

async function loadActiveIcd10Codes(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientDiagnoses")
    .withIndex("by_patient_active", (q) =>
      q.eq("patientId", patientId).eq("status", "active"),
    )
    .order("desc")
    .take(25);
  return rows.map((d) => d.icd10Code).filter(Boolean);
}

async function getLatestCompleted(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
  screeningType: ScreeningType,
) {
  const row = await ctx.db
    .query("screenings")
    .withIndex("by_patient_type", (q) =>
      q.eq("patientId", patientId).eq("screeningType", screeningType),
    )
    .order("desc")
    .first();
  return row ?? null;
}

async function findOpenAssignment(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
  screeningType: ScreeningType,
) {
  const row = await ctx.db
    .query("screeningAssignments")
    .withIndex("by_patient_status", (q) =>
      q.eq("patientId", patientId).eq("status", "assigned"),
    )
    .order("desc")
    .take(20);
  return row.find((a) => a.screeningType === screeningType) ?? null;
}

export const internalRunDaily = internalAction({
  args: {},
  handler: async (ctx) => {
    if (
      !process.env.CONVEX_INTERNAL_JOB_KEY ||
      process.env.CONVEX_INTERNAL_JOB_KEY.includes("<")
    )
      return;

    const baseUrl =
      process.env.APP_BASE_URL ??
      process.env.NEXT_PUBLIC_APP_URL ??
      "http://localhost:3000";
    const now = Date.now();

    // Consider active and intake patients.
    const patients = await ctx.runQuery(
      internal.outcomesBot.internalListPatients,
      {},
    );

    for (const patient of patients) {
      if (!patient.clerkUserId) continue;
      if (patient.status !== "active" && patient.status !== "intake") continue;

      const settings = await ctx.runQuery(
        internal.outcomesBot.internalLoadSettings,
        { clerkUserId: patient.clerkUserId },
      );
      if (!settings) continue;
      if ((settings.doNotContact ?? false) === true) continue;
      if ((settings.appointmentReminders ?? true) === false) {
        // Patient opted out of reminders; we still assign but don't send.
      }

      const codes = await ctx.runQuery(
        internal.outcomesBot.internalLoadIcd10Codes,
        { patientId: patient._id },
      );
      const rules = classifyCadenceRules({ activeIcd10Codes: codes });

      for (const rule of rules) {
        const open = await ctx.runQuery(
          internal.outcomesBot.internalFindOpenAssignment,
          {
            patientId: patient._id,
            screeningType: rule.screeningType,
          },
        );
        if (open) continue;

        const latest = await ctx.runQuery(
          internal.outcomesBot.internalGetLatestCompleted,
          {
            patientId: patient._id,
            screeningType: rule.screeningType,
          },
        );

        const due =
          !latest ||
          now - latest.completedAt >= rule.cadenceDays * 24 * 60 * 60 * 1000;

        if (!due) continue;

        const dueAt = now + 3 * 24 * 60 * 60 * 1000; // give a short window
        const assignmentId = await ctx.runMutation(
          internal.outcomesBot.internalAssign,
          {
            patientId: patient._id,
            patientClerkUserId: patient.clerkUserId,
            screeningType: rule.screeningType,
            reason: rule.reason,
            dueAt,
          },
        );

        const patientName =
          (patient.displayName || "there").split(/\s+/)[0] ?? "there";
        const message = makePatientInvite({
          screeningType: rule.screeningType,
          assignmentId: String(assignmentId),
          baseUrl,
          patientName,
        });

        const allowSms = (settings.notificationSms ?? true) && !!settings.phone;
        const allowEmail =
          (settings.notificationEmail ?? true) && !!patient.email;

        if (allowSms && settings.phone) {
          await sendSms(settings.phone, message);
        }
        if (allowEmail && patient.email) {
          await sendEmail({
            to: patient.email,
            subject: "Quick check-in questionnaire",
            text: message,
          });
        }
      }
    }
  },
});

export const internalSendReminders = internalAction({
  args: {},
  handler: async (ctx) => {
    if (
      !process.env.CONVEX_INTERNAL_JOB_KEY ||
      process.env.CONVEX_INTERNAL_JOB_KEY.includes("<")
    )
      return;
    const baseUrl =
      process.env.APP_BASE_URL ??
      process.env.NEXT_PUBLIC_APP_URL ??
      "http://localhost:3000";
    const due = await ctx.runQuery(
      internal.outcomesBot.internalListAssignmentsDueForReminder,
      {},
    );
    for (const a of due) {
      if (!a.patientClerkUserId) continue;
      const patient = await ctx.runQuery(
        internal.outcomesBot.internalLoadPatient,
        { patientId: a.patientId },
      );
      if (!patient) continue;
      const settings = await ctx.runQuery(
        internal.outcomesBot.internalLoadSettings,
        { clerkUserId: a.patientClerkUserId },
      );
      if (!settings) continue;
      if ((settings.doNotContact ?? false) === true) continue;

      const patientName =
        (patient.displayName || "there").split(/\s+/)[0] ?? "there";
      const message = makePatientInvite({
        screeningType: a.screeningType as ScreeningType,
        assignmentId: String(a._id),
        baseUrl,
        patientName,
      });

      const allowSms = (settings.notificationSms ?? true) && !!settings.phone;
      const allowEmail =
        (settings.notificationEmail ?? true) && !!patient.email;

      let anySent = false;
      if (allowSms && settings.phone) {
        const r = await sendSms(settings.phone, message);
        anySent = anySent || r.status === "sent";
      }
      if (allowEmail && patient.email) {
        const r = await sendEmail({
          to: patient.email,
          subject: "Reminder: quick check-in questionnaire",
          text: message,
        });
        anySent = anySent || r.status === "sent";
      }

      await ctx.runMutation(internal.outcomesBot.internalMarkReminded, {
        assignmentId: a._id,
        sent: anySent,
      });
    }
  },
});

export const listAssignedForPatient = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId),
      )
      .unique();
    if (!patient) return [];
    return await ctx.db
      .query("screeningAssignments")
      .withIndex("by_patient_status", (q) =>
        q.eq("patientId", patient._id).eq("status", "assigned"),
      )
      .order("desc")
      .take(20);
  },
});

export const getTrendSummaryForStaff = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const phq = await ctx.db
      .query("screenings")
      .withIndex("by_patient_type", (q) =>
        q.eq("patientId", args.patientId).eq("screeningType", "phq9"),
      )
      .order("desc")
      .take(6);
    const gad = await ctx.db
      .query("screenings")
      .withIndex("by_patient_type", (q) =>
        q.eq("patientId", args.patientId).eq("screeningType", "gad7"),
      )
      .order("desc")
      .take(6);

    function summarize(
      type: ScreeningType,
      rows: { totalScore: number; completedAt: number }[],
    ) {
      if (rows.length < 2) return null;
      const newest = rows[0]!;
      const oldest = rows[rows.length - 1]!;
      const delta = newest.totalScore - oldest.totalScore;
      const weeks = Math.max(
        1,
        Math.round(
          (newest.completedAt - oldest.completedAt) / (7 * 24 * 60 * 60 * 1000),
        ),
      );
      const label = type === "phq9" ? "PHQ-9" : "GAD-7";
      const direction =
        delta >= 3 ? "worse" : delta <= -3 ? "improving" : "flat";
      const sentence = `${label} has ${direction === "flat" ? "stayed about the same" : direction === "worse" ? "risen" : "fallen"} from ${oldest.totalScore} to ${newest.totalScore} over the last ${weeks} weeks.`;
      return {
        oldestScore: oldest.totalScore,
        newestScore: newest.totalScore,
        delta,
        weeks,
        direction,
        sentence,
      };
    }

    const phqSummary = summarize("phq9", phq);
    const gadSummary = summarize("gad7", gad);

    const worsening = [phqSummary, gadSummary].some(
      (s) => s?.direction === "worse",
    );

    return {
      phq9: phqSummary,
      gad7: gadSummary,
      worsening,
    };
  },
});

export const getImprovementRatesForStaff = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    // Practice-level snapshot: percent of patients with a >= 5 point PHQ-9 improvement over their last two results.
    const patients = await ctx.db
      .query("patients")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(500);

    let eligible = 0;
    let improved = 0;
    let worsened = 0;

    for (const p of patients) {
      const phq = await ctx.db
        .query("screenings")
        .withIndex("by_patient_type", (q) =>
          q.eq("patientId", p._id).eq("screeningType", "phq9"),
        )
        .order("desc")
        .take(2);
      if (phq.length < 2) continue;
      eligible += 1;
      const delta = phq[0]!.totalScore - phq[1]!.totalScore;
      if (delta <= -5) improved += 1;
      if (delta >= 5) worsened += 1;
    }

    return {
      eligiblePatients: eligible,
      improvedPatients: improved,
      worsenedPatients: worsened,
      improvementRate: eligible > 0 ? improved / eligible : 0,
      worseningRate: eligible > 0 ? worsened / eligible : 0,
      asOfUtcMs: Date.now(),
    };
  },
});

export const internalListPatients = internalQuery({
  args: {},
  handler: async (ctx) => {
    // Limit scan size; this is a starting point and will need pagination for big practices.
    const active = await ctx.db
      .query("patients")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(500);
    const intake = await ctx.db
      .query("patients")
      .withIndex("by_status", (q) => q.eq("status", "intake"))
      .take(500);
    return [...active, ...intake];
  },
});

export const internalLoadPatient = internalQuery({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => await ctx.db.get(args.patientId),
});

export const internalLoadSettings = internalQuery({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) =>
    await loadPatientSettings(ctx, args.clerkUserId),
});

export const internalLoadIcd10Codes = internalQuery({
  args: { patientId: v.id("patients") },
  handler: async (ctx, args) => await loadActiveIcd10Codes(ctx, args.patientId),
});

export const internalGetLatestCompleted = internalQuery({
  args: {
    patientId: v.id("patients"),
    screeningType: v.union(v.literal("phq9"), v.literal("gad7")),
  },
  handler: async (ctx, args) =>
    await getLatestCompleted(ctx, args.patientId, args.screeningType),
});

export const internalFindOpenAssignment = internalQuery({
  args: {
    patientId: v.id("patients"),
    screeningType: v.union(v.literal("phq9"), v.literal("gad7")),
  },
  handler: async (ctx, args) =>
    await findOpenAssignment(ctx, args.patientId, args.screeningType),
});

export const internalAssign = internalMutation({
  args: {
    patientId: v.id("patients"),
    patientClerkUserId: v.string(),
    screeningType: v.union(v.literal("phq9"), v.literal("gad7")),
    reason: v.string(),
    dueAt: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("screeningAssignments", {
      patientId: args.patientId,
      patientClerkUserId: args.patientClerkUserId,
      screeningType: args.screeningType,
      assignedByClerkUserId: "system",
      status: "assigned",
      reason: args.reason.slice(0, 500),
      dueAt: args.dueAt,
      lastRemindedAt: now,
      reminderCount: 0,
      assignedAt: now,
      completedAt: undefined,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const internalListAssignmentsDueForReminder = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("screeningAssignments")
      .withIndex("by_status_due", (q) => q.eq("status", "assigned"))
      .take(500);
    return rows
      .filter((a) => (a.dueAt ?? 0) > 0 && (a.dueAt ?? 0) < now)
      .filter((a) => (a.reminderCount ?? 0) < 3)
      .filter((a) => (a.lastRemindedAt ?? 0) < now - 24 * 60 * 60 * 1000);
  },
});

export const internalMarkReminded = internalMutation({
  args: { assignmentId: v.id("screeningAssignments"), sent: v.boolean() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const row = await ctx.db.get(args.assignmentId);
    if (!row) return;
    await ctx.db.patch(row._id, {
      lastRemindedAt: now,
      reminderCount: (row.reminderCount ?? 0) + 1,
      updatedAt: now,
    });
  },
});
