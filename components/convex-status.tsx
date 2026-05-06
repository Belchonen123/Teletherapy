"use client";

import { useMutation, useQuery } from "convex/react";
import { Activity, Database, Loader2 } from "lucide-react";
import { useState } from "react";

import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function ConvexStatus() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  if (!convexUrl) {
    return (
      <div className="rounded-md border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        Convex is installed. Add `NEXT_PUBLIC_CONVEX_URL` to `.env.local` to
        enable live queries.
      </div>
    );
  }

  return <LiveConvexStatus />;
}

function LiveConvexStatus() {
  const status = useQuery(api.hello.status);
  const recordCheck = useMutation(api.hello.recordCheck);
  const [isSaving, setIsSaving] = useState(false);

  async function handleRecordCheck() {
    setIsSaving(true);

    try {
      await recordCheck({
        message: "Hello-world mutation confirmed from the homepage.",
        source: "homepage",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="rounded-md border border-border bg-muted/35 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-background text-primary">
            <Database className="size-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">Convex connection</h2>
              <Badge variant="secondary">
                <Activity className="size-3" aria-hidden="true" />
                Live
              </Badge>
            </div>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {status ? status.message : "Waiting for the hello-world query..."}
            </p>
            {status?.latest ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Last mutation: {status.latest.message}
              </p>
            ) : null}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRecordCheck}
          disabled={isSaving}
        >
          {isSaving ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Activity className="size-4" aria-hidden="true" />
          )}
          Run mutation
        </Button>
      </div>
    </div>
  );
}
