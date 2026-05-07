import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

export async function POST() {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const convex = getConvexServerClient();
  const uploadUrl = await convex.mutation(api.files.generateUploadUrl, {});
  return Response.json({ uploadUrl });
}

