"use client";

import { useUser } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { type ReactNode } from "react";

import { api } from "@/convex/_generated/api";
import { type AppRole, normalizeAllowedRoles } from "@/lib/auth/roles";

export function RoleGate({
  allow,
  children,
  fallback = null,
}: {
  allow: AppRole | AppRole[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isLoaded, isSignedIn, user } = useUser();
  const currentUser = useQuery(
    api.auth.currentByClerkId,
    isLoaded && isSignedIn && user ? { clerkUserId: user.id } : "skip",
  );

  if (!isLoaded || currentUser === undefined) {
    return fallback;
  }

  const role = currentUser?.role ?? "patient";

  return normalizeAllowedRoles(allow).includes(role) ? children : fallback;
}
