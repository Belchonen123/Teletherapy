import { UserButton, UserProfile } from "@clerk/nextjs";
import { currentUser } from "@clerk/nextjs/server";
import { Settings } from "lucide-react";
import { redirect } from "next/navigation";

import { DevRoleSwitcher } from "@/components/dev-role-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getDevRoleOverride } from "@/lib/auth/server";
import { normalizeRole } from "@/lib/auth/roles";

export default async function AccountPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in/patient");
  }

  const role = normalizeRole(user.publicMetadata.role);
  const devRole = await getDevRoleOverride();

  return (
    <main className="min-h-screen bg-background px-6 py-8 text-foreground">
      <section className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3 capitalize">
              {role}
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Account security
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Manage verification, password reset options, recovery methods,
              passkeys, MFA, and sign-out.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button asChild variant="outline">
              <a href="/settings">
                <Settings className="h-4 w-4" />
                Settings
              </a>
            </Button>
            <UserButton />
          </div>
        </header>
        <div className="mb-6">
          <DevRoleSwitcher currentRole={devRole} />
        </div>
        <UserProfile routing="path" path="/account" />
      </section>
    </main>
  );
}
