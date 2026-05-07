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

export default async function PatientRecordingPlayerPage({
  params,
}: {
  params: Promise<{ fileAssetId: string }>;
}) {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const { fileAssetId } = await params;
  const convex = getConvexServerClient();

  const url = await convex.mutation(
    api.recordings.getRecordingDownloadUrlWithAudit,
    {
      actorClerkUserId: userId,
      fileAssetId: fileAssetId as Id<"fileAssets">,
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
              Session recording
            </Badge>
            <h1 className="text-2xl font-semibold tracking-tight">Playback</h1>
          </div>
          <Button asChild variant="outline">
            <Link href="/patient/recordings">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Video</CardTitle>
          </CardHeader>
          <CardContent>
            {!url ? (
              <p className="text-sm text-muted-foreground">
                Recording not available.
              </p>
            ) : (
              <video
                controls
                preload="metadata"
                className="w-full rounded-md border bg-black"
              >
                <source src={url} type="video/mp4" />
              </video>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
