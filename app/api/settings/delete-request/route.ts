import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { deletionRequestSchema } from "@/lib/settings";

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = await getCurrentRole();

  if (role !== "patient") {
    return NextResponse.json(
      { error: "Account deletion requests are currently patient-only." },
      { status: 403 },
    );
  }

  const parsed = deletionRequestSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please shorten the request note and try again." },
      { status: 400 },
    );
  }

  const settings = await getConvexServerClient().mutation(
    api.settings.requestAccountDeletion,
    {
      clerkUserId: userId,
      reason: parsed.data.reason?.trim() || undefined,
    },
  );

  return NextResponse.json({ settings });
}
