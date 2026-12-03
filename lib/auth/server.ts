import { auth, currentUser } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { type AppRole, appRoles } from "@/lib/auth/roles";

const devRoleCookieName = "teletherapy_dev_role";
const devRoleOwnerCookieName = "teletherapy_dev_role_owner";

export function normalizeAllowedRoles(roles: AppRole | AppRole[]) {
  return Array.isArray(roles) ? roles : [roles];
}

export async function getDevRoleOverride(userId?: string | null) {
  if (process.env.NODE_ENV === "production") {
    return undefined;
  }

  const resolvedUserId = userId === undefined ? (await auth()).userId : userId;
  const cookieStore = await cookies();
  const role = cookieStore.get(devRoleCookieName)?.value;
  const owner = cookieStore.get(devRoleOwnerCookieName)?.value;

  if (resolvedUserId && owner !== resolvedUserId) {
    return undefined;
  }

  return appRoles.includes(role as AppRole) ? (role as AppRole) : undefined;
}

export async function ensureAppUserSynced() {
  const user = await currentUser();

  if (!user) {
    return null;
  }

  const convex = getConvexServerClient();
  const existing = await convex.query(api.auth.currentByClerkId, {
    clerkUserId: user.id,
  });

  if (existing && !existing.deletedAt) {
    return existing;
  }

  const devRole = await getDevRoleOverride(user.id);
  const metadataRole = user.publicMetadata.role;
  const role =
    devRole ??
    (appRoles.includes(metadataRole as AppRole)
      ? (metadataRole as AppRole)
      : "patient");
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );

  await convex.mutation(api.auth.syncSignedInUser, {
    clerkUserId: user.id,
    email: primaryEmail?.emailAddress,
    firstName: user.firstName ?? undefined,
    lastName: user.lastName ?? undefined,
    imageUrl: user.imageUrl ?? undefined,
    role,
    emailVerified: primaryEmail?.verification?.status === "verified",
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  });

  return await convex.query(api.auth.currentByClerkId, {
    clerkUserId: user.id,
  });
}

export async function getCurrentRole() {
  const { userId } = await auth();

  if (!userId) {
    return null;
  }

  await ensureAppUserSynced();
  const devRole = await getDevRoleOverride(userId);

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
