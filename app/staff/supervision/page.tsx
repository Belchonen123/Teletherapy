import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/server";
import { SupervisionQueue } from "@/components/supervision/supervision-queue";

export default async function SupervisionPage() {
  const { clerkUserId } = await requireRole(["supervisor", "admin"]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Supervision
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Review associate notes, leave comments for revisions, and co-sign
              for finalization.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <SupervisionQueue clerkUserId={clerkUserId} />
      </section>
    </main>
  );
}
