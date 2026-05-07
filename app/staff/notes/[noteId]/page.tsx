import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { FileText } from "lucide-react";

import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StructuredNoteEditor } from "./ui";

export default async function NoteEditorPage({
  params,
}: {
  params: Promise<{ noteId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) redirect("/staff/sign-in");

  const { noteId } = await params;
  const convex = getConvexServerClient();
  const note = await convex.query(api.structuredNotes.getNote, {
    actorClerkUserId: userId,
    noteId: noteId as Id<"notes">,
  });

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
              Structured note
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Session note
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Template: {note.template.toUpperCase()} · Status:{" "}
              {note.status.replaceAll("_", " ")} · Version {note.version}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/notes">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{note.patientDisplayName}</CardTitle>
            <CardDescription>
              Draft, request supervisor review, or sign final. Amendments are
              versioned.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StructuredNoteEditor clerkUserId={userId} initial={note} />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
