"use client";

import { useTransition } from "react";

import { switchDevRole } from "@/app/actions/dev-role";
import { Button } from "@/components/ui/button";
import { type AppRole, appRoles } from "@/lib/auth/roles";

export function DevRoleSwitcher({ currentRole }: { currentRole?: AppRole }) {
  const [isPending, startTransition] = useTransition();

  if (process.env.NODE_ENV === "production") {
    return null;
  }

  return (
    <div className="rounded-md border border-border bg-muted/35 p-4">
      <div className="mb-3">
        <h2 className="text-sm font-semibold">Development role switcher</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Overrides route checks locally without changing Clerk or Convex roles.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {appRoles.map((role) => (
          <Button
            key={role}
            type="button"
            size="sm"
            variant={currentRole === role ? "default" : "outline"}
            disabled={isPending}
            className="capitalize"
            onClick={() =>
              startTransition(async () => {
                await switchDevRole(role);
                window.location.reload();
              })
            }
          >
            {role}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              await switchDevRole("off");
              window.location.reload();
            })
          }
        >
          Clear override
        </Button>
      </div>
    </div>
  );
}
