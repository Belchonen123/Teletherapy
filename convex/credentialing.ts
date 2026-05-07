import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api, internal } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(user.role as AppRole)) throw new ConvexError("Not authorized.");
  return user;
}

async function audit(
  ctx: MutationCtx,
  actorClerkUserId: string,
  actionName: string,
  resourceType: string,
  resourceId: string,
  metadata: unknown,
) {
  await ctx.db.insert("auditEvents", {
    actorId: actorClerkUserId,
    action: actionName,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata ?? {}).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function normalizeLevelsJson(json: string | undefined) {
  try {
    const parsed = JSON.parse(json ?? "[]");
    if (!Array.isArray(parsed)) return "[]";
    const levels = parsed
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n))
      .map((n) => Math.floor(n))
      .filter((n) => [90, 60, 30, 7, 1].includes(n));
    return JSON.stringify(Array.from(new Set(levels)).sort((a, b) => b - a));
  } catch {
    return "[]";
  }
}

function computeDueInDays(dueAt: number, nowMs: number) {
  return Math.floor((dueAt - nowMs) / (24 * 60 * 60 * 1000));
}

function pickNextReminderLevel(dueInDays: number, already: Set<number>) {
  const levels = [90, 60, 30, 7, 1];
  // When dueInDays <= level, that reminder is eligible.
  const eligible = levels.filter((lvl) => dueInDays <= lvl);
  // Choose most urgent eligible level not yet sent.
  for (const lvl of eligible.slice().reverse()) {
    // reverse: 1 then 7 then 30 ...
    if (!already.has(lvl)) return lvl;
  }
  return null;
}

export const upsertProfile = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    caqhId: v.optional(v.string()),
    caqhAttestationDueAt: v.optional(v.number()),
    malpracticePolicyNumber: v.optional(v.string()),
    malpracticeCarrier: v.optional(v.string()),
    cvFileAssetId: v.optional(v.id("fileAssets")),
    w9FileAssetId: v.optional(v.id("fileAssets")),
    licenseFileAssetId: v.optional(v.id("fileAssets")),
    malpracticeFileAssetId: v.optional(v.id("fileAssets")),
  },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    if (actor.role === "therapist") {
      // Therapists may update their own profile if they are linked to this therapist record.
      const therapist = await ctx.db.get(args.therapistId);
      if (!therapist || therapist.clerkUserId !== args.actorClerkUserId)
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("providerCredentialingProfiles")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", args.therapistId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);

    if (existing[0]) {
      await ctx.db.patch(existing[0]._id, {
        caqhId: args.caqhId?.trim() || undefined,
        caqhAttestationDueAt: args.caqhAttestationDueAt,
        malpracticePolicyNumber:
          args.malpracticePolicyNumber?.trim() || undefined,
        malpracticeCarrier: args.malpracticeCarrier?.trim() || undefined,
        cvFileAssetId: args.cvFileAssetId,
        w9FileAssetId: args.w9FileAssetId,
        licenseFileAssetId: args.licenseFileAssetId,
        malpracticeFileAssetId: args.malpracticeFileAssetId,
        updatedByClerkUserId: args.actorClerkUserId,
        updatedAt: now,
      });
      await audit(
        ctx,
        args.actorClerkUserId,
        "credentialing.profile_updated",
        "therapist",
        String(args.therapistId),
        {},
      );
      return { profileId: existing[0]._id };
    }

    const profileId = await ctx.db.insert("providerCredentialingProfiles", {
      therapistId: args.therapistId,
      caqhId: args.caqhId?.trim() || undefined,
      caqhAttestationDueAt: args.caqhAttestationDueAt,
      malpracticePolicyNumber:
        args.malpracticePolicyNumber?.trim() || undefined,
      malpracticeCarrier: args.malpracticeCarrier?.trim() || undefined,
      cvFileAssetId: args.cvFileAssetId,
      w9FileAssetId: args.w9FileAssetId,
      licenseFileAssetId: args.licenseFileAssetId,
      malpracticeFileAssetId: args.malpracticeFileAssetId,
      updatedByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.profile_created",
      "therapist",
      String(args.therapistId),
      {},
    );
    return { profileId };
  },
});

