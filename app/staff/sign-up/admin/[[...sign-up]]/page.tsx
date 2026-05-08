import { SignUp } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function AdminSignUpPage() {
  return (
    <AuthShell
      eyebrow="Admin enrollment"
      title="Create an admin account."
      description="New admin accounts are routed to billing and platform admin tools after sign-up."
      variant="staff"
    >
      <SignUp
        routing="path"
        path="/staff/sign-up/admin"
        signInUrl="/staff/sign-in/admin"
        forceRedirectUrl="/staff/sign-up/claim/admin"
      />
    </AuthShell>
  );
}
