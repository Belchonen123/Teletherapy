import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import {
  defaultPatientContextCookieValue,
  getPatientContextCookieName,
  normalizePatientContextCookieValue,
  serializePatientContextCookieValue,
} from "@/lib/patient-context";

const switchSchema = z.object({
  action: z.enum(["switch", "clear"]),
  patientId: z.string().optional(),
});

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cookie = normalizePatientContextCookieValue(
    (await cookies()).get(getPatientContextCookieName())?.value,
  );

  const client = getConvexServerClient();
  const context = await client.query(api.patients.resolveContextForActor, {
    actorClerkUserId: userId,
    activePatientId: cookie.activePatientId as Id<"patients"> | undefined,
  });

  return Response.json(context);
}

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = switchSchema.safeParse(await request.json().catch(() => ({})));

  if (!parsed.success) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const store = await cookies();

  if (parsed.data.action === "clear") {
    store.set(
      getPatientContextCookieName(),
      serializePatientContextCookieValue(defaultPatientContextCookieValue()),
      {
        path: "/",
        maxAge: 0,
      },
    );

    return Response.json({ mode: "self" });
  }

  if (!parsed.data.patientId) {
    return Response.json({ error: "Patient id is required." }, { status: 400 });
  }

  const client = getConvexServerClient();
  const resolved = await client.query(api.patients.resolveContextForActor, {
    actorClerkUserId: userId,
    activePatientId: parsed.data.patientId as Id<"patients">,
  });

  if (!resolved || !resolved.allowed) {
    return Response.json(
      { error: "You do not have permission to manage this patient." },
      { status: 403 },
    );
  }

  store.set(
    getPatientContextCookieName(),
    serializePatientContextCookieValue({
      mode: "dependent",
      activePatientId: parsed.data.patientId,
    }),
    {
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      sameSite: "lax",
    },
  );

  return Response.json({
    mode: "dependent",
    activePatientId: parsed.data.patientId,
    patient: resolved.patient,
  });
}