export const upsertDeadline = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    kind: v.union(
      v.literal("license_expiration"),
      v.literal("caqh_attestation"),
      v.literal("malpractice_renewal"),
      v.literal("medicaid_revalidation"),
      v.literal("panel_recredentialing"),
      v.literal("custom"),
    ),
    title: v.string(),
    dueAt: v.number(),
    stateCode: v.optional(v.string()),
    payerName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const title = args.title.trim().slice(0, 140);
    if (!title) throw new ConvexError("Missing title.");

    const deadlineId = await ctx.db.insert("providerCredentialingDeadlines", {
      therapistId: args.therapistId,
      kind: args.kind,
      stateCode: args.stateCode?.trim().slice(0, 8) || undefined,
      payerName: args.payerName?.trim().slice(0, 80) || undefined,
      title,
      dueAt: Math.floor(args.dueAt),
      status: "open",
      completedAt: undefined,
      completedByClerkUserId: undefined,
      notifiedLevelsJson: "[]",
      lastNotifiedAt: undefined,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.deadline_created",
      "credentialingDeadline",
      String(deadlineId),
      { kind: args.kind, dueAt: args.dueAt },
    );
    return { deadlineId };
  },
});

export const completeDeadline = mutation({
  args: {
    actorClerkUserId: v.string(),
    deadlineId: v.id("providerCredentialingDeadlines"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const row = await ctx.db.get(args.deadlineId);
    if (!row) return;
    const now = Date.now();
    await ctx.db.patch(row._id, {
      status: "completed",
      completedAt: now,
      completedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.deadline_completed",
      "credentialingDeadline",
      String(row._id),
      {},
    );
  },
});

export const listUpcoming = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const now = Date.now();
    const horizon = now + 120 * 24 * 60 * 60 * 1000;

    const rows = args.therapistId
      ? await ctx.db
          .query("providerCredentialingDeadlines")
          .withIndex("by_therapist_due", (q) =>
            q
              .eq("therapistId", args.therapistId!)
              .eq("status", "open")
              .lte("dueAt", horizon),
          )
          .order("asc")
          .take(limit)
      : await ctx.db
          .query("providerCredentialingDeadlines")
          .withIndex("by_due", (q) =>
            q.eq("status", "open").lte("dueAt", horizon),
          )
          .order("asc")
          .take(limit);

    // Therapists see only their own.
    if (actor.role === "therapist") {
      const therapist = await ctx.db
        .query("therapists")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.actorClerkUserId),
        )
        .unique();
      if (!therapist) return [];
      return rows.filter((r) => r.therapistId === therapist._id);
    }

    return rows;
  },
});

export const upsertPayerCredential = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    payerName: v.string(),
    status: v.union(
      v.literal("not_started"),
      v.literal("submitted"),
      v.literal("in_review"),
      v.literal("awaiting_documentation"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("expired"),
    ),
    stateCode: v.optional(v.string()),
    effectiveAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const payerName = args.payerName.trim().slice(0, 80);
    if (!payerName) throw new ConvexError("Missing payer name.");

    const existing = await ctx.db
      .query("providerPayerCredentials")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", args.therapistId).eq("payerName", payerName),
      )
      .unique();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        stateCode: args.stateCode?.trim().slice(0, 8) || undefined,
        effectiveAt: args.effectiveAt,
        expiresAt: args.expiresAt,
        notes: args.notes?.trim().slice(0, 2000) || undefined,
        updatedByClerkUserId: args.actorClerkUserId,
        updatedAt: now,
      });
      await audit(
        ctx,
        args.actorClerkUserId,
        "credentialing.payer_credential_updated",
        "providerPayerCredential",
        String(existing._id),
        { payerName, status: args.status },
      );
      return { credentialId: existing._id };
    }

    const credentialId = await ctx.db.insert("providerPayerCredentials", {
      therapistId: args.therapistId,
      payerName,
      stateCode: args.stateCode?.trim().slice(0, 8) || undefined,
      status: args.status,
      effectiveAt: args.effectiveAt,
      expiresAt: args.expiresAt,
      notes: args.notes?.trim().slice(0, 2000) || undefined,
      updatedByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.payer_credential_created",
      "providerPayerCredential",
      String(credentialId),
      { payerName, status: args.status },
    );
    return { credentialId };
  },
});

export const getPayerCredentialForTherapist = query({
  args: { therapistId: v.id("therapists"), payerName: v.string() },
  handler: async (ctx, args) => {
    const payerName = args.payerName.trim().slice(0, 80);
    if (!payerName) return null;
    return await ctx.db
      .query("providerPayerCredentials")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", args.therapistId).eq("payerName", payerName),
      )
      .unique();
  },
});

export const listPayerCredentialsForTherapist = query({
  args: { actorClerkUserId: v.string(), therapistId: v.id("therapists") },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    if (actor.role === "therapist") {
      const therapist = await ctx.db
        .query("therapists")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.actorClerkUserId),
        )
        .unique();
      if (!therapist || therapist._id !== args.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const rows = await ctx.db
      .query("providerPayerCredentials")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", args.therapistId).gte("payerName", ""),
      )
      .collect();
    return rows.sort((a, b) => a.payerName.localeCompare(b.payerName));
  },
});

