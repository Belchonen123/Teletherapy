"use client";

import { ClerkProvider, useAuth, useUser } from "@clerk/nextjs";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { type ReactNode, useEffect, useMemo } from "react";
import { useMutation } from "convex/react";

import { api } from "@/convex/_generated/api";
import { PostHogProvider } from "@/components/posthog-provider";

const roleValues = ["patient", "therapist", "supervisor", "admin"] as const;

type AppRole = (typeof roleValues)[number];

function normalizeRole(role: unknown): AppRole {
  return roleValues.includes(role as AppRole) ? (role as AppRole) : "patient";
}

function hasTwoFactorEnabled(user: unknown) {
  return (
    typeof user === "object" &&
    user !== null &&
    "twoFactorEnabled" in user &&
    Boolean((user as { twoFactorEnabled?: unknown }).twoFactorEnabled)
  );
}

function UserSignInSync() {
  const { isLoaded, isSignedIn, user } = useUser();
  const syncSignedInUser = useMutation(api.auth.syncSignedInUser);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user) {
      return;
    }

    void syncSignedInUser({
      clerkUserId: user.id,
      email: user.primaryEmailAddress?.emailAddress,
      firstName: user.firstName ?? undefined,
      lastName: user.lastName ?? undefined,
      imageUrl: user.imageUrl,
      role: normalizeRole(user.publicMetadata.role),
      emailVerified:
        user.primaryEmailAddress?.verification?.status === "verified",
      twoFactorEnabled: hasTwoFactorEnabled(user),
    });
  }, [isLoaded, isSignedIn, syncSignedInUser, user]);

  return null;
}

function ConvexLayer({
  children,
  withClerk,
}: {
  children: ReactNode;
  withClerk: boolean;
}) {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const convex = useMemo(
    () => (convexUrl ? new ConvexReactClient(convexUrl) : null),
    [convexUrl],
  );

  if (!convex) {
    return children;
  }

  if (!withClerk) {
    return <ConvexProvider client={convex}>{children}</ConvexProvider>;
  }

  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <UserSignInSync />
      {children}
    </ConvexProviderWithClerk>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  const clerkPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

  if (!clerkPublishableKey) {
    return (
      <PostHogProvider>
        <ConvexLayer withClerk={false}>{children}</ConvexLayer>
      </PostHogProvider>
    );
  }

  return (
    <PostHogProvider>
      <ClerkProvider
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        afterSignOutUrl="/"
        appearance={{
          variables: {
            colorPrimary: "#2f8bbd",
            colorBackground: "#fbfdfd",
            colorText: "#243f4a",
            colorTextSecondary: "#5f7680",
            borderRadius: "0.625rem",
          },
          elements: {
            cardBox: "shadow-sm border border-border",
            formButtonPrimary:
              "bg-primary text-primary-foreground hover:bg-primary/90",
          },
        }}
      >
        <ConvexLayer withClerk>{children}</ConvexLayer>
      </ClerkProvider>
    </PostHogProvider>
  );
}
