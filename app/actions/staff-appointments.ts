"use server";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

const overrideSchema = z.object({
  appointmentId: z.string().min(1),
  reason: z.string().min(3).max(500),
});

const updateSchema = z.object({
  appointmentId: z.string().min(1),
  patientId: z.string().min(1),
  startsAtLocal: z.string().min(1),
  durationMinutes: z.coerce.number().int().min(15).max(180),
  modality: z.enum(["telehealth", "in_person"]),
  visitType: z.enum(["initial", "individual", "family", "group"]),
  status: z.enum(["scheduled", "completed", "cancelled", "no_show"]),
  note: z.string().max(500).optional(),
});

export async function staffOverridePolicy(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("unauthorized");
  }

  const parsed = overrideSchema.safeParse({
    appointmentId: formData.get("appointmentId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    throw new Error("bad_request");
  }

  await getConvexServerClient().mutation(
    api.appointmentManagement.overridePolicyForAppointment,
    {
      actorClerkUserId: userId,
      appointmentId: parsed.data.appointmentId as Id<"appointments">,
      reason: parsed.data.reason,
    },
  );
}

export async function staffUpdateAppointment(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("unauthorized");
  }

  const parsed = updateSchema.safeParse({
    appointmentId: formData.get("appointmentId"),
    patientId: formData.get("patientId"),
    startsAtLocal: formData.get("startsAtLocal"),
    durationMinutes: formData.get("durationMinutes"),
    modality: formData.get("modality"),
    visitType: formData.get("visitType"),
    status: formData.get("status"),
    note: formData.get("note") ?? undefined,
  });
  if (!parsed.success) {
    throw new Error("bad_request");
  }

  const startsAt = new Date(parsed.data.startsAtLocal).getTime();
  if (!Number.isFinite(startsAt)) {
    throw new Error("bad_request");
  }

  await getConvexServerClient().mutation(api.appointmentManagement.updateByStaff, {
    actorClerkUserId: userId,
    appointmentId: parsed.data.appointmentId as Id<"appointments">,
    startsAt,
    durationMinutes: parsed.data.durationMinutes,
    modality: parsed.data.modality,
    visitType: parsed.data.visitType,
    status: parsed.data.status,
    note: parsed.data.note?.trim() || undefined,
  });

  redirect(`/staff/patients/${parsed.data.patientId}`);
}
