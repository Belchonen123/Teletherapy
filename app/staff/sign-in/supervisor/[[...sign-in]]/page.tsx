import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { AuthStatusPanel } from "@/components/auth/auth-status-panel";

export default async function SupervisorSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/staff/sign-in/gate/supervisor");
  }

  return (
    <AuthShell
      eyebrow="Supervisor access"
      title="Supervisor sign-in."
      description="For clinical supervisors handling co-signs, the supervision queue, and crisis oversight."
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
          path="/staff/sign-in/supervisor"
          signUpUrl="/staff/sign-up/supervisor"
          forceRedirectUrl="/staff/sign-in/gate/supervisor"
        />
      </ClerkLoaded>
    </AuthShell>
  );
}
