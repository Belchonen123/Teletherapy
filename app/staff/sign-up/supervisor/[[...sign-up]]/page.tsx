import { SignUp } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function SupervisorSignUpPage() {
  return (
    <AuthShell
      eyebrow="Supervisor enrollment"
      title="Create a supervisor account."
      description="New supervisor accounts are routed to supervision tooling after sign-up."
      variant="staff"
    >
      <SignUp
        routing="path"
        path="/staff/sign-up/supervisor"
        signInUrl="/staff/sign-in/supervisor"
        forceRedirectUrl="/staff/sign-up/claim/supervisor"
      />
    </AuthShell>
  );
}
