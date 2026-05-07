import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

type CancelReason =
  | "feeling_better"
  | "scheduling_conflict"
  | "too_expensive"
  | "not_a_fit"
  | "other";

const schema = z.object({
  appointmentId: z.string().min(1),
  reason: z
    .union([
      z.literal("feeling_better"),
      z.literal("scheduling_conflict"),
      z.literal("too_expensive"),
      z.literal("not_a_fit"),
      z.literal("other"),
      z.literal(""),
    ])
    .optional(),
  note: z.string().optional(),
});

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.redirect(new URL("/sign-in", request.url));
  }

  const form = await request.formData();
  const parsed = schema.safeParse({
    appointmentId: form.get("appointmentId"),
    reason: form.get("reason"),
    note: form.get("note"),
  });

  if (!parsed.success) {
    return Response.redirect(new URL("/patient/appointments", request.url));
  }

  await getConvexServerClient().mutation(api.appointmentManagement.cancelByPatient, {
    actorClerkUserId: userId,
    targetPatientId: await getActivePatientIdFromCookies(),
    appointmentId: parsed.data.appointmentId as Id<"appointments">,
    reason: (parsed.data.reason && parsed.data.reason !== ""
      ? (parsed.data.reason as CancelReason)
      : undefined),
    note: parsed.data.note,
  });

  return Response.redirect(new URL("/patient/appointments", request.url));
}
