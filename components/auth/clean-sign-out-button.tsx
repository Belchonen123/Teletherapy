"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export function CleanSignOutButton() {
  const { signOut } = useClerk();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    setIsSigningOut(true);
    sessionStorage.clear();

    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("teletherapy:") || key.startsWith("convex")) {
        localStorage.removeItem(key);
      }
    }

    await signOut({ redirectUrl: "/" });
  }

  return (
    <Button type="button" variant="outline" onClick={handleSignOut}>
      <LogOut className="size-4" aria-hidden="true" />
      {isSigningOut ? "Signing out..." : "Sign out"}
    </Button>
  );
}
