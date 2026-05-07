import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { cleanSettingsPatch, settingsPatchSchema } from "@/lib/settings";

const staffFields = new Set([
  "licenseType",
  "licenseNumber",
  "licenseState",
  "licenseExpiresAt",
  "npiNumber",
]);

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = await getCurrentRole();
  const data = await getConvexServerClient().query(api.settings.getMine, {
    clerkUserId: userId,
  });

  return NextResponse.json({
    ...data,
    role,
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = await getCurrentRole();
  const parsed = settingsPatchSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the highlighted settings and try again." },
      { status: 400 },
    );
  }

  const patch = cleanSettingsPatch(parsed.data);

  if (
    (!role || !isStaffRole(role)) &&
    Object.keys(patch).some((key) => staffFields.has(key))
  ) {
    return NextResponse.json(
      { error: "Staff license settings are not available for this account." },
      { status: 403 },
    );
  }

  const settings = await getConvexServerClient().mutation(
    api.settings.updateMine,
    {
      clerkUserId: userId,
      patch,
    },
  );

  return NextResponse.json({ settings });
}
