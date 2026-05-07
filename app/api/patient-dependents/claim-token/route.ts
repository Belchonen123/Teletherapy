import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

const claimTokenPayload = z.object({
  patientId: z.string().min(1),
});

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = claimTokenPayload.safeParse(
    await request.json().catch(() => ({})),
  );

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a patient ID." },
      { status: 400 },
    );
  }

  const result = await getConvexServerClient().mutation(
    api.patients.issueMinorClaimToken,
    {
      actorClerkUserId: userId,
      patientId: parsed.data.patientId as Id<"patients">,
    },
  );

  return NextResponse.json(result);
}
