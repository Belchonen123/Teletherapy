import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return jsonResponse({ error: "Unauthorized" }, 401);

  const url = new URL(request.url);
  const patientId = url.searchParams.get("patientId");
  if (!patientId) return jsonResponse({ error: "patientId is required" }, 400);

  const convex = getConvexServerClient();

  // Verify role and redaction behavior server-side by using the timeline query itself.
  const timeline = await convex.query(api.patientTimeline.timelineForPatient, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    from: Date.now() - 365 * 24 * 60 * 60 * 1000,
    includeTypes: [
      "screening",
      "note",
      "treatment_plan",
      "homework",
      "crisis",
      "appointment",
    ],
  });

  // Require ROI consent for export.
  const consents = await convex.query(api.consents.listMine, {
    actorClerkUserId: userId,
    targetPatientId: patientId as Id<"patients">,
  });
  const roi = (consents ?? []).find(
    (c: { formType?: string; status?: string }) =>
      c.formType === "release_of_information" && c.status === "signed",
  );
  if (!roi) {
    return jsonResponse(
      {
        error:
          "Export requires signed Release of Information consent for this patient.",
      },
      403,
    );
  }

  if (!timeline?.canSeeClinicalNotes) {
    return jsonResponse(
      { error: "Your role cannot export clinical notes." },
      403,
    );
  }

  return new Response(
    JSON.stringify(
      { patientId, exportedAt: new Date().toISOString(), timeline },
      null,
      2,
    ),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename=\"patient-${patientId}-export.json\"`,
      },
    },
  );
}
