import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthStatusPanel } from "@/components/auth/auth-status-panel";
import { AuthShell } from "@/components/auth/auth-shell";

export default async function StaffSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/staff");
  }

  return (
    <AuthShell
      eyebrow="Staff access"
      title="Staff sign-in for clinical operations."
      description="Therapist, supervisor, and admin accounts require multi-factor authentication before protected staff tools are available."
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
          path="/staff/sign-in"
          signUpUrl="/staff/sign-up"
          forceRedirectUrl="/staff"
        />
      </ClerkLoaded>
    </AuthShell>
  );
}
