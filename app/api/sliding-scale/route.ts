import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import type { Id } from "@/convex/_generated/dataModel";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

const patchSchema = z.object({
  householdSize: z.number().int().min(1).max(12),
  annualIncomeDollars: z.number().int().min(0).max(5_000_000),
  incomeDocStorageIds: z.array(z.string()).max(5).default([]),
});

export async function GET() {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const convex = getConvexServerClient();
  const activePatientId = await getActivePatientIdFromCookies();
  const profile = await convex.query(api.slidingScale.getMyProfile, {
    actorClerkUserId: userId,
    targetPatientId: (activePatientId ?? undefined) as
      | Id<"patients">
      | undefined,
  });
  return Response.json({ profile });
}

export async function PATCH(req: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: "Invalid input" }, { status: 400 });

  const convex = getConvexServerClient();
  const activePatientId = await getActivePatientIdFromCookies();
  const annualIncomeCents = parsed.data.annualIncomeDollars * 100;

  const storageIds = parsed.data.incomeDocStorageIds.filter(
    (s) => typeof s === "string" && s.length > 0,
  ) as Array<Id<"_storage">>;

  const profile = await convex.mutation(api.slidingScale.upsertMyProfile, {
    clerkUserId: userId,
    targetPatientId: (activePatientId ?? undefined) as
      | Id<"patients">
      | undefined,
    householdSize: parsed.data.householdSize,
    annualIncomeCents,
    incomeDocStorageIds: storageIds,
  });

  return Response.json({ profile });
}
