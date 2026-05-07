import { z } from "zod";

import { buildPriorAuthPacketPdf } from "@/lib/prior-auth-pdf";

export const runtime = "nodejs";

const schema = z.object({
  payerName: z.string().min(1),
  state: z.string().min(1),
  serviceTypes: z.array(z.string()).default([]),
  authorizedUnits: z.number().nullable(),
  startDateIso: z.string().nullable(),
  endDateIso: z.string().nullable(),
  medicalNecessity: z.string().min(1),
  generatedAt: z.number(),
});

export async function POST(req: Request) {
  // Internal-only endpoint called by Convex scheduled jobs.
  const key = req.headers.get("x-internal-job-key") ?? "";
  if (
    !process.env.CONVEX_INTERNAL_JOB_KEY ||
    key !== process.env.CONVEX_INTERNAL_JOB_KEY
  ) {
    return new Response("forbidden", { status: 403 });
  }

  const json = await req.json().catch(() => null);
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return new Response("bad request", { status: 400 });
  }

  const bytes = await buildPriorAuthPacketPdf({
    payerName: parsed.data.payerName,
    state: parsed.data.state,
    serviceTypes: parsed.data.serviceTypes,
    authorizedUnits: parsed.data.authorizedUnits,
    startDateIso: parsed.data.startDateIso,
    endDateIso: parsed.data.endDateIso,
    medicalNecessity: parsed.data.medicalNecessity,
    generatedAtUtcMs: parsed.data.generatedAt,
  });

  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "no-store",
    },
  });
}
