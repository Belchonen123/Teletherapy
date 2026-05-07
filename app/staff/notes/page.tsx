import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { ClipboardPenLine } from "lucide-react";

import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default async function StaffNotesPage() {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const convex = getConvexServerClient();
  const rows = await convex.query(
    api.structuredNotes.listUnsignedForTherapist,
    { actorClerkUserId: userId },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardPenLine className="size-5" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Notes</h1>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </header>

        <Card>
          <CardHeader>
            <CardTitle>Unsigned notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!rows.length ? (
              <p className="text-sm text-muted-foreground">
                No unsigned notes right now.
              </p>
            ) : (
              rows.map((r) => (
                <div
                  key={String(r.noteId)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      Note {String(r.noteId).slice(0, 6)}…
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Status: {r.status.replaceAll("_", " ")} · Age:{" "}
                      {Math.round(r.ageHours)}h
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        r.ageHours >= 72
                          ? "destructive"
                          : r.ageHours >= 48
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {r.ageHours >= 72
                        ? "72h+"
                        : r.ageHours >= 48
                          ? "48h+"
                          : r.ageHours >= 24
                            ? "24h+"
                            : "<24h"}
                    </Badge>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/staff/notes/${String(r.noteId)}`}>
                        Open
                      </Link>
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
