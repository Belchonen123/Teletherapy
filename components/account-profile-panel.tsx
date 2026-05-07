"use client";

import { UserProfile, useUser } from "@clerk/nextjs";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export function AccountProfilePanel() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        Loading account security...
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 shadow-sm">
        <h2 className="text-xl font-semibold tracking-normal">
          Sign in to manage account security
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Your profile, MFA, recovery methods, and password settings are
          available after sign-in.
        </p>
        <Button className="mt-5" asChild>
          <Link href="/sign-in">Open App Sign In</Link>
        </Button>
      </div>
    );
  }

  return <UserProfile routing="path" path="/account" />;
}
