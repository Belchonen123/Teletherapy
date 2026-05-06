import { HeartPulse, ShieldCheck } from "lucide-react";
import { type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

export function AuthShell({
  children,
  eyebrow,
  title,
  description,
  variant,
}: {
  children: ReactNode;
  eyebrow: string;
  title: string;
  description: string;
  variant: "patient" | "staff";
}) {
  const Icon = variant === "patient" ? HeartPulse : ShieldCheck;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-6 py-10 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="max-w-xl">
          <Badge className="mb-5 bg-accent text-accent-foreground hover:bg-accent">
            {eyebrow}
          </Badge>
          <div className="mb-6 flex size-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Icon className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-4xl font-semibold leading-tight tracking-normal">
            {title}
          </h1>
          <p className="mt-5 text-base leading-7 text-muted-foreground">
            {description}
          </p>
        </div>
        <div className="flex justify-center lg:justify-end">{children}</div>
      </section>
    </main>
  );
}
