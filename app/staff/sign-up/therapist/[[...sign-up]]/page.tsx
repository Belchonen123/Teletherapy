import { SignUp } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function TherapistSignUpPage() {
  return (
    <AuthShell
      eyebrow="Therapist enrollment"
      title="Create a therapist account."
      description="New therapist accounts are routed to clinical onboarding after sign-up."
      variant="staff"
    >
      <SignUp
        routing="path"
        path="/staff/sign-up/therapist"
        signInUrl="/staff/sign-in/therapist"
        forceRedirectUrl="/staff/sign-up/claim/therapist"
      />
    </AuthShell>
  );
}
