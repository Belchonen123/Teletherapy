import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  token: z.string().min(10),
  rating: z.number().int().min(1).max(5),
  feltHeard: z.boolean(),
  freeText: z.string().max(2000).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  try {
    await getConvexServerClient().mutation(
      api.feedback.submitByToken,
      parsed.data,
    );
    return Response.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "submit_failed";
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }
}
