import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { Film } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function PatientRecordingsPage() {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const convex = getConvexServerClient();
  const ctx = await convex.query(api.patients.getPatientByContext, {
    actorClerkUserId: userId,
    activePatientId: undefined,
  });
  const patientId = ctx?.patientId as Id<"patients"> | null;

  if (!patientId) {
    return (
      <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
        <section className="mx-auto max-w-3xl space-y-4">
          <Badge variant="secondary" className="inline-flex items-center gap-2">
            <Film className="size-4" aria-hidden="true" />
            Session recordings
          </Badge>
          <p className="text-sm text-muted-foreground">
            No patient profile found.
          </p>
          <Button asChild variant="outline">
            <Link href="/account">Back</Link>
          </Button>
        </section>
      </main>
    );
  }

  const recordings = await convex.query(
    api.recordings.listRecordingsForPatient,
    { actorClerkUserId: userId, patientId },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <Film className="size-4" aria-hidden="true" />
              Session recordings
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Your recordings
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Recordings are available only when both you and your clinician
              consented, and may be deleted after the retention window.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/account">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Library</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {recordings.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No recordings yet.
              </p>
            ) : (
              recordings.map((r) => (
                <div
                  key={String(r.fileAssetId)}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      Session recording
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {new Date(r.createdAt).toLocaleString()}{" "}
                      {r.expiresAt
                        ? `· Deletes ${new Date(r.expiresAt).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link href={`/patient/recordings/${String(r.fileAssetId)}`}>
                      Open
                    </Link>
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
