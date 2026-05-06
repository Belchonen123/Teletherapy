import {
  CalendarCheck,
  FileLock2,
  HeartPulse,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConvexStatus } from "@/components/convex-status";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

const carePillars = [
  {
    icon: ShieldCheck,
    title: "Secure sessions",
    text: "Protected virtual visits, consent-aware workflows, and audit-ready defaults.",
  },
  {
    icon: CalendarCheck,
    title: "Coordinated care",
    text: "Scheduling, intake, therapy notes, and follow-up tasks designed for one team view.",
  },
  {
    icon: FileLock2,
    title: "Privacy by design",
    text: "Environment-based secrets, no committed credentials, and a foundation for PHI-safe handling.",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-8 lg:px-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <HeartPulse className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">Teletherapy</p>
              <p className="text-xs text-muted-foreground">
                Secure virtual behavioral health
              </p>
            </div>
          </div>
          <Badge variant="secondary">Scaffold ready</Badge>
        </header>

        <div className="grid flex-1 items-center gap-10 py-14 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="max-w-3xl">
            <Badge className="mb-5 bg-accent text-accent-foreground hover:bg-accent">
              HIPAA-compliant platform foundation
            </Badge>
            <h1 className="text-4xl font-semibold leading-tight tracking-normal text-foreground sm:text-5xl lg:text-6xl">
              Secure therapy workflows for modern virtual care.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
              This starter app is ready for authenticated scheduling, encrypted
              session workflows, clinical documentation, and compliance-first
              patient communication.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button size="lg">
                <Stethoscope className="size-4" aria-hidden="true" />
                Provider dashboard
              </Button>
              <Button variant="outline" size="lg">
                Review setup
              </Button>
            </div>
            <div className="mt-8 max-w-2xl">
              <ConvexStatus />
            </div>
          </div>

          <Card className="border-border/80 bg-card/90 shadow-sm">
            <CardHeader>
              <CardTitle>Baseline scope</CardTitle>
              <CardDescription>
                The repository is prepared for secure product development.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {carePillars.map((pillar, index) => {
                const Icon = pillar.icon;

                return (
                  <div key={pillar.title}>
                    <div className="flex gap-4">
                      <div className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-primary">
                        <Icon className="size-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold">
                          {pillar.title}
                        </h2>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">
                          {pillar.text}
                        </p>
                      </div>
                    </div>
                    {index < carePillars.length - 1 ? (
                      <Separator className="mt-5" />
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
