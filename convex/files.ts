import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const attachStoredFile = mutation({
  args: {
    storageId: v.id("_storage"),
    ownerType: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("session"),
      v.literal("appointment"),
    ),
    ownerId: v.string(),
    fileKind: v.union(
      v.literal("insurance_card"),
      v.literal("signed_consent"),
      v.literal("treatment_plan"),
      v.literal("mandatory_report"),
      v.literal("session_recording"),
      v.literal("prior_auth_packet"),
      v.literal("credentialing_cv"),
      v.literal("credentialing_license"),
      v.literal("credentialing_malpractice"),
      v.literal("credentialing_w9"),
      v.literal("credentialing_packet"),
      v.literal("other"),
    ),
    displayName: v.string(),
    contentType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("fileAssets", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const getFileUrl = query({
  args: {
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    return await ctx.storage.getUrl(args.storageId);
  },
});
