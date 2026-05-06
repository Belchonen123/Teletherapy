import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  hasTwoFactorEnabled,
  isStaffRole,
  normalizeRole,
} from "@/lib/auth/roles";

export default async function StaffPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/staff/sign-in");
  }

  const role = normalizeRole(user.publicMetadata.role);

  if (!isStaffRole(role)) {
    redirect("/account");
  }

  if (!hasTwoFactorEnabled(user)) {
    redirect("/mfa-required");
  }

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-5xl">
        <Badge variant="secondary" className="mb-4 capitalize">
          {role}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-normal">
          Staff workspace
        </h1>
        <Card className="mt-8">
          <CardHeader>
            <CardTitle>Authentication checks passed</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-muted-foreground">
            This placeholder staff area only opens for therapist, supervisor,
            and admin roles with MFA enabled.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
