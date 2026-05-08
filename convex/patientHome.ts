import { v } from "convex/values";

import { query } from "./_generated/server";
import { resolveContextForActor } from "./patientAccess";

function titleFromHomeworkSnapshot(snapshotJson: string) {
  try {
    const snapshot = JSON.parse(snapshotJson) as { title?: string };
    return snapshot.title || "Homework";
  } catch {
    return "Homework";
  }
}

export const getSummary = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const context = await resolveContextForActor(ctx, args.actorClerkUserId);

    if (!context.allowed || !context.patientId || !context.patient) {
      return null;
    }

    const now = Date.now();
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    const patient = context.patient;

    const upcomingAppointments = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", context.patientId).gte("startsAt", now),
      )
      .order("asc")
      .take(20);

    const nextAppointment =
      upcomingAppointments.find((appointment) => appointment.status === "scheduled") ??
      null;

    const therapist = nextAppointment
      ? await ctx.db.get(nextAppointment.therapistId)
      : null;

    const recentAppointments = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId))
      .order("desc")
      .take(20);

    const messageGroups = await Promise.all(
      recentAppointments.map(async (appointment) => {
        const messages = await ctx.db
          .query("sessionMessages")
          .withIndex("by_appointment", (q) => q.eq("appointmentId", appointment._id))
          .order("desc")
          .take(10);

        return messages.map((message) => ({
          _id: message._id,
          appointmentId: appointment._id,
          appointmentStartsAt: appointment.startsAt,
          senderRole: message.senderRole,
          body: message.body,
          createdAt: message.createdAt,
          fromCurrentUser: message.senderClerkUserId === args.actorClerkUserId,
        }));
      }),
    );

    const messages = messageGroups
      .flat()
      .sort((a, b) => b.createdAt - a.createdAt);

    const secureThreads = await ctx.db
      .query("secureMessageThreads")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId))
      .order("desc")
      .take(25);
    const secureMessageGroups = await Promise.all(
      secureThreads.map(async (thread) => {
        const latestMessage = await ctx.db
          .query("secureMessages")
          .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
          .order("desc")
          .first();

        return latestMessage
          ? [
              {
                _id: latestMessage._id,
                appointmentId: null,
                appointmentStartsAt: null,
                senderRole: latestMessage.senderRole,
                body: latestMessage.body,
                createdAt: latestMessage.createdAt,
                fromCurrentUser:
                  latestMessage.senderClerkUserId === args.actorClerkUserId,
              },
            ]
          : [];
      }),
    );
    const secureMessages = secureMessageGroups.flat();
    const allMessages = [...messages, ...secureMessages].sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    const recentCareTeamMessageCount = allMessages.filter(
      (message) => !message.fromCurrentUser && message.createdAt >= thirtyDaysAgo,
    ).length;

    const homework = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", context.patientId))
      .order("desc")
      .take(20);

    const openHomework = homework.filter(
      (assignment) => assignment.status !== "completed",
    );

    const latestHomework = homework[0] ?? null;

    return {
      patient: {
        _id: patient._id,
        displayName: patient.displayName,
        status: patient.status,
        registrationStep: patient.registrationStep ?? null,
        registrationCompletedAt: patient.registrationCompletedAt ?? null,
      },
      intake: {
        completed: Boolean(patient.registrationCompletedAt),
        label: patient.registrationCompletedAt
          ? "Completed"
          : patient.registrationStep
            ? "In progress"
            : "Not started",
      },
      nextSession: nextAppointment
        ? {
            _id: nextAppointment._id,
            therapistDisplayName: therapist?.displayName ?? "Therapist",
            startsAt: nextAppointment.startsAt,
            endsAt: nextAppointment.endsAt,
            visitType: nextAppointment.visitType,
            modality: nextAppointment.modality ?? "telehealth",
            status: nextAppointment.status,
          }
        : null,
      messages: {
        recentCareTeamCount: recentCareTeamMessageCount,
        latest: allMessages.slice(0, 10),
      },
      homework: {
        openCount: openHomework.length,
        totalCount: homework.length,
        latest: latestHomework
          ? {
              _id: latestHomework._id,
              title:
                latestHomework.customTitle ??
                titleFromHomeworkSnapshot(latestHomework.templateSnapshotJson),
              status: latestHomework.status,
              dueAt: latestHomework.dueAt ?? null,
            }
          : null,
      },
    };
  },
});
