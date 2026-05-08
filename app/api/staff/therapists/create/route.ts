import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getDevRoleOverride } from "@/lib/auth/server";

export const runtime = "nodejs";

const createSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  shortBio: z.string().trim().max(280).optional(),
  bio: z.string().trim().max(6000).optional(),
  credentials: z.string().trim().max(400).optional(),
  treatmentApproach: z.string().trim().max(1200).optional(),
});

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid therapist profile details." },
      { status: 400 },
    );
  }

  // Enforce role server-side using the same Convex role source as the rest of the app.
  const devRole = await getDevRoleOverride();
  const role = await getConvexServerClient().query(api.auth.currentRole, {
    clerkUserId: userId,
    devRole,
  });

  // Admins and supervisors can create therapist profiles for anyone.
  // Therapists can only create their own (mutation enforces email match).
  const isStaffCreator = role === "admin" || role === "supervisor";
  if (!isStaffCreator && role !== "therapist") {
    return Response.json(
      { error: "Sign in as a therapist, supervisor, or admin." },
      { status: 403 },
    );
  }

  const result = await getConvexServerClient().mutation(
    api.therapists.createTherapistProfile,
    {
      actorClerkUserId: userId,
      displayName: parsed.data.displayName,
      email: parsed.data.email,
      shortBio: parsed.data.shortBio,
      bio: parsed.data.bio,
      credentials: parsed.data.credentials,
      treatmentApproach: parsed.data.treatmentApproach,
    },
  );

  return Response.json({ ok: true, ...result });
}

