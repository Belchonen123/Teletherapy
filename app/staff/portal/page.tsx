import {
  ArrowLeft,
  BriefcaseMedical,
  ClipboardCheck,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const staffViews = [
  {
    role: "therapist",
    title: "Therapist portal",
    description:
      "Daily schedule, patient panel, sessions, notes, homework, and patient charts.",
    href: "/staff/open/therapist?next=/staff",
    icon: BriefcaseMedical,
  },
  {
    role: "supervisor",
    title: "Supervisor portal",
    description:
      "Supervision queue, clinical alerts, notes aging, mandatory reports, and staff oversight.",
    href: "/staff/open/supervisor?next=/staff/supervision",
    icon: ShieldCheck,
  },
  {
    role: "admin",
    title: "Admin portal",
    description:
      "Billing A/R, users, waitlist, therapist management, credentialing, and operations.",
    href: "/staff/open/admin?next=/admin",
    icon: Users,
  },
];

export default function StaffPortalChooserPage() {
  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff portals
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Choose a staff view.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Use these role views to test therapist, supervisor, and admin
              workflows from the local demo account.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Link>
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {staffViews.map((view) => {
            const Icon = view.icon;
            return (
              <Card key={view.role}>
                <CardHeader>
                  <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <CardTitle>{view.title}</CardTitle>
                  <CardDescription>{view.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild className="w-full">
                    <Link href={view.href}>
                      Open {view.role}
                      <ClipboardCheck className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </main>
  );
}
