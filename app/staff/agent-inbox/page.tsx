import { currentUser } from "@clerk/nextjs/server";
import { ArrowLeft, Inbox } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AgentInboxUi } from "./ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function StaffAgentInboxPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const escalations = await convex.query(api.agentEscalations.listForRole, {
    actorClerkUserId: user.id,
    role,
    limit: 50,
  });

  const normalized = escalations.map((row) => ({
    ...row,
    _id: String(row._id),
  }));

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2">
              Ramon
            </Badge>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-normal">
              <Inbox className="size-7" aria-hidden="true" />
              Agent Inbox
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Review AI worker exceptions, approve safe next steps, and close
              escalations with an audit trail.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Link>
          </Button>
        </div>

        <AgentInboxUi
          actorClerkUserId={user.id}
          initialEscalations={normalized}
        />
      </section>
    </main>
  );
}
