import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const convex = getConvexServerClient();
  const items = await convex.query(api.homework.listMineForPatient, {
    actorClerkUserId: userId,
  });

  return Response.json({ ok: true, items });
}
