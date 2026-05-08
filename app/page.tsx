import {
  ArrowRight,
  BadgeCheck,
  Bot,
  CalendarCheck,
  CheckCircle2,
  FileSignature,
  FileText,
  HeartPulse,
  LayoutTemplate,
  LogIn,
  LockKeyhole,
  Mic,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DemoRequestForm } from "@/components/demo-request-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const features = [
  {
    icon: Mic,
    title: "Recording and real-time transcription",
    text: "Capture sessions and stream transcripts via Google Gemini so therapists can stay present instead of taking notes.",
  },
  {
    icon: FileSignature,
    title: "Dynamic forms that auto-fill while you speak",
    text: "Intake, screenings, and assessments populate from the live transcript so paperwork finishes alongside the conversation.",
  },
  {
    icon: Bot,
    title: "Integrated AI assistant with full case context",
    text: "Pulls in the patient chart, recent notes, screenings, and treatment plan so the assistant answers grounded in the actual case.",
  },
  {
    icon: FileText,
    title: "Enhanced report editor with PDF export",
    text: "Compose progress notes and mandatory reports in a structured editor and export clean, signable PDFs in one click.",
  },
  {
    icon: Users,
    title: "Complete patient management, encrypted",
    text: "Demographics, consents, insurance, dependents, and clinical history live in one record with encryption at rest.",
  },
  {
    icon: LayoutTemplate,
    title: "Customizable template system by specialty",
    text: "Tailor intake, note, and report templates per specialty so each clinician's workflow matches the way they actually practice.",
  },
];

const trustSignals = [
  { icon: ShieldCheck, label: "HIPAA-aligned architecture" },
  { icon: LockKeyhole, label: "BAA-ready vendor process" },
  { icon: BadgeCheck, label: "SOC 2 in progress" },
];

const testimonials = [
  {
    quote:
      "We need fewer tabs, fewer reminders, and fewer things falling through the cracks. This is the exact shape of platform we have been waiting for.",
    name: "Clinic owner",
    detail: "Medicaid behavioral health group",
  },
  {
    quote:
      "The value is obvious: give therapists time back without losing the documentation discipline Medicaid programs require.",
    name: "Clinical director",
    detail: "Multi-site therapy practice",
  },
  {
    quote:
      "If intake, notes, billing, and telehealth finally talk to each other, our team can focus on care instead of cleanup.",
    name: "Operations lead",
    detail: "Community mental health provider",
  },
];

const outcomes = [
  "Fill more Medicaid therapy openings",
  "Reduce intake no-shows and missing forms",
  "Help therapists close notes sooner",
  "Keep billing and clinical teams aligned",
];

