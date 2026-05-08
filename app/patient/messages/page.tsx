import { currentUser } from "@clerk/nextjs/server";
import { MessageSquareText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PatientMessagesClient } from "@/app/patient/messages/messages-client";
import { requireRole } from "@/lib/auth/server";

export default async function PatientMessagesPage() {
  const { clerkUserId } = await requireRole([
    "patient",
    "therapist",
    "supervisor",
    "admin",
  ]);
  const user = await currentUser();
  const displayName =
    user?.firstName ??
    user?.primaryEmailAddress?.emailAddress ??
    "your account";

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-4xl space-y-5">
        <div>
          <Badge
            variant="secondary"
            className="mb-3 inline-flex items-center gap-2"
          >
            <MessageSquareText className="size-4" aria-hidden="true" />
            Secure messages
          </Badge>
          <h1 className="text-3xl font-semibold tracking-normal">
            Care-team inbox
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Secure session messages and care-team follow-ups for {displayName}.
          </p>
        </div>

        <PatientMessagesClient actorClerkUserId={clerkUserId} />
      </section>
    </main>
  );
}
