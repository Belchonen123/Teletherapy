import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const patientId = await getActivePatientIdFromCookies();
  if (!patientId) return Response.json({ ok: true, items: [] });

  const convex = getConvexServerClient();
  const items = await convex.query(api.homework.listForPatient, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
  });

  return Response.json({ ok: true, items });
}

