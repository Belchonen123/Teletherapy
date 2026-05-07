import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export async function POST() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const uploadUrl = await getConvexServerClient().mutation(
    api.files.generateUploadUrl,
    {},
  );

  return NextResponse.json({ uploadUrl });
}
