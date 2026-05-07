import { currentUser } from "@clerk/nextjs/server";
import { ShieldAlert } from "lucide-react";
import { redirect } from "next/navigation";

import { recordClinicalContact } from "@/app/actions/clinical-alerts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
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

  const openAlerts = await getConvexServerClient().query(
    api.screenings.openClinicalAlerts,
  );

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

        {openAlerts.length > 0 ? (
          <section className="mt-8 space-y-4">
            <Alert variant="destructive">
              <ShieldAlert className="size-4" aria-hidden="true" />
              <AlertTitle>Open clinical safety alerts</AlertTitle>
              <AlertDescription>
                Document first clinical contact as soon as the patient has been
                reached. Response time is calculated from alert creation.
              </AlertDescription>
            </Alert>

            <div className="grid gap-4">
              {openAlerts.map((alert) => (
                <Card key={alert._id} className="border-destructive/30">
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      <span>{alert.alertType.replaceAll("_", " ")}</span>
                      <Badge variant="secondary">{alert.severity}</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 text-sm">
                    <p className="text-muted-foreground">{alert.message}</p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-muted-foreground">Email</p>
                        <p>{alert.emailStatus ?? "pending"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">SMS</p>
                        <p>{alert.smsStatus ?? "pending"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Primary therapist
                        </p>
                        <p>{alert.primaryTherapistStatus ?? "pending"}</p>
                      </div>
                    </div>
                    <form action={recordClinicalContact} className="grid gap-3 sm:grid-cols-[160px_1fr_auto]">
                      <input type="hidden" name="alertId" value={alert._id} />
                      <select
                        name="contactMethod"
                        className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                        defaultValue="phone"
                      >
                        <option value="phone">Phone</option>
                        <option value="sms">SMS</option>
                        <option value="video">Video</option>
                        <option value="in_person">In person</option>
                        <option value="other">Other</option>
                      </select>
                      <input
                        name="notes"
                        placeholder="Brief contact note"
                        className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                      />
                      <Button type="submit">Document contact</Button>
                    </form>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        ) : null}
      </section>
    </main>
  );
}
