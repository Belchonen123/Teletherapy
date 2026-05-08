"use client";

import { ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return "We could not claim this account.";
}

export function ClaimMinorFlow() {
  const searchParams = useSearchParams();
  const token = searchParams?.get("token") ?? "";
  const [claimToken, setClaimToken] = useState(token);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{
    error?: string;
    success?: boolean;
  } | null>(null);

  async function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setStatus(null);

    try {
      const response = await fetch("/api/patient-dependents/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: claimToken }),
      });

      const body = (await response.json()) as
        | { error?: string; patientId?: string }
        | undefined;

      if (!response.ok || !body?.patientId) {
        throw new Error(body?.error ?? "Unable to claim this account.");
      }

      setStatus({ success: true });
    } catch (error) {
      setStatus({ error: getErrorMessage(error) });
    } finally {
      setLoading(false);
    }
  }

  if (status?.success) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-6 py-10 text-foreground">
        <section className="w-full max-w-2xl rounded-lg border border-border bg-card p-6">
          <h1 className="text-2xl font-semibold tracking-normal">
            Account claim complete
          </h1>
          <Alert className="mt-4">
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>You now own this patient chart</AlertTitle>
            <AlertDescription>
              Your profile has moved from dependent mode to your own account.
              You can continue intake as an adult patient.
            </AlertDescription>
          </Alert>
          <Button asChild className="mt-5">
            <Link href="/patient/register">
              Continue your intake
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </section>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-10 text-foreground">
      <form
        onSubmit={claim}
        className="w-full max-w-2xl space-y-4 rounded-lg border border-border bg-card p-6"
      >
        <h1 className="text-2xl font-semibold tracking-normal">
          Claim a dependent patient record
        </h1>
        <p className="text-sm leading-6 text-muted-foreground">
          If your parent or guardian gave you a secure link, paste the token and
          finalize account transition.
        </p>

        <div className="grid gap-2">
          <Label htmlFor="minor-token">Claim token</Label>
          <Input
            id="minor-token"
            required
            value={claimToken}
            onChange={(event) => setClaimToken(event.target.value)}
          />
        </div>

        {status?.error ? (
          <Alert variant="destructive">
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>Claim not completed</AlertTitle>
            <AlertDescription>{status.error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex gap-3">
          <Button type="submit" disabled={loading}>
            {loading ? "Claiming..." : "Claim and continue"}
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href="/sign-in">Back to sign in</Link>
          </Button>
        </div>
      </form>
    </main>
  );
}
