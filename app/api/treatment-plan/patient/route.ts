import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const client = getConvexServerClient();
  const patientId = await getActivePatientIdFromCookies();
  if (!patientId)
    return Response.json({ error: "Missing patient context" }, { status: 400 });

  const result = await client.query(
    api.treatmentPlans.getActivePlanForPatientPortal,
    {
      actorClerkUserId: userId,
      patientId,
    },
  );

  return Response.json({ ok: true, result });
}
