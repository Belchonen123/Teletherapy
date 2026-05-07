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

export default async function StaffPatientRecordingsPage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { patientId } = await params;
  const convex = getConvexServerClient();
  const recordings = await convex.query(
    api.recordings.listRecordingsForPatient,
    {
      actorClerkUserId: userId,
      patientId: patientId as Id<"patients">,
    },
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
            <h1 className="text-2xl font-semibold tracking-tight">
              Patient recording library
            </h1>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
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
                    <Link href={`/staff/recordings/${String(r.fileAssetId)}`}>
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
