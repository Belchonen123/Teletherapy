import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { AuthStatusPanel } from "@/components/auth/auth-status-panel";

export default async function AdminSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/staff/sign-in/gate/admin");
  }

  return (
    <AuthShell
      eyebrow="Admin access"
      title="Admin sign-in."
      description="For billing, A/R, credentialing, and platform administration."
      variant="staff"
    >
      <ClerkLoading>
        <AuthStatusPanel variant="staff" state="loading" />
      </ClerkLoading>
      <ClerkFailed>
        <AuthStatusPanel variant="staff" state="failed" />
      </ClerkFailed>
      <ClerkLoaded>
        <SignIn
          routing="path"
          path="/staff/sign-in/admin"
          signUpUrl="/staff/sign-up/admin"
          forceRedirectUrl="/staff/sign-in/gate/admin"
        />
      </ClerkLoaded>
    </AuthShell>
  );
}
