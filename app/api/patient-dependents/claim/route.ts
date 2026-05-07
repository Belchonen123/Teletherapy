import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { defaultPatientContextCookieValue } from "@/lib/patient-context";
import { getConvexServerClient } from "@/lib/convex-server";

const claimPayload = z.object({
  token: z.string().trim().min(6),
});

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = claimPayload.safeParse(await request.json().catch(() => ({})));

  if (!parsed.success) {
    return NextResponse.json({ error: "Missing token." }, { status: 400 });
  }

  const patientId = await getConvexServerClient().mutation(
    api.patients.claimMinorPatient,
    {
      actorClerkUserId: userId,
      token: parsed.data.token,
    },
  );

  const jar = await cookies();
  jar.set(
    "teletherapy_active_patient",
    JSON.stringify({
      ...defaultPatientContextCookieValue(),
      activePatientId: patientId,
    }),
    {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    },
  );

  return NextResponse.json({ patientId });
}
