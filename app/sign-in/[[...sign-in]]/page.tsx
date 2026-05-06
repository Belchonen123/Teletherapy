import { SignIn } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function PatientSignInPage() {
  return (
    <AuthShell
      eyebrow="Patient portal"
      title="Welcome back. Your care space is ready."
      description="Sign in to manage appointments, consents, and secure therapy communications."
      variant="patient"
    >
      <SignIn
        routing="path"
        path="/sign-in"
        signUpUrl="/sign-up"
        forceRedirectUrl="/account"
      />
    </AuthShell>
  );
}
