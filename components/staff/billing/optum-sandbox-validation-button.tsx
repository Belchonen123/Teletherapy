"use client";

import { useState, useTransition } from "react";
import { Stethoscope } from "lucide-react";

import { validateClaimWithOptumSandbox } from "@/app/actions/clearinghouse";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type ValidationState =
  | "not_configured"
  | "sandbox_ready"
  | "validation_running"
  | "validation_passed"
  | "validation_failed"
  | "http_network_failure"
  | "unexpected_response";

function stateLabel(state: ValidationState) {
  if (state === "not_configured") return "not configured";
  if (state === "sandbox_ready") return "sandbox ready";
  if (state === "validation_running") return "validation running";
  if (state === "validation_passed") return "validation passed";
  if (state === "validation_failed") return "validation failed";
  if (state === "http_network_failure") return "HTTP/network failure";
  return "unexpected response";
}

export function OptumSandboxValidationButton({
  claimId,
  configured,
  disabled,
  compact = false,
  onResult,
}: {
  claimId?: Id<"claims"> | null;
  configured: boolean;
  disabled?: boolean;
  compact?: boolean;
  onResult?: (result: {
    state: ValidationState;
    ok: boolean;
    status: string;
    summary: string;
    transactionId?: string;
    traceId?: string;
    externalTransactionId?: string;
  }) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [state, setState] = useState<ValidationState>(
    configured ? "sandbox_ready" : "not_configured",
  );
  const [summary, setSummary] = useState("");
  const blocked = disabled || !configured || !claimId || isPending;

  function validate() {
    if (!claimId || blocked) return;
    setState("validation_running");
    setSummary("");
    const formData = new FormData();
    formData.set("claimId", String(claimId));
    startTransition(async () => {
      try {
        const result = await validateClaimWithOptumSandbox(formData);
        const nextState = result.state as ValidationState;
        setState(nextState);
        setSummary(result.summary);
        onResult?.({
          state: nextState,
          ok: result.ok,
          status: result.status,
          summary: result.summary,
          transactionId: result.transactionId,
          traceId: result.traceId,
          externalTransactionId: result.externalTransactionId,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Optum validation failed.";
        setState("unexpected_response");
        setSummary(message);
        onResult?.({
          state: "unexpected_response",
          ok: false,
          status: "unexpected_response",
          summary: message,
        });
      }
    });
  }

  return (
    <div className={compact ? "space-y-2" : "flex flex-wrap items-center gap-2"}>
      <Button
        type="button"
        variant="outline"
        disabled={blocked}
        onClick={validate}
        title={
          configured
            ? "Validate a synthetic sandbox payload with Optum. This does not submit to payer."
            : "Set CLEARINGHOUSE_MODE=optum_sandbox, OPTUM_ENV=sandbox, credentials, and CLAIMS_TEST_ONLY=true."
        }
      >
        <Stethoscope className="mr-2 size-4" aria-hidden="true" />
        {isPending || state === "validation_running"
          ? "Validating..."
          : "Validate with Optum Sandbox"}
      </Button>
      <Badge
        variant={
          state === "validation_passed"
            ? "default"
            : state === "validation_failed" ||
                state === "unexpected_response" ||
                state === "http_network_failure"
              ? "destructive"
              : "secondary"
        }
      >
        {stateLabel(state)}
      </Badge>
      {summary ? (
        <p className="text-xs text-muted-foreground">{summary}</p>
      ) : null}
    </div>
  );
}
