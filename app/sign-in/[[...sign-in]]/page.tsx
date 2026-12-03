import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AuthStatusPanel } from "@/components/auth/auth-status-panel";
import { AuthShell } from "@/components/auth/auth-shell";
import { PatientAuthRecoveryPanel } from "@/components/auth/patient-auth-recovery-panel";

export default async function PatientSignInPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/account");
  }

  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ??
    process.env.SUPPORT_EMAIL ??
    undefined;
  const supportPhone =
    process.env.NEXT_PUBLIC_SUPPORT_PHONE ??
    process.env.RETELL_PHONE_NUMBER ??
    undefined;

  return (
    <AuthShell
      eyebrow="Patient portal"
      title="Welcome back. Your care space is ready."
      description="Sign in to manage appointments, consents, and secure therapy communications."
      variant="patient"
    >
      <div className="grid w-full max-w-md gap-4">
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
        <PatientAuthRecoveryPanel
          supportEmail={supportEmail}
          supportPhone={supportPhone}
        />
      </div>
    </AuthShell>
  );
}
