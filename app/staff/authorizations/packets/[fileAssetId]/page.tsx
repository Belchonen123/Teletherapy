import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function StaffPriorAuthPacketPage({
  params,
}: {
  params: Promise<{ fileAssetId: string }>;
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

  const { fileAssetId } = await params;
  const convex = getConvexServerClient();

  const url = await convex.mutation(
    api.authorizationBot.getPacketPdfDownloadUrlWithAudit,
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
              <FileText className="size-4" aria-hidden="true" />
              Prior auth packet
            </Badge>
            <h1 className="text-2xl font-semibold tracking-tight">
              Packet PDF
            </h1>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/billing/authorizations/bot">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Preview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!url ? (
              <p className="text-sm text-muted-foreground">
                Packet not available.
              </p>
            ) : (
              <>
                <div className="h-[75vh] w-full overflow-hidden rounded-md border bg-white">
                  <iframe
                    src={url}
                    className="h-full w-full"
                    title="Prior auth packet"
                  />
                </div>
                <Button asChild variant="outline">
                  <a href={url} target="_blank" rel="noreferrer">
                    Open in new tab
                  </a>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
