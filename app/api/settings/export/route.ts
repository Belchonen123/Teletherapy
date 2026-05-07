import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = await getConvexServerClient().mutation(
    api.settings.exportMine,
    {
      clerkUserId: userId,
    },
  );
  const body = JSON.stringify(payload, null, 2);

  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="teletherapy-data-${userId}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
