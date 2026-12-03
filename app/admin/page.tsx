import {
  BarChart3,
  ClipboardList,
  FileText,
  Megaphone,
  ShieldCheck,
  Stethoscope,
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
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";

const adminAreas = [
  {
    title: "Users and roles",
    description: "Manage synced users, role assignments, and access state.",
    href: "/admin/users",
    action: "Open users",
    icon: Users,
  },
  {
    title: "Billing A/R",
    description: "Review claims, denials, eligibility, authorizations, and balances.",
    href: "/staff/billing/ar",
    action: "Open billing",
    icon: BarChart3,
  },
  {
    title: "Compliance Console",
    description:
      "Review AI launch gates, vendor readiness, cost ceilings, and control evidence.",
    href: "/admin/compliance-console",
    action: "Open console",
    icon: ShieldCheck,
  },
  {
    title: "Waitlist",
    description: "Track demand, match readiness, and referral follow-up.",
    href: "/admin/waitlist",
    action: "Open waitlist",
    icon: ClipboardList,
  },
  {
    title: "Therapist management",
    description: "Review provider profiles, capacity, availability, and credentialing.",
    href: "/staff/therapists",
    action: "Open therapists",
    icon: Stethoscope,
  },
  {
    title: "Compliance reports",
    description: "Monitor note aging, cancellations, no-show risk, and report queues.",
    href: "/admin/reports/notes-aging",
    action: "Open reports",
    icon: FileText,
  },
  {
    title: "Marketing and reviews",
    description: "Manage clinic review requests and public growth workflows.",
    href: "/admin/marketing/reviews",
    action: "Open marketing",
    icon: Megaphone,
  },
];

export default async function AdminPage() {
  const { role } = await requireRole("admin");
  const devRole = await getDevRoleOverride();

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Admin portal
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Clinic operations dashboard
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Admin-only workspace for users, billing readiness, waitlist
              operations, therapist management, and reporting.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Effective role:{" "}
            <span className="font-medium capitalize text-foreground">
              {devRole ?? role}
            </span>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {adminAreas.map((area) => {
            const Icon = area.icon;

            return (
              <Card key={area.href}>
                <CardHeader>
                  <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <CardTitle>{area.title}</CardTitle>
                  <CardDescription>{area.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild variant="outline">
                    <Link href={area.href}>{area.action}</Link>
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
