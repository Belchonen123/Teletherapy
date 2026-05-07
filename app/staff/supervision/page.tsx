import { ArrowLeft, ClipboardList } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function SupervisionQueuePage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <Badge variant="secondary" className="mb-2">
              Staff workspace
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Supervision queue
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Placeholder page so navigation works while we build supervision
              routing and sign-off workflows.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="size-5" aria-hidden="true" />
              Coming soon
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-muted-foreground">
            We’ll show supervisee notes pending signature, review context, and
            audit logging here.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
