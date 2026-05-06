import { CleanSignOutButton } from "@/components/auth/clean-sign-out-button";

export default function SignOutPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="max-w-md text-center">
        <h1 className="text-3xl font-semibold tracking-normal">
          Sign out securely
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          This clears local Teletherapy session state before ending your Clerk
          session.
        </p>
        <div className="mt-6 flex justify-center">
          <CleanSignOutButton />
        </div>
      </section>
    </main>
  );
}
