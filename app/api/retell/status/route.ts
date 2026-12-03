import { NextResponse } from "next/server";

import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getRetellConnectionStatus } from "@/lib/retell";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) {
    return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  }

  const origin = new URL(request.url).origin;
  const status = await getRetellConnectionStatus(origin);
  return NextResponse.json(status);
}
