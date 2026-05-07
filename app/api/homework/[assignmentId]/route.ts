import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

const postSchema = z.object({
  action: z.enum(["start", "save", "complete"]),
  responses: z
    .array(z.object({ fieldId: z.string(), value: z.string() }))
    .optional(),
  journalNote: z.string().optional(),
});

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ assignmentId: string }> },
) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const patientId = await getActivePatientIdFromCookies();
  if (!patientId)
    return Response.json({ error: "No patient context." }, { status: 400 });

  const { assignmentId } = await ctx.params;
  const convex = getConvexServerClient();
  const result = await convex.query(api.homework.getAssignmentForPatient, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    assignmentId: assignmentId as Id<"homeworkAssignments">,
  });

  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true, result });
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ assignmentId: string }> },
) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const patientId = await getActivePatientIdFromCookies();
  if (!patientId)
    return Response.json({ error: "No patient context." }, { status: 400 });

  const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const { assignmentId } = await ctx.params;
  const convex = getConvexServerClient();

  if (parsed.data.action === "start") {
    await convex.mutation(api.homework.markStarted, {
      actorClerkUserId: userId,
      patientId: patientId as Id<"patients">,
      assignmentId: assignmentId as Id<"homeworkAssignments">,
    });
    return Response.json({ ok: true });
  }

  if (parsed.data.action === "save") {
    await convex.mutation(api.homework.saveResponses, {
      actorClerkUserId: userId,
      patientId: patientId as Id<"patients">,
      assignmentId: assignmentId as Id<"homeworkAssignments">,
      responses: parsed.data.responses ?? [],
      journalNote: parsed.data.journalNote,
    });
    return Response.json({ ok: true });
  }

  await convex.mutation(api.homework.markCompleted, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    assignmentId: assignmentId as Id<"homeworkAssignments">,
  });
  return Response.json({ ok: true });
}
