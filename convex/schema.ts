import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  auditEvents: defineTable({
    actorId: v.string(),
    action: v.string(),
    resourceType: v.string(),
    resourceId: v.string(),
    createdAt: v.number(),
  }).index("by_resource", ["resourceType", "resourceId"]),
});
