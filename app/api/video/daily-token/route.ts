import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getDevRoleOverride } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  sessionId: z.string().min(1),
});

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  const devRole = await getDevRoleOverride();
  try {
    const result = await getConvexServerClient().action(
      api.videoRooms.issueMeetingToken,
      {
        actorClerkUserId: userId,
        sessionId: parsed.data.sessionId as Id<"sessions">,
        devRole,
      },
    );

    return Response.json({ ok: true, mode: "daily", ...result });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create video token.";
    const isLocal =
      request.url.includes("127.0.0.1") || request.url.includes("localhost");
    const missingDailyKey = message.includes("DAILY_CO_API_KEY");

    if (isLocal && missingDailyKey) {
      return Response.json({
        ok: true,
        mode: "demo",
        reason: "Daily.co is not configured in this local environment.",
      });
    }

    return Response.json(
      { ok: false, error: message },
      { status: missingDailyKey ? 503 : 400 },
    );
  }
}
