import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from "./_generated/server";
import { v } from "convex/values";

const staffRoles = new Set(["therapist", "supervisor", "admin"]);

const settingsPatch = v.object({
  preferredName: v.optional(v.string()),
  phone: v.optional(v.string()),
  timezone: v.optional(v.string()),
  pronouns: v.optional(v.string()),
  notificationEmail: v.optional(v.boolean()),
  notificationSms: v.optional(v.boolean()),
  appointmentReminders: v.optional(v.boolean()),
  billingNotifications: v.optional(v.boolean()),
  productUpdates: v.optional(v.boolean()),
  quietHoursStartLocal: v.optional(v.string()),
  quietHoursEndLocal: v.optional(v.string()),
  emergencyContactName: v.optional(v.string()),
  emergencyContactPhone: v.optional(v.string()),
  emergencyContactRelationship: v.optional(v.string()),
  licenseType: v.optional(v.string()),
  licenseNumber: v.optional(v.string()),
  licenseState: v.optional(v.string()),
  licenseExpiresAt: v.optional(v.string()),
  npiNumber: v.optional(v.string()),
  therapistToolsPanelCollapsed: v.optional(v.boolean()),
});

async function findAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function findSettings(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("userSettings")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function defaultSettings(clerkUserId: string) {
  const now = Date.now();

  return {
    clerkUserId,
    timezone: undefined,
    notificationEmail: true,
    notificationSms: false,
    appointmentReminders: true,
    billingNotifications: true,
    productUpdates: false,
    quietHoursStartLocal: "21:00",
    quietHoursEndLocal: "08:00",
    therapistToolsPanelCollapsed: false,
    deletionStatus: "not_requested" as const,
    createdAt: now,
    updatedAt: now,
  };
}

function metadataFor(fields: string[], detail?: Record<string, unknown>) {
  return JSON.stringify({
    fields,
    ...detail,
  });
}

async function writeAudit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  metadata?: string,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "userSettings",
    resourceId: actorId,
    metadata,
    createdAt: Date.now(),
  });
}

function changedKeys(patch: Record<string, unknown>) {
  return Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
}

function stripStaffFields<T extends Record<string, unknown>>(patch: T) {
  const patientPatch = { ...patch };

  delete patientPatch.licenseType;
  delete patientPatch.licenseNumber;
  delete patientPatch.licenseState;
  delete patientPatch.licenseExpiresAt;
  delete patientPatch.npiNumber;

  return patientPatch;
}

export const getMine = query({
  args: {
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const [appUser, settings] = await Promise.all([
      findAppUser(ctx, args.clerkUserId),
      findSettings(ctx, args.clerkUserId),
    ]);

    return {
      appUser,
      settings: settings ?? defaultSettings(args.clerkUserId),
    };
  },
});

export const updateMine = mutation({
  args: {
    clerkUserId: v.string(),
    patch: settingsPatch,
  },
  handler: async (ctx, args) => {
    const appUser = await findAppUser(ctx, args.clerkUserId);
    const role = appUser?.role ?? "patient";
    const isStaff = staffRoles.has(role);
    const sanitizedPatch = isStaff ? args.patch : stripStaffFields(args.patch);
    const fields = changedKeys(sanitizedPatch);

    if (fields.length === 0) {
      return await findSettings(ctx, args.clerkUserId);
    }

    const now = Date.now();
    const existing = await findSettings(ctx, args.clerkUserId);

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...sanitizedPatch,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("userSettings", {
        ...defaultSettings(args.clerkUserId),
        ...sanitizedPatch,
        updatedAt: now,
      });
    }

    await writeAudit(
      ctx,
      args.clerkUserId,
      "settings.updated",
      metadataFor(fields, { role }),
    );

    return await findSettings(ctx, args.clerkUserId);
  },
});

export const requestAccountDeletion = mutation({
  args: {
    clerkUserId: v.string(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const appUser = await findAppUser(ctx, args.clerkUserId);

    if ((appUser?.role ?? "patient") !== "patient") {
      throw new Error("Account deletion requests are currently patient-only.");
    }

    const now = Date.now();
    const existing = await findSettings(ctx, args.clerkUserId);
    const patch = {
      deletionRequestedAt: now,
      deletionReason: args.reason,
      deletionStatus: "pending_retention_review" as const,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("userSettings", {
        ...defaultSettings(args.clerkUserId),
        ...patch,
      });
    }

    await writeAudit(
      ctx,
      args.clerkUserId,
      "account_deletion.requested",
      metadataFor(["deletionRequestedAt", "deletionReason", "deletionStatus"]),
    );

    return await findSettings(ctx, args.clerkUserId);
  },
});

export const exportMine = mutation({
  args: {
    clerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const [appUser, settings] = await Promise.all([
      findAppUser(ctx, args.clerkUserId),
      findSettings(ctx, args.clerkUserId),
    ]);
    const now = Date.now();

    await ctx.db.insert("dataExportRequests", {
      clerkUserId: args.clerkUserId,
      status: "completed",
      requestedAt: now,
      completedAt: now,
      metadata: JSON.stringify({
        format: "json",
        delivery: "browser-download",
      }),
    });

    await writeAudit(
      ctx,
      args.clerkUserId,
      "data_export.downloaded",
      metadataFor(["appUser", "settings"], { format: "json" }),
    );

    return {
      exportedAt: new Date(now).toISOString(),
      format: "json",
      notice:
        "This export includes account and settings data currently tied directly to this login. Clinical record exports must include patient chart data once those records are linked to patient accounts.",
      appUser,
      settings: settings ?? defaultSettings(args.clerkUserId),
    };
  },
});
