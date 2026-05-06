import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { type AppRole, appRoles } from "@/lib/auth/roles";

const devRoleCookieName = "teletherapy_dev_role";

export function normalizeAllowedRoles(roles: AppRole | AppRole[]) {
  return Array.isArray(roles) ? roles : [roles];
}

export async function getDevRoleOverride() {
  if (process.env.NODE_ENV === "production") {
    return undefined;
  }

  const role = (await cookies()).get(devRoleCookieName)?.value;

  return appRoles.includes(role as AppRole) ? (role as AppRole) : undefined;
}

export async function getCurrentRole() {
  const { userId } = await auth();

  if (!userId) {
    return null;
  }

  const devRole = await getDevRoleOverride();

  return await getConvexServerClient().query(api.auth.currentRole, {
    clerkUserId: userId,
    devRole,
  });
}

export async function requireRole(
  roles: AppRole | AppRole[],
  redirectTo = "/account",
) {
  const { userId } = await auth();

  if (!userId) {
    redirect("/sign-in");
  }

  const currentRole = await getCurrentRole();
  const allowedRoles = normalizeAllowedRoles(roles);

  if (!currentRole || !allowedRoles.includes(currentRole)) {
    redirect(redirectTo);
  }

  return {
    role: currentRole,
    clerkUserId: userId,
  };
}
