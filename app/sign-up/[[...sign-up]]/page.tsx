import { SignUp } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function PatientSignUpPage() {
  return (
    <AuthShell
      eyebrow="Patient intake"
      title="Create a secure patient account."
      description="Use email, Google, or passkeys if enabled in Clerk to begin your teletherapy intake."
      variant="patient"
    >
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/sign-in"
        forceRedirectUrl="/account"
      />
    </AuthShell>
  );
}
