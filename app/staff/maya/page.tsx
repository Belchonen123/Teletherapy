import { currentUser } from "@clerk/nextjs/server";
import { PhoneCall } from "lucide-react";
import { redirect } from "next/navigation";

import { MayaUi } from "./ui";
import { Badge } from "@/components/ui/badge";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function MayaPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [sessions, leads] = await Promise.all([
    convex.query(api.maya.listMayaCallSessions, {
      actorClerkUserId: user.id,
      limit: 30,
    }),
    convex.query(api.maya.listLeads, {
      actorClerkUserId: user.id,
      limit: 30,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8 lg:px-10">
        <Badge variant="secondary" className="mb-3">
          Maya
        </Badge>
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-normal">
              <PhoneCall className="size-7" aria-hidden="true" />
              Front Door Calls
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Sandbox inbound calls, lead capture, intake-link dispatch, and
              risk escalations before a real Retell number is connected.
            </p>
          </div>
        </div>

        <MayaUi
          actorClerkUserId={user.id}
          role={role}
          initialSessions={sessions.map((row: (typeof sessions)[number]) => ({
            ...row,
            _id: String(row._id),
            leadId: row.leadId ? String(row.leadId) : undefined,
            patientId: row.patientId ? String(row.patientId) : undefined,
            escalationId: row.escalationId ? String(row.escalationId) : undefined,
          }))}
          initialLeads={leads.map((row: (typeof leads)[number]) => ({
            ...row,
            _id: String(row._id),
          }))}
        />
      </section>
    </main>
  );
}
