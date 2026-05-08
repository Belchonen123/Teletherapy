import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { AuthStatusPanel } from "@/components/auth/auth-status-panel";

export default async function TherapistSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/staff/sign-in/gate/therapist");
  }

  return (
    <AuthShell
      eyebrow="Therapist access"
      title="Therapist sign-in."
      description="For licensed clinicians delivering sessions, signing notes, and managing their panel."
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
          path="/staff/sign-in/therapist"
          signUpUrl="/staff/sign-up/therapist"
          forceRedirectUrl="/staff/sign-in/gate/therapist"
        />
      </ClerkLoaded>
    </AuthShell>
  );
}
