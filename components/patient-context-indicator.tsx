"use client";

import { LogOut, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type ContextResponse = {
  mode?: "self" | "dependent";
  activePatientId?: string;
  patient?: {
    displayName?: string;
  };
};

export function PatientContextIndicator() {
  const [context, setContext] = useState<ContextResponse | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/patient-context");

        if (!response.ok) {
          return;
        }

        const body = (await response.json()) as ContextResponse;

        if (!cancelled) {
          setContext(body);
        }
      } catch {
        if (!cancelled) {
          setContext(null);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  if (context?.mode !== "dependent" || !context.patient?.displayName) {
    return null;
  }

  async function returnToOwnAccount() {
    await fetch("/api/patient-context", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "clear" }),
    });

    window.location.href = "/account";
  }

  return (
    <Alert
      role="status"
      className="border-blue-300 bg-blue-50/80 text-blue-950 dark:bg-blue-950/20 dark:text-blue-50 dark:border-blue-900/70"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <AlertTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            You are managing patient
          </AlertTitle>
          <AlertDescription className="mt-1 text-sm">
            <span className="font-medium">{context.patient.displayName}</span>{" "}
            (minor flow mode). Your actions are scoped to this dependent&apos;s
            clinical chart and insurance, consents, and screenings.
            <Badge className="ml-2" variant="secondary">
              dependent
            </Badge>
          </AlertDescription>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={returnToOwnAccount}>
            <LogOut className="h-4 w-4" />
            Return to my account
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/patient/dependents">Manage dependents</Link>
          </Button>
        </div>
      </div>
    </Alert>
  );
}
