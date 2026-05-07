import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z.object({
  expiresInSeconds: z.number().int().min(1).max(600).optional(),
  maxSessionDurationSeconds: z.number().int().min(60).max(10800).optional(),
});

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.ASSEMBLYAI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { ok: false, error: "missing_assemblyai_key" },
      { status: 500 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  const expires = parsed.data.expiresInSeconds ?? 60;
  const maxDur = parsed.data.maxSessionDurationSeconds ?? 3600;
  const url = new URL("https://streaming.assemblyai.com/v3/token");
  url.searchParams.set("expires_in_seconds", String(expires));
  url.searchParams.set("max_session_duration_seconds", String(maxDur));

  const resp = await fetch(url.toString(), {
    method: "GET",
    headers: { Authorization: apiKey },
  });
  const json = (await resp.json().catch(() => null)) as {
    token?: unknown;
    expires_in_seconds?: unknown;
  } | null;
  if (!resp.ok || !json || typeof json.token !== "string") {
    return Response.json({ ok: false, error: "token_failed" }, { status: 500 });
  }

  return Response.json({
    ok: true,
    token: json.token,
    expiresInSeconds: json.expires_in_seconds ?? expires,
  });
}
