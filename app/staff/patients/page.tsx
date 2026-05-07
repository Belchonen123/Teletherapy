import { ArrowLeft, Users } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function StaffPatientsIndexPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <Badge variant="secondary" className="mb-2">
              Staff workspace
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Patient panel
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Placeholder page so “View all” navigation works. We’ll build the
              therapist patient list and chart drill-in next.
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
              <Users className="size-5" aria-hidden="true" />
              Coming soon
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-muted-foreground">
            We’ll list assigned patients, search/filter, and open charts from
            here.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
