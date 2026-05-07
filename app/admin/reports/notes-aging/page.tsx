import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { Timer } from "lucide-react";

import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default async function NotesAgingReportPage() {
  await requireRole(["supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const convex = getConvexServerClient();
  const report = await convex.query(api.structuredNotes.agingReport, {
    actorClerkUserId: userId,
    lookbackDays: 14,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Timer className="size-5" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Notes Aging Report</h1>
          </div>
          <Button asChild variant="outline">
            <Link href="/admin">Back</Link>
          </Button>
        </header>

        <Card>
          <CardHeader>
            <CardTitle>
              Unsigned notes (last {report.lookbackDays} days)
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              Total unsigned: {report.totalUnsigned}
            </Badge>
            <Badge variant={report.buckets.gt24 ? "destructive" : "secondary"}>
              {report.buckets.gt24} older than 24h
            </Badge>
            <Badge variant={report.buckets.gt48 ? "destructive" : "secondary"}>
              {report.buckets.gt48} older than 48h
            </Badge>
            <Badge variant={report.buckets.gt72 ? "destructive" : "secondary"}>
              {report.buckets.gt72} older than 72h
            </Badge>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
