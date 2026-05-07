import Link from "next/link";

import { MessageSquareText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/server";

export default async function PatientMessagesPage() {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);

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
            Clinic messages, appointment follow-ups, and care-team notes will
            appear here once messaging is connected.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>No messages yet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <p>
              You do not have any secure messages right now. Appointment
              reminders and clinic follow-ups will show here when available.
            </p>
            <Button asChild variant="outline">
              <Link href="/account">Back to app home</Link>
            </Button>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