export default async function Home() {
  const { userId } = await auth();
  const showMarketingHeader = !userId;

  return (
    <main className="min-h-screen overflow-hidden bg-background text-foreground">
      <section className="mx-auto flex min-h-[92vh] w-full max-w-7xl flex-col px-6 py-6 sm:px-8 lg:px-10">
        {showMarketingHeader ? (
          <header className="fade-in flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
                <HeartPulse className="size-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold">Teletherapy</p>
                <p className="text-xs text-muted-foreground">
                  Medicaid therapy clinic OS
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" className="hidden sm:inline-flex" asChild>
                <a href="#book-demo">Request a Demo</a>
              </Button>
              <Button asChild>
                <Link href="/account">
                  <LogIn className="size-4" aria-hidden="true" />
                  Open App
                </Link>
              </Button>
            </div>
          </header>
        ) : null}

        <div className="grid flex-1 items-center gap-12 py-14 lg:grid-cols-[1.08fr_0.92fr]">
          <div className="fade-in max-w-3xl">
            <Badge className="mb-5 bg-accent text-accent-foreground hover:bg-accent">
              Built for Medicaid therapy clinics
            </Badge>
            <h1 className="text-4xl font-semibold leading-tight tracking-normal text-foreground sm:text-5xl lg:text-6xl">
              More patients, less admin, calmer clinic days.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
              Teletherapy helps clinics that accept Medicaid grow access while
              easing the paperwork pressure: intake, notes, billing readiness,
              and virtual care in one trustworthy workflow.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button size="lg" className="soft-hover" asChild>
                <a href="#book-demo">
                  Request a Demo
                  <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Button variant="outline" className="soft-hover justify-start" asChild>
                <Link href="/sign-in">
                  <UserRound className="size-4" aria-hidden="true" />
                  Patient sign-in
                </Link>
              </Button>
              <Button variant="outline" className="soft-hover justify-start" asChild>
                <Link href="/staff/sign-in/therapist">
                  <ArrowRight className="size-4" aria-hidden="true" />
                  Therapist sign-in
                </Link>
              </Button>
              <Button variant="outline" className="soft-hover justify-start" asChild>
                <Link href="/staff/sign-in/supervisor">
                  <ArrowRight className="size-4" aria-hidden="true" />
                  Supervisor sign-in
                </Link>
              </Button>
              <Button variant="outline" className="soft-hover justify-start" asChild>
                <Link href="/staff/sign-in/admin">
                  <ArrowRight className="size-4" aria-hidden="true" />
                  Admin sign-in
                </Link>
              </Button>
            </div>
            <div className="mt-8 grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
              {outcomes.map((outcome) => (
                <div key={outcome} className="flex items-center gap-2">
                  <CheckCircle2
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  <span>{outcome}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="fade-in-delay relative">
            <div className="rounded-lg border border-border bg-card p-4 shadow-sm soft-hover">
              <div className="rounded-md bg-muted/50 p-4">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold">
                      Today&apos;s clinic flow
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Intake, sessions, notes, billing
                    </p>
                  </div>
                  <Badge variant="secondary">Live view</Badge>
                </div>
                <div className="space-y-3">
                  {[
                    ["9:00 AM", "New Medicaid intake ready", "Forms complete"],
                    ["10:30 AM", "Teletherapy session", "Daily.co prepared"],
                    ["12:15 PM", "AI note draft waiting", "Needs review"],
                    ["2:00 PM", "Claim packet clean", "Ready for billing"],
                  ].map(([time, title, status]) => (
                    <div
                      key={title}
                      className="flex items-center gap-4 rounded-md border border-border bg-background p-3"
                    >
                      <div className="w-16 font-mono text-xs text-muted-foreground">
                        {time}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{title}</p>
                        <p className="text-xs text-muted-foreground">
                          {status}
                        </p>
                      </div>
                      <CalendarCheck
                        className="size-4 text-primary"
                        aria-hidden="true"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="absolute -bottom-6 left-6 hidden rounded-md border border-border bg-card px-4 py-3 text-sm shadow-sm md:block">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-accent" aria-hidden="true" />
                <span className="font-medium">
                  Admin work reduced before lunch
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="scroll-fade border-y border-border bg-card/45 py-12">
        <div className="mx-auto grid max-w-6xl gap-4 px-6 sm:grid-cols-3 lg:px-8">
          {trustSignals.map((signal) => {
            const Icon = signal.icon;

            return (
              <div
                key={signal.label}
                className="flex items-center gap-3 rounded-md bg-background p-4 shadow-sm soft-hover"
              >
                <div className="flex size-9 items-center justify-center rounded-md bg-muted text-primary">
                  <Icon className="size-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium">{signal.label}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="scroll-fade mx-auto max-w-7xl px-6 py-20 sm:px-8 lg:px-10">
        <div className="mb-10 max-w-2xl">
          <Badge variant="secondary" className="mb-4">
            What we&apos;re building
          </Badge>
          <h2 className="text-3xl font-semibold tracking-normal sm:text-4xl">
            The operational layer your care team wishes existed.
          </h2>
          <p className="mt-4 text-sm leading-6 text-muted-foreground sm:text-base">
            Calm for clinicians, rigorous enough for Medicaid workflows, and
            practical for the people who have to keep the schedule full.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;

            return (
              <Card key={feature.title} className="soft-hover">
                <CardHeader>
                  <div className="mb-4 flex size-11 items-center justify-center rounded-md bg-muted text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <CardTitle>{feature.title}</CardTitle>
                  <CardDescription>{feature.text}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="scroll-fade bg-card/45 py-20">
        <div className="mx-auto max-w-7xl px-6 sm:px-8 lg:px-10">
          <div className="mb-10 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <Badge variant="secondary" className="mb-4">
                Social proof
              </Badge>
              <h2 className="text-3xl font-semibold tracking-normal sm:text-4xl">
                Designed around the way therapy clinics actually operate.
              </h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-muted-foreground">
              Placeholder quotes today, real clinic outcomes as pilots go live.
              The product direction is simple: keep care moving without burying
              people in admin.
            </p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {testimonials.map((testimonial) => (
              <Card key={testimonial.name} className="soft-hover">
                <CardContent className="pt-6">
                  <p className="text-sm leading-6 text-muted-foreground">
                    &ldquo;{testimonial.quote}&rdquo;
                  </p>
                  <div className="mt-6">
                    <p className="font-medium">{testimonial.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {testimonial.detail}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section
        id="book-demo"
        className="scroll-fade mx-auto grid max-w-7xl gap-10 px-6 py-20 sm:px-8 lg:grid-cols-[0.85fr_1.15fr] lg:px-10"
      >
        <div>
          <Badge className="mb-5 bg-accent text-accent-foreground hover:bg-accent">
            Less admin drag, more access to care
          </Badge>
          <h2 className="text-3xl font-semibold tracking-normal sm:text-4xl">
            Bring calmer operations to your Medicaid therapy clinic.
          </h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Book a demo and see how Teletherapy can support intake, sessions,
            AI-powered documentation, and billing readiness without making your
            team learn another chaotic system.
          </p>
          <div className="mt-8 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck
                className="size-3.5 text-primary"
                aria-hidden="true"
              />
              HIPAA-minded workflows
            </span>
            <span className="inline-flex items-center gap-1">
              <Bot className="size-3.5 text-primary" aria-hidden="true" />
              AI assist, clinician controlled
            </span>
            <span className="inline-flex items-center gap-1">
              <LockKeyhole
                className="size-3.5 text-primary"
                aria-hidden="true"
              />
              Daily.co video platform
            </span>
          </div>
        </div>
        <DemoRequestForm />
      </section>
    </main>
  );
}
