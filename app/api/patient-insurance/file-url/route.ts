import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as { storageId?: string };

  if (!body.storageId) {
    return NextResponse.json({ error: "Missing storage ID." }, { status: 400 });
  }

  const targetPatientId = await getActivePatientIdFromCookies();
  const url = await getConvexServerClient().query(
    api.insurance.getFileUrlForMine,
    {
      actorClerkUserId: userId,
      targetPatientId,
      storageId: body.storageId as Id<"_storage">,
    },
  );

  if (!url) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  return NextResponse.json({ url });
}
