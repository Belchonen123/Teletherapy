"use server";

import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

const overrideSchema = z.object({
  appointmentId: z.string().min(1),
  reason: z.string().min(3).max(500),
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
