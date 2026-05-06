"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { type AppRole, appRoles } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/server";

export async function updateUserRole(formData: FormData) {
  await requireRole("admin");

  const { userId } = await auth();
  const targetClerkUserId = formData.get("targetClerkUserId");
  const role = formData.get("role");

  if (!userId || typeof targetClerkUserId !== "string") {
    throw new Error("Missing user.");
  }

  if (!appRoles.includes(role as AppRole)) {
    throw new Error("Invalid role.");
  }

  await getConvexServerClient().mutation(api.auth.setUserRole, {
    actorClerkUserId: userId,
    targetClerkUserId,
    role: role as AppRole,
  });

  revalidatePath("/admin/users");
}
