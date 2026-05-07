"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function runReengagementNow() {
  await requireRole(["supervisor", "admin"], "/account");

  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  await getConvexServerClient().mutation(
    api.reengagement.runDailyReengagementNow,
    {
      actorClerkUserId: userId,
    },
  );

  revalidatePath("/staff/reengagement");
}
