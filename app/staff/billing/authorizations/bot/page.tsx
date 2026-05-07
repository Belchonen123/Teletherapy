import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { FileText, PlusCircle } from "lucide-react";

import { draftAuthPacket } from "@/app/actions/authorization-bot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";

export default async function AuthorizationBotPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const packets = await convex.query(api.authorizationBot.listPacketsForStaff, {
    actorClerkUserId: user.id,
    limit: 50,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Authorization Bot
            </h1>
            <p className="text-sm text-muted-foreground">
              Draft packets from diagnoses, treatment plan goals, and progress
              snapshots. Clinicians must review and edit before submission.
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/authorizations">Back</Link>
            </Button>
          </div>
        </div>

        <Card className="p-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-1">
              <div className="text-sm font-medium">Create draft packet</div>
              <div className="text-xs text-muted-foreground">
                Paste an authorization id from the patient chart page.
              </div>
            </div>
            <form action={draftAuthPacket} className="flex flex-wrap gap-2">
              <input
                name="authorizationId"
                className="h-9 w-[320px] rounded-md border border-input bg-background px-3 text-sm"
                placeholder="authorizationId"
                required
              />
              <select
                name="submissionChannel"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                defaultValue="manual"
              >
                <option value="manual">manual</option>
                <option value="fax">fax</option>
                <option value="portal">portal</option>
              </select>
              <input
                name="payerPortalUrl"
                className="h-9 w-[280px] rounded-md border border-input bg-background px-3 text-sm"
                placeholder="payer portal URL (optional)"
              />
              <Button type="submit" size="sm">
                <PlusCircle className="mr-2 size-4" aria-hidden="true" />
                Draft
              </Button>
            </form>
          </div>
        </Card>

        <Card className="p-4">
          {packets.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No prior auth packets yet.
            </div>
          ) : (
            <div className="space-y-3">
              {packets.map((p) => (
                <div
                  key={p._id}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{p.payerName}</Badge>
                      <Badge variant="secondary">{p.status}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {p.state} | {p.submissionChannel}
                      </span>
                      {p.aiUsed ? (
                        <Badge variant="secondary">AI draft</Badge>
                      ) : (
                        <Badge variant="outline">Template</Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Created {new Date(p.createdAt).toLocaleString()}
                    </div>
                    {p.pdfError ? (
                      <div className="text-xs text-destructive">
                        PDF error: {p.pdfError}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
                    {p.packetFileAssetId ? (
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href={`/staff/authorizations/packets/${String(p.packetFileAssetId)}`}
                          prefetch={false}
                        >
                          <FileText
                            className="mr-2 size-4"
                            aria-hidden="true"
                          />
                          View PDF
                        </Link>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled>
                        Generating PDF...
                      </Button>
                    )}
                    <Button asChild size="sm">
                      <Link
                        href={`/staff/patients/${p.patientId}/authorizations`}
                      >
                        Open patient auths
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
