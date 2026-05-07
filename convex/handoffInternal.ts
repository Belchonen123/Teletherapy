import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

type ReminderRow = { therapistEmail: string; count: number };

export const remindIncompleteHandoffs = internalAction({
  args: {},
  handler: async (ctx) => {
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) return;

    const rows = (await ctx.runQuery(
      internal.handoffInternalQueries.incompleteHandoffsByTherapist,
      {},
    )) as ReminderRow[];
    if (!rows.length) return;

    for (const row of rows) {
      const count = row.count;
      const text =
        `You have ${count} incomplete session handoff${count === 1 ? "" : "s"} waiting.\n\n` +
        `Please open the staff dashboard and complete: notes + billing.\n`;

      try {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from:
              process.env.CLINICAL_ALERT_FROM_EMAIL ??
              "Teletherapy <onboarding@resend.dev>",
            to: row.therapistEmail,
            subject: "Incomplete session handoffs",
            text,
          }),
        });
      } catch {
        // Avoid PHI in logs.
      }
    }

    await ctx.runMutation(internal.handoffInternalMutations._auditReminderRun, {
      ranAt: Date.now(),
      rows: rows.length,
    });
  },
});
