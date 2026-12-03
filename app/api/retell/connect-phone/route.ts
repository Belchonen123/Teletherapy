import { NextResponse } from "next/server";

import { getCurrentRole } from "@/lib/auth/server";
import { connectRetellFrontDoorNumber, getRetellConnectionStatus } from "@/lib/retell";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const role = await getCurrentRole();
  if (role !== "admin") {
    return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  }

  const origin = new URL(request.url).origin;
  try {
    await connectRetellFrontDoorNumber(origin);
    const status = await getRetellConnectionStatus(origin);
    return NextResponse.json({ ok: true, status });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to connect Retell phone number.",
      },
      { status: 400 },
    );
  }
}
