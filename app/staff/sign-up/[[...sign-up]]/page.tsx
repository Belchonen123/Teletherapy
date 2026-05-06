import { SignUp } from "@clerk/nextjs";

import { AuthShell } from "@/components/auth/auth-shell";

export default function StaffSignUpPage() {
  return (
    <AuthShell
      eyebrow="Staff enrollment"
      title="Create a staff account for review."
      description="Staff accounts should be assigned therapist, supervisor, or admin roles in Clerk metadata before production access."
      variant="staff"
    >
      <SignUp
        routing="path"
        path="/staff/sign-up"
        signInUrl="/staff/sign-in"
        forceRedirectUrl="/staff"
      />
    </AuthShell>
  );
}
