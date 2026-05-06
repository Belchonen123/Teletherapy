import { UserProfile } from "@clerk/nextjs";
import { ShieldCheck } from "lucide-react";

export default function MfaRequiredPage() {
  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-5xl">
        <div className="mb-8 max-w-2xl">
          <div className="mb-4 flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-semibold tracking-normal">
            Multi-factor authentication is required for staff.
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Add a second factor before opening therapist, supervisor, or admin
            workflows. Patients may opt into MFA from account security.
          </p>
        </div>
        <UserProfile routing="path" path="/mfa-required" />
      </section>
    </main>
  );
}
