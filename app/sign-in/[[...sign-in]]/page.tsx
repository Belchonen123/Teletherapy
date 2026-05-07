import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthStatusPanel } from "@/components/auth/auth-status-panel";
import { AuthShell } from "@/components/auth/auth-shell";

export default async function PatientSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/account");
  }

  return (
    <AuthShell
      eyebrow="Patient portal"
      title="Welcome back. Your care space is ready."
      description="Sign in to manage appointments, consents, and secure therapy communications."
      variant="patient"
    >
      <ClerkLoading>
        <AuthStatusPanel variant="patient" state="loading" />
      </ClerkLoading>
      <ClerkFailed>
        <AuthStatusPanel variant="patient" state="failed" />
      </ClerkFailed>
      <ClerkLoaded>
        <SignIn
          routing="path"
          path="/sign-in"
          signUpUrl="/sign-up"
          forceRedirectUrl="/account"
        />
      </ClerkLoaded>
    </AuthShell>
  );
}
