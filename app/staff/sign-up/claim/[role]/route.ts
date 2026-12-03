import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { appRoles, type AppRole } from "@/lib/auth/roles";

const devRoleCookieName = "teletherapy_dev_role";
const devRoleOwnerCookieName = "teletherapy_dev_role_owner";

function destinationFor(role: AppRole) {
  if (role === "admin") return "/staff/billing/ar";
  if (role === "patient") return "/account";
  return "/staff";
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ role: string }> },
) {
  const origin = new URL(request.url).origin;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(new URL("/staff/sign-in", origin));
  }

  const { role: roleParam } = await params;
  const requested = appRoles.includes(roleParam as AppRole)
    ? (roleParam as AppRole)
    : null;

  if (!requested || requested === "patient") {
    return NextResponse.redirect(new URL("/staff/sign-in", origin));
  }

  if (process.env.NODE_ENV !== "production") {
    const cookieStore = await cookies();
    cookieStore.set(devRoleCookieName, requested, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    cookieStore.set(devRoleOwnerCookieName, userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    return NextResponse.redirect(new URL(destinationFor(requested), origin));
  }

  return NextResponse.redirect(
    new URL(`/staff/sign-up/pending?role=${requested}`, origin),
  );
}
