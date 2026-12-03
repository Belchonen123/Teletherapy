import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function requireStaff(ctx: QueryCtx, actorClerkUserId: string) {
  const actor = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", actorClerkUserId))
    .unique();

  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
}

function hasEnv(name: string) {
  const value = process.env[name];
  return Boolean(value && !value.includes("<") && value.trim().length > 0);
}

function statusFrom(ok: boolean, optional = false) {
  if (ok) return "ready" as const;
  return optional ? ("needs_review" as const) : ("blocked" as const);
}

export const list = query({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const baaConfirmed =
      (process.env.ANTHROPIC_BAA_CONFIRMED ?? "false").toLowerCase() ===
      "true";

    return [
      {
        vendor: "Anthropic",
        category: "PHI-capable AI",
        requiredFor: "clinical, billing, eligibility, denial, and intake workers",
        status: statusFrom(hasEnv("ANTHROPIC_API_KEY") && baaConfirmed),
        evidence: baaConfirmed
          ? "API key present and BAA flag confirmed"
          : "Set ANTHROPIC_API_KEY and ANTHROPIC_BAA_CONFIRMED=true before PHI launch",
      },
      {
        vendor: "Convex",
        category: "database and functions",
        requiredFor: "worker state, audit logs, memory, and staff consoles",
        status: statusFrom(hasEnv("CONVEX_DEPLOYMENT"), true),
        evidence: hasEnv("CONVEX_DEPLOYMENT")
          ? "Convex deployment configured"
          : "Local dev can run, production launch needs linked Convex deployment",
      },
      {
        vendor: "Clerk",
        category: "identity and role access",
        requiredFor: "staff, admin, patient, and protected route access",
        status: statusFrom(
          hasEnv("CLERK_SECRET_KEY") || hasEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
        ),
        evidence:
          hasEnv("CLERK_SECRET_KEY") || hasEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY")
            ? "Clerk environment configured"
            : "Clerk keys missing",
      },
      {
        vendor: "Daily",
        category: "telehealth video",
        requiredFor: "Nora video-room and session workflows",
        status: statusFrom(hasEnv("DAILY_API_KEY")),
        evidence: hasEnv("DAILY_API_KEY")
          ? "Daily API key present"
          : "DAILY_API_KEY missing",
      },
      {
        vendor: "Retell",
        category: "voice automation",
        requiredFor: "Maya sandbox voice calls",
        status: statusFrom(hasEnv("RETELL_API_KEY"), true),
        evidence: hasEnv("RETELL_API_KEY")
          ? "Retell API key present"
          : "Retell can remain sandboxed until voice launch",
      },
      {
        vendor: "Resend",
        category: "email delivery",
        requiredFor: "intake, reminders, crisis alerts, and billing notices",
        status: statusFrom(hasEnv("RESEND_API_KEY"), true),
        evidence: hasEnv("RESEND_API_KEY")
          ? "Resend API key present"
          : "Email automations should remain skipped or sandboxed",
      },
      {
        vendor: "Twilio",
        category: "SMS delivery",
        requiredFor: "reminders, intake resume links, and outreach",
        status: statusFrom(
          hasEnv("TWILIO_ACCOUNT_SID") &&
            hasEnv("TWILIO_AUTH_TOKEN") &&
            (hasEnv("TWILIO_PHONE_NUMBER") || hasEnv("TWILIO_MESSAGING_SERVICE_SID")),
          true,
        ),
        evidence: hasEnv("TWILIO_ACCOUNT_SID")
          ? "Twilio account environment partially configured"
          : "SMS can remain skipped or sandboxed",
      },
    ];
  },
});
