import { SignIn } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function StaffSignInPage() {
  return (
    <AuthShell
      eyebrow="Staff access"
      title="Staff sign-in for clinical operations."
      description="Therapist, supervisor, and admin accounts require multi-factor authentication before protected staff tools are available."
      variant="staff"
    >
      <SignIn
        routing="path"
        path="/staff/sign-in"
        signUpUrl="/staff/sign-up"
        forceRedirectUrl="/staff"
      />
    </AuthShell>
  );
}