export const createApplication = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    payerName: v.string(),
    stateCode: v.optional(v.string()),
    portalUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const payerName = args.payerName.trim().slice(0, 80);
    if (!payerName) throw new ConvexError("Missing payer name.");
    const now = Date.now();

    const id = await ctx.db.insert("credentialingApplications", {
      therapistId: args.therapistId,
      payerName,
      stateCode: args.stateCode?.trim().slice(0, 8) || undefined,
      status: "draft",
      portalUrl: args.portalUrl?.trim().slice(0, 300) || undefined,
      submittedAt: undefined,
      decidedAt: undefined,
      lastTouchedAt: now,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("credentialingApplicationEvents", {
      applicationId: id,
      therapistId: args.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "created",
      metadataJson: JSON.stringify({ payerName }).slice(0, 5000),
      createdAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.application_created",
      "credentialingApplication",
      String(id),
      { payerName },
    );
    return { applicationId: id };
  },
});

export const updateApplicationStatus = mutation({
  args: {
    actorClerkUserId: v.string(),
    applicationId: v.id("credentialingApplications"),
    status: v.union(
      v.literal("draft"),
      v.literal("submitted"),
      v.literal("in_review"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("awaiting_documentation"),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const app = await ctx.db.get(args.applicationId);
    if (!app) throw new ConvexError("Not found.");
    const now = Date.now();
    await ctx.db.patch(app._id, {
      status: args.status,
      submittedAt:
        args.status === "submitted"
          ? (app.submittedAt ?? now)
          : app.submittedAt,
      decidedAt:
        args.status === "approved" || args.status === "denied"
          ? now
          : app.decidedAt,
      lastTouchedAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("credentialingApplicationEvents", {
      applicationId: app._id,
      therapistId: app.therapistId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "status_changed",
      metadataJson: JSON.stringify({
        status: args.status,
        note: args.note?.trim().slice(0, 500) ?? null,
      }).slice(0, 5000),
      createdAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.application_status_changed",
      "credentialingApplication",
      String(app._id),
      { status: args.status },
    );
  },
});

export const listApplicationsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    if (args.therapistId) {
      return await ctx.db
        .query("credentialingApplications")
        .withIndex("by_therapist", (q) =>
          q.eq("therapistId", args.therapistId!).gte("updatedAt", 0),
        )
        .order("desc")
        .take(limit);
    }
    return await ctx.db
      .query("credentialingApplications")
      .withIndex("by_updated_at", (q) => q.gte("updatedAt", 0))
      .order("desc")
      .take(limit);
  },
});

export const listProvidersForStaff = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    return await ctx.db
      .query("therapists")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(limit);
  },
});

export const createPacketRequest = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    payerName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    const packetId = await ctx.db.insert("credentialingPackets", {
      therapistId: args.therapistId,
      payerName: args.payerName?.trim().slice(0, 80) || undefined,
      status: "pending",
      token,
      fileAssetId: undefined,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.packet_requested",
      "credentialingPacket",
      String(packetId),
      {},
    );
    return { packetId, token };
  },
});

export const getPacketByTokenForActor = query({
  args: { actorClerkUserId: v.string(), token: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db
      .query("credentialingPackets")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .take(1);
    const packet = rows[0] ?? null;
    if (!packet) return null;

    // Therapists can only access their own packets.
    if (actor.role === "therapist") {
      const therapist = await ctx.db
        .query("therapists")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.actorClerkUserId),
        )
        .unique();
      if (!therapist || therapist._id !== packet.therapistId) return null;
    }
    return packet;
  },
});

export const internalGetProfileForPacket = query({
  args: { actorClerkUserId: v.string(), therapistId: v.id("therapists") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const rows = await ctx.db
      .query("providerCredentialingProfiles")
      .withIndex("by_therapist", (q) =>
        q.eq("therapistId", args.therapistId).gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);
    return rows[0] ?? null;
  },
});

export const internalGetFileAssetForPacket = query({
  args: { actorClerkUserId: v.string(), fileAssetId: v.id("fileAssets") },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    return await ctx.db.get(args.fileAssetId);
  },
});

