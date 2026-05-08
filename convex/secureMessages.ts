import { ConvexError, v } from "convex/values";

import { type MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { resolveContextForActor } from "./patientAccess";

const recipientKind = v.union(
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

function normalizeSubject(subject?: string) {
  const trimmed = subject?.trim();
  return trimmed ? trimmed.slice(0, 120) : "Patient message";
}

function normalizeBody(body: string) {
  const trimmed = body.trim();

  if (trimmed.length < 2) {
    throw new ConvexError("Message is too short.");
  }

  return trimmed.slice(0, 4000);
}

async function auditMessage(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    patientId: string;
    threadId: string;
    action: string;
    recipientKind: "therapist" | "supervisor" | "admin";
  },
) {
  await ctx.db.insert("auditEvents", {
    actorId: args.actorClerkUserId,
    action: args.action,
    resourceType: "secureMessage",
    resourceId: args.threadId,
    metadata: JSON.stringify({
      targetPatientId: args.patientId,
      recipientKind: args.recipientKind,
    }),
    createdAt: Date.now(),
  });
}

export const getPatientMailbox = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const context = await resolveContextForActor(ctx, args.actorClerkUserId);

    if (!context.allowed || !context.patientId || !context.patient) {
      return null;
    }

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId))
      .order("desc")
      .take(50);

    const therapistIds = Array.from(
      new Set(appointments.map((appointment) => appointment.therapistId)),
    );
    const therapists = (
      await Promise.all(
        therapistIds.map(async (therapistId) => await ctx.db.get(therapistId)),
      )
    ).filter(Boolean);

    const staffUsers = await ctx.db.query("appUsers").collect();
    const supervisors = staffUsers
      .filter((user) => user.role === "supervisor" && !user.deletedAt)
      .slice(0, 10);
    const admins = staffUsers
      .filter((user) => user.role === "admin" && !user.deletedAt)
      .slice(0, 10);

    const threads = await ctx.db
      .query("secureMessageThreads")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId))
      .order("desc")
      .take(25);

    const threadRows = await Promise.all(
      threads.map(async (thread) => {
        const latestMessage = await ctx.db
          .query("secureMessages")
          .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
          .order("desc")
          .first();

        return {
          _id: thread._id,
          recipientKind: thread.recipientKind,
          recipientLabel: thread.recipientLabel,
          subject: thread.subject,
          status: thread.status,
          lastMessageAt: thread.lastMessageAt,
          latestMessage: latestMessage
            ? {
                _id: latestMessage._id,
                body: latestMessage.body,
                senderRole: latestMessage.senderRole,
                createdAt: latestMessage.createdAt,
                fromCurrentUser:
                  latestMessage.senderClerkUserId === args.actorClerkUserId,
              }
            : null,
        };
      }),
    );

    return {
      patient: {
        _id: context.patient._id,
        displayName: context.patient.displayName,
      },
      recipients: [
        ...therapists.map((therapist) => ({
          key: `therapist:${therapist!._id}`,
          kind: "therapist" as const,
          therapistId: therapist!._id,
          label: therapist!.displayName,
          description: therapist!.credentials ?? "Therapist",
        })),
        ...supervisors.map((supervisor) => ({
          key: `supervisor:${supervisor.clerkUserId}`,
          kind: "supervisor" as const,
          staffClerkUserId: supervisor.clerkUserId,
          label:
            [supervisor.firstName, supervisor.lastName].filter(Boolean).join(" ") ||
            supervisor.email ||
            "Supervisor",
          description: "Supervisor",
        })),
        ...admins.map((admin) => ({
          key: `admin:${admin.clerkUserId}`,
          kind: "admin" as const,
          staffClerkUserId: admin.clerkUserId,
          label:
            [admin.firstName, admin.lastName].filter(Boolean).join(" ") ||
            admin.email ||
            "Admin",
          description: "Admin",
        })),
      ],
      threads: threadRows,
    };
  },
});

export const sendPatientMessage = mutation({
  args: {
    actorClerkUserId: v.string(),
    recipientKind,
    therapistId: v.optional(v.id("therapists")),
    staffClerkUserId: v.optional(v.string()),
    subject: v.optional(v.string()),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const context = await resolveContextForActor(ctx, args.actorClerkUserId);

    if (!context.allowed || !context.patientId || !context.patient) {
      throw new ConvexError("No patient context available.");
    }

    if (args.recipientKind === "therapist" && !args.therapistId) {
      throw new ConvexError("Choose a therapist.");
    }

    if (args.recipientKind !== "therapist" && !args.staffClerkUserId) {
      throw new ConvexError("Choose a staff recipient.");
    }

    const body = normalizeBody(args.body);
    const subject = normalizeSubject(args.subject);
    const now = Date.now();
    let recipientLabel = "Care team";

    if (args.recipientKind === "therapist" && args.therapistId) {
      const therapist = await ctx.db.get(args.therapistId);
      if (!therapist) {
        throw new ConvexError("Therapist not found.");
      }
      recipientLabel = therapist.displayName;
    } else if (args.staffClerkUserId) {
      const staff = await ctx.db
        .query("appUsers")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.staffClerkUserId!),
        )
        .unique();
      if (!staff || staff.deletedAt || staff.role !== args.recipientKind) {
        throw new ConvexError("Staff recipient not found.");
      }
      recipientLabel =
        [staff.firstName, staff.lastName].filter(Boolean).join(" ") ||
        staff.email ||
        (args.recipientKind === "supervisor" ? "Supervisor" : "Admin");
    }

    const threadId = await ctx.db.insert("secureMessageThreads", {
      patientId: context.patientId,
      patientClerkUserId: context.patient.clerkUserId,
      recipientKind: args.recipientKind,
      therapistId: args.therapistId,
      staffClerkUserId: args.staffClerkUserId,
      recipientLabel,
      subject,
      status: "open",
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("secureMessages", {
      threadId,
      patientId: context.patientId,
      senderClerkUserId: args.actorClerkUserId,
      senderRole: "patient",
      body,
      createdAt: now,
    });

    await auditMessage(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      patientId: context.patientId,
      threadId,
      action: "secure_message.sent",
      recipientKind: args.recipientKind,
    });

    return { threadId };
  },
});
