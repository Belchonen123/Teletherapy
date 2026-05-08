import { UserButton } from "@clerk/nextjs";
import { currentUser } from "@clerk/nextjs/server";
import {
  ArrowRight,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  Users,
  HeartPulse,
  MessageSquareText,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sparkles,
  Film,
  Video,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { DevRoleSwitcher } from "@/components/dev-role-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole, normalizeRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

const workspaceCards = [
  {
    title: "Find a therapist",
    description:
      "Search the clinic directory by specialty, language, insurance fit, and availability.",
    href: "/patient/find-care",
    icon: Users,
    action: "Search directory",
  },
  {
    title: "My matches",
    description:
      "See ranked therapist suggestions based on your intake responses.",
    href: "/patient/matches",
    icon: Sparkles,
    action: "View matches",
  },
  {
    title: "Intake center",
    description:
      "Finish registration, demographics, insurance capture, and consent forms.",
    href: "/patient/register",
    icon: ClipboardCheck,
    action: "Continue intake",
  },
  {
    title: "Appointments",
    description:
      "Upcoming sessions, booking, reminders, and video visit readiness.",
    href: "/patient/appointments",
    icon: CalendarCheck,
    action: "View schedule",
  },
  {
    title: "Secure messages",
    description:
      "Clinic messages, follow-ups, appointment updates, and care-team notes.",
    href: "/patient/messages",
    icon: MessageSquareText,
    action: "Open inbox",
  },
  {
    title: "Billing readiness",
    description:
      "Insurance status, eligibility checks, copays, and claim preparation.",
    href: "/patient/billing",
    icon: ReceiptText,
    action: "Review billing",
  },
  {
    title: "Session recordings",
    description:
      "When both you and your clinician consent, recordings appear here for a limited time.",
    href: "/patient/recordings",
    icon: Film,
    action: "Open library",
  },
];

function formatDateTimeRange(startsAt: number, endsAt: number) {
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const timeFormatter = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  return `${dateFormatter.format(startsAt)} · ${timeFormatter.format(
    startsAt,
  )} - ${timeFormatter.format(endsAt)}`;
}

export default async function AccountPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  const currentRole =
    (await getCurrentRole()) ?? normalizeRole(user.publicMetadata.role);
  const devRole = await getDevRoleOverride();
  const displayName =
    user.firstName ?? user.primaryEmailAddress?.emailAddress ?? "there";

  if (isStaffRole(currentRole)) {
    redirect("/staff");
  }

  const homeSummary = await getConvexServerClient().query(
    api.patientHome.getSummary,
    {
      actorClerkUserId: user.id,
    },
  );
  const nextSession = homeSummary?.nextSession ?? null;
  const intakeCompleted = Boolean(homeSummary?.intake.completed);
  const intakeStatus = homeSummary?.intake.label ?? "Not started";
  const messageCount = homeSummary?.messages.recentCareTeamCount ?? 0;
  const homeworkOpenCount = homeSummary?.homework.openCount ?? 0;
  const patientTasks = [
    {
      label: intakeCompleted ? "Review intake" : "Complete intake",
      detail: intakeCompleted
        ? "Your registration, insurance, consents, and screenings are complete."
        : "Finish registration, insurance, consents, and clinical screenings.",
      status: intakeStatus,
      href: "/patient/register",
      action: intakeCompleted ? "Review" : "Open",
      icon: ClipboardCheck,
    },
    {
      label: nextSession ? "Join next session" : "Schedule next session",
      detail: nextSession
        ? `${nextSession.therapistDisplayName} · ${formatDateTimeRange(
            nextSession.startsAt,
            nextSession.endsAt,
          )}`
        : "No upcoming visit is scheduled yet. Book or review visits from the Visits tab.",
      status: nextSession ? "Scheduled" : "Not scheduled",
      href: nextSession ? `/patient/session/${nextSession._id}` : "/patient/appointments",
      action: nextSession ? "Join" : "View visits",
      icon: Video,
    },
    {
      label: "Review homework",
      detail:
        homeworkOpenCount > 0
          ? `${homeworkOpenCount} open assignment${
              homeworkOpenCount === 1 ? "" : "s"
            } ready for review.`
          : "No open therapist-assigned exercises right now.",
      status: homeworkOpenCount > 0 ? `${homeworkOpenCount} open` : "None open",
      href: "/patient/homework",
      action: "Open",
      icon: FileText,
    },
  ];
  const summaryCards = [
    ["Intake", intakeStatus],
    [
      "Next session",
      nextSession
        ? `${nextSession.therapistDisplayName} · ${formatDateTimeRange(
            nextSession.startsAt,
            nextSession.endsAt,
          )}`
        : "Not scheduled",
    ],
    [
      "Messages",
      messageCount === 1 ? "1 recent" : `${messageCount} recent`,
    ],
  ];

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 py-5 sm:px-8 lg:px-10">
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <HeartPulse className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">Teletherapy App</p>
              <p className="text-xs text-muted-foreground">
                Patient care, appointments, intake, and clinic workflows
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentRole === "admin" ? (
              <Button asChild variant="outline">
                <Link href="/admin/users">Admin</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/settings">
                <Settings className="size-4" aria-hidden="true" />
                Settings
              </Link>
            </Button>
            <UserButton />
          </div>
        </header>

        <div className="grid flex-1 gap-6 py-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="space-y-4">
            <Card>
              <CardHeader>
                <Badge variant="secondary" className="w-fit capitalize">
                  {currentRole}
                </Badge>
                <CardTitle>Welcome, {displayName}</CardTitle>
                <CardDescription>
                  Manage your care, visits, documents, and preferences.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button className="w-full justify-start" asChild>
                  <Link href="/patient/register">
                    <ClipboardCheck className="size-4" aria-hidden="true" />
                    Patient Intake
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/patient/dependents">
                    <Users className="size-4" aria-hidden="true" />
                    Manage dependents
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/settings">
                    <Settings className="size-4" aria-hidden="true" />
                    Profile Settings
                  </Link>
                </Button>
                <Button
                  className="w-full justify-start"
                  variant="outline"
                  asChild
                >
                  <Link href="/sign-out">Sign Out</Link>
                </Button>
              </CardContent>
            </Card>

            <DevRoleSwitcher currentRole={devRole} />
          </aside>

          <div className="space-y-6">
            <section className="rounded-lg border border-border bg-card p-5 shadow-sm sm:p-6">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-2xl">
                  <Badge className="mb-4 bg-accent text-accent-foreground hover:bg-accent">
                    Care workspace
                  </Badge>
                  <h1 className="text-3xl font-semibold tracking-normal sm:text-4xl">
                    Your Teletherapy app is open.
                  </h1>
                  <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
                    Start intake, see what is next, manage appointments, and
                    keep your therapy workflow moving from one place.
                  </p>
                </div>
                <div className="grid gap-3 text-sm sm:grid-cols-3 lg:min-w-[360px]">
                  {summaryCards.map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-md border border-border bg-background p-3"
                    >
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className="mt-1 font-semibold">{value}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="grid gap-4 md:grid-cols-3">
              {patientTasks.map((task) => {
                const Icon = task.icon;

                return (
                  <Card key={task.label}>
                    <CardHeader>
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                          <Icon className="size-5" aria-hidden="true" />
                        </div>
                        <Badge variant="secondary">{task.status}</Badge>
                      </div>
                      <CardTitle>{task.label}</CardTitle>
                      <CardDescription>{task.detail}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Button variant="outline" className="w-full" asChild>
                        <Link href={task.href}>
                          {task.action}
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </section>

            <section>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-semibold tracking-normal">
                    App areas
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Use these areas to manage your care.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {workspaceCards.map((card) => {
                  const Icon = card.icon;

                  return (
                    <Card key={card.title}>
                      <CardHeader>
                        <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                          <Icon className="size-5" aria-hidden="true" />
                        </div>
                        <CardTitle>{card.title}</CardTitle>
                        <CardDescription>{card.description}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button variant="outline" asChild>
                          <Link href={card.href}>{card.action}</Link>
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>

            <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="mb-3 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                    <ShieldCheck className="size-5" aria-hidden="true" />
                  </div>
                  <h2 className="text-2xl font-semibold tracking-normal">
                    Account security moved to Settings
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Profile, notification, emergency contact, privacy, and
                    security settings are still available without taking over
                    the app home.
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link href="/settings?tab=security">Manage Security</Link>
                </Button>
              </div>
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}
