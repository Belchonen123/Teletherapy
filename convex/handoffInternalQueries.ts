import { internalQuery } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const incompleteHandoffsByTherapist = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const since = now - 3 * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_status", (q) => q.eq("status", "in_progress"))
      .filter((q) => q.gte(q.field("updatedAt"), since))
      .collect();

    if (!rows.length) return [];

    const counts = new Map<Id<"therapists">, number>();
    for (const r of rows) {
      counts.set(r.therapistId, (counts.get(r.therapistId) ?? 0) + 1);
    }

    const therapistIds = Array.from(counts.keys());
    const therapists = await Promise.all(
      therapistIds.map(async (id) => ({ id, doc: await ctx.db.get(id) })),
    );

    const out: Array<{ therapistEmail: string; count: number }> = [];
    for (const t of therapists) {
      const email = t.doc?.email;
      if (!email) continue;
      const count = counts.get(t.id) ?? 0;
      if (count) out.push({ therapistEmail: email, count });
    }

    out.sort((a, b) => b.count - a.count);
    return out.slice(0, 50);
  },
});
