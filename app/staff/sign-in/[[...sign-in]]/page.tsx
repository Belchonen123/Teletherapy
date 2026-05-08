import { auth } from "@clerk/nextjs/server";
import { ClipboardList, ShieldCheck, Stethoscope } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const portals = [
  {
    role: "therapist",
    title: "Therapist sign-in",
    description: "Clinicians delivering care, writing notes, and running sessions.",
    href: "/staff/sign-in/therapist",
    icon: Stethoscope,
  },
  {
    role: "supervisor",
    title: "Supervisor sign-in",
    description: "Supervision queue, co-signs, and clinical oversight.",
    href: "/staff/sign-in/supervisor",
    icon: ClipboardList,
  },
  {
    role: "admin",
    title: "Admin sign-in",
    description: "Billing, A/R, credentialing, and platform settings.",
    href: "/staff/sign-in/admin",
    icon: ShieldCheck,
  },
] as const;

export default async function StaffSignInChooserPage() {
  const { userId } = await auth();

  if (userId) {
    redirect("/staff");
  }

  return (
    <AuthShell
      eyebrow="Staff access"
      title="Choose your staff portal."
      description="Therapists, supervisors, and admins each have a dedicated entry. MFA is enforced after sign-in."
      variant="staff"
    >
      <div className="w-full max-w-md space-y-3">
        {portals.map((portal) => {
          const Icon = portal.icon;
          return (
            <Card key={portal.role}>
              <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                <div className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </div>
                <CardTitle className="text-base">{portal.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {portal.description}
                </p>
                <Button asChild className="w-full">
                  <Link href={portal.href}>Continue</Link>
                </Button>
              </CardContent>
            </Card>
          );
        })}
        <p className="px-1 text-xs text-muted-foreground">
          Patient?{" "}
          <Link href="/sign-in" className="underline">
            Use the patient portal
          </Link>
          .
        </p>
      </div>
    </AuthShell>
  );
}
