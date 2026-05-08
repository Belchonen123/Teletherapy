import Link from "next/link";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { appRoles, type AppRole } from "@/lib/auth/roles";

export default async function PendingRolePage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role } = await searchParams;
  const requested = appRoles.includes(role as AppRole)
    ? (role as AppRole)
    : null;

  return (
    <AuthShell
      eyebrow="Account pending"
      title="Awaiting role assignment."
      description="Staff roles are assigned by an administrator before access is granted."
      variant="staff"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-lg">Pending approval</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Your account was created
            {requested ? (
              <>
                {" "}
                and you requested the <strong>{requested}</strong> role
              </>
            ) : null}
            . An administrator must approve this in Clerk before your portal
            opens.
          </p>
          <Button asChild variant="outline" className="w-full">
            <Link href="/account">Continue to patient view for now</Link>
          </Button>
          <Button asChild variant="ghost" className="w-full">
            <Link href="/sign-out">Sign out</Link>
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
