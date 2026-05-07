import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  reviewId: z.string().min(1),
  comments: z.string().trim().min(2).max(3000),
});

function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local"
  );
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 },
    );
  }

  const convex = getConvexServerClient();
  await convex.mutation(api.supervision.supervisorReject, {
    actorClerkUserId: userId,
    reviewId: parsed.data.reviewId as Id<"supervisionNoteReviews">,
    comments: parsed.data.comments,
    ipAddress: clientIp(request),
  });

  return Response.json({ ok: true });
}

