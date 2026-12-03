import { NextResponse } from "next/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { parseInboundWebhook, verifySignature } from "@/lib/retell";

export const runtime = "nodejs";

const sandboxPayload = z.object({}).passthrough();

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifySignature(request.headers, rawBody)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let json: unknown;
  try {
    json = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = sandboxPayload.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  try {
    const call = parseInboundWebhook(parsed.data);
    const result = await getConvexServerClient().action(
      api.maya.handleInboundCall,
      { call },
    );
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Unable to process inbound call.",
      },
      { status: 400 },
    );
  }
}
