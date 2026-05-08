import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentRole } from "@/lib/auth/server";
import { appRoles, type AppRole } from "@/lib/auth/roles";

function destinationFor(role: AppRole) {
  if (role === "admin") return "/staff/billing/ar";
  if (role === "patient") return "/account";
  return "/staff";
}

function labelFor(role: AppRole) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export default async function StaffSignInGatePage({
  params,
}: {
  params: Promise<{ role: string }>;
}) {
  const { userId } = await auth();

  if (!userId) {
    redirect("/staff/sign-in");
  }

  const { role: roleParam } = await params;
  const expected = appRoles.includes(roleParam as AppRole)
    ? (roleParam as AppRole)
    : null;

  if (!expected || expected === "patient") {
    redirect("/staff/sign-in");
  }

  const actual = await getCurrentRole();

  if (actual && actual === expected) {
    redirect(destinationFor(actual));
  }

  const actualLabel = actual ? labelFor(actual) : "your";
  const expectedLabel = labelFor(expected);

  return (
    <AuthShell
      eyebrow="Wrong portal"
      title={`This is the ${expectedLabel.toLowerCase()} portal.`}
      description={`You're signed in as ${actualLabel.toLowerCase()}, not ${expectedLabel.toLowerCase()}. Continue to your own portal, or sign out and try again.`}
      variant="staff"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-lg">Role mismatch</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Each staff portal only accepts the matching role. To use the{" "}
            {expectedLabel} portal, sign in with a {expectedLabel.toLowerCase()}{" "}
            account.
          </p>
          {actual ? (
            <Button asChild className="w-full">
              <Link href={destinationFor(actual)}>
                Go to my {actualLabel.toLowerCase()} workspace
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline" className="w-full">
            <Link href="/sign-out">Sign out</Link>
          </Button>
          <Button asChild variant="ghost" className="w-full">
            <Link href="/staff/sign-in">Back to staff portal chooser</Link>
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