export const markPacketReady = mutation({
  args: {
    actorClerkUserId: v.string(),
    packetId: v.id("credentialingPackets"),
    fileAssetId: v.id("fileAssets"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const packet = await ctx.db.get(args.packetId);
    if (!packet) return;
    const now = Date.now();
    await ctx.db.patch(packet._id, {
      status: "ready",
      fileAssetId: args.fileAssetId,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "credentialing.packet_ready",
      "credentialingPacket",
      String(packet._id),
      { fileAssetId: args.fileAssetId },
    );
  },
});

export const internalSendReminderEmail = internalAction({
  args: {
    therapistId: v.id("therapists"),
    deadlineId: v.id("providerCredentialingDeadlines"),
    levelDays: v.number(),
  },
  handler: async (ctx, args) => {
    const resendKey = process.env.RESEND_API_KEY;
    const toAdmin = process.env.CREDENTIALING_ADMIN_EMAIL;
    const from =
      process.env.CREDENTIALING_FROM_EMAIL ??
      process.env.BILLING_DAILY_SUMMARY_FROM_EMAIL ??
      "Teletherapy <billing@resend.dev>";
    if (!resendKey) return;

    const therapist = await ctx.runQuery(api.therapists.getByIdInternal, {
      therapistId: args.therapistId,
    });
    const deadline = await ctx.runQuery(api.credentialing.internalGetDeadline, {
      deadlineId: args.deadlineId,
    });
    if (!therapist || !deadline) return;

    const users = await ctx.runQuery(
      api.credentialing.internalListStaffRecipients,
      {},
    );
    const supervisorEmails = users.supervisors;
    const adminEmails = users.admins;

    const dueDate = new Date(deadline.dueAt).toLocaleDateString("en-US");
    const subject = `Credentialing reminder: ${deadline.title} (${args.levelDays}d)`;
    const html = `
      <div style="font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial;">
        <h2 style="margin:0 0 8px 0;">Credentialing reminder</h2>
        <p style="margin:0 0 12px 0;"><strong>${therapist.displayName}</strong> — ${deadline.title}</p>
        <p style="margin:0 0 12px 0;">Due: <strong>${dueDate}</strong> (${args.levelDays} days)</p>
        <p style="margin:0 0 12px 0;">Kind: ${deadline.kind}${deadline.payerName ? ` • Payer: ${deadline.payerName}` : ""}${deadline.stateCode ? ` • State: ${deadline.stateCode}` : ""}</p>
        <p style="margin:0;">Log into Teletherapy to update status and upload docs.</p>
      </div>
    `.trim();

    const recipients = Array.from(
      new Set(
        [
          therapist.email,
          ...(toAdmin ? [toAdmin] : []),
          ...supervisorEmails,
          ...adminEmails,
        ].filter(Boolean),
      ),
    );

    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject,
        html,
      }),
    });
  },
});

export const internalGetDeadline = query({
  args: { deadlineId: v.id("providerCredentialingDeadlines") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.deadlineId);
  },
});

export const internalListStaffRecipients = query({
  args: {},
  handler: async (ctx) => {
    const supervisors = await ctx.db
      .query("appUsers")
      .withIndex("by_role", (q) => q.eq("role", "supervisor"))
      .collect();
    const admins = await ctx.db
      .query("appUsers")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .collect();
    return {
      supervisors: supervisors
        .map((u) => u.email)
        .filter((e): e is string => typeof e === "string" && e.includes("@")),
      admins: admins
        .map((u) => u.email)
        .filter((e): e is string => typeof e === "string" && e.includes("@")),
    };
  },
});

export const internalDailyDeadlineCheck = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const horizon = now + 90 * 24 * 60 * 60 * 1000;
    const open = await ctx.db
      .query("providerCredentialingDeadlines")
      .withIndex("by_due", (q) => q.eq("status", "open").lte("dueAt", horizon))
      .take(500);

    for (const d of open) {
      const dueIn = computeDueInDays(d.dueAt, now);
      if (dueIn > 90) continue;
      if (dueIn < 0) {
        // Past due: still continue to send the 1-day message once if not sent.
      }

      const already = new Set<number>();
      try {
        const parsed = JSON.parse(d.notifiedLevelsJson ?? "[]");
        if (Array.isArray(parsed))
          parsed.forEach((n) => already.add(Number(n)));
      } catch {
        // ignore
      }

      const nextLevel = pickNextReminderLevel(dueIn, already);
      if (!nextLevel) continue;

      // Avoid multiple sends in one day.
      if (d.lastNotifiedAt && now - d.lastNotifiedAt < 20 * 60 * 60 * 1000)
        continue;

      await ctx.scheduler.runAfter(
        1,
        internal.credentialing.internalSendReminderEmail,
        {
          therapistId: d.therapistId,
          deadlineId: d._id,
          levelDays: nextLevel,
        },
      );

      already.add(nextLevel);
      await ctx.db.patch(d._id, {
        notifiedLevelsJson: normalizeLevelsJson(
          JSON.stringify(Array.from(already)),
        ),
        lastNotifiedAt: now,
        updatedAt: now,
      });
    }
  },
});
