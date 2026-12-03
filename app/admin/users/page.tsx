import { ShieldCheck } from "lucide-react";

import { updateUserRole } from "@/app/actions/admin-users";
import { DevRoleSwitcher } from "@/components/dev-role-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { appRoles } from "@/lib/auth/roles";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";

type AppUserRow = Doc<"appUsers">;

export default async function AdminUsersPage() {
  const { role } = await requireRole("admin");
  const devRole = await getDevRoleOverride();
  const users = await getConvexServerClient().query(api.auth.listUsers);

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Admin only
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Users and roles
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Role changes are written to Convex and recorded in the audit log.
              Route access is enforced server-side.
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Effective role:{" "}
            <span className="font-medium capitalize">{role}</span>
          </div>
        </div>

        <div className="mb-6">
          <DevRoleSwitcher currentRole={devRole} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>App users</CardTitle>
            <CardDescription>
              Synced from Clerk sign-ins and Clerk user webhooks.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Clerk ID</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">MFA</th>
                    <th className="py-3 pl-4 font-medium">Change role</th>
                  </tr>
                </thead>
                <tbody>
                  {(users as AppUserRow[]).map((user) => (
                    <tr key={user._id} className="border-b border-border/70">
                      <td className="py-4 pr-4">
                        <div className="font-medium">
                          {[user.firstName, user.lastName]
                            .filter(Boolean)
                            .join(" ") || "Unnamed user"}
                        </div>
                        <div className="text-muted-foreground">
                          {user.email ?? "No email"}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-muted-foreground">
                        {user.clerkUserId}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant="secondary" className="capitalize">
                          {user.role}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 text-muted-foreground">
                        {user.twoFactorEnabled ? "Enabled" : "Not enabled"}
                      </td>
                      <td className="py-4 pl-4">
                        <form action={updateUserRole} className="flex gap-2">
                          <input
                            type="hidden"
                            name="targetClerkUserId"
                            value={user.clerkUserId}
                          />
                          <select
                            name="role"
                            defaultValue={user.role}
                            className="h-9 rounded-md border border-input bg-background px-3 text-sm capitalize"
                          >
                            {appRoles.map((roleOption) => (
                              <option key={roleOption} value={roleOption}>
                                {roleOption}
                              </option>
                            ))}
                          </select>
                          <Button type="submit" size="sm" variant="outline">
                            Save
                          </Button>
                        </form>
                      </td>
                    </tr>
                  ))}
                  {(users as AppUserRow[]).length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 text-center text-muted-foreground"
                      >
                        No users have synced from Clerk yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
