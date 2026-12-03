"use client";

import { useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

export function StatementPayButton({
  statementId,
  disabled,
}: {
  statementId: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  async function pay() {
    setBusy(true);
    try {
      const response = await fetch("/api/payments/statement/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ statementId }),
      });
      const payload = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !payload.url) {
        throw new Error(payload.error ?? "Could not start checkout.");
      }
      window.location.href = payload.url;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button onClick={pay} disabled={disabled || busy}>
      {busy ? (
        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
      ) : (
        <CreditCard className="mr-2 size-4" aria-hidden="true" />
      )}
      Pay now
    </Button>
  );
}
