import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Daily recording retention cleanup.
crons.daily(
  "recording-retention-cleanup",
  { hourUTC: 7, minuteUTC: 0 },
  internal.recordings.cleanupExpiredRecordings,
);

// Daily reminder: incomplete session handoffs.
crons.daily(
  "handoff-incomplete-reminders",
  { hourUTC: 14, minuteUTC: 0 },
  internal.handoffInternal.remindIncompleteHandoffs,
);

// Daily reminder: treatment plans due for 90-day review.
crons.daily(
  "treatment-plan-review-due",
  { hourUTC: 13, minuteUTC: 0 },
  internal.treatmentPlans.internalPingReviewTasks,
);

// Daily reminder: incomplete homework.
crons.daily(
  "homework-reminders",
  { hourUTC: 16, minuteUTC: 0 },
  internal.homeworkInternal.sendDueHomeworkReminders,
);

// Weekly-ish (captured daily; downstream reporting can use the latest snapshot).
// We keep this on a daily schedule because Convex cron helpers are day/time based here.
crons.daily(
  "billing-scrub-weekly-impact",
  { hourUTC: 12, minuteUTC: 30 },
  internal.billingBot.internalCaptureWeeklyReport,
  {},
);

// Daily credentialing deadline monitoring + escalation reminders.
crons.daily(
  "credentialing-deadline-monitor",
  { hourUTC: 11, minuteUTC: 30 },
  internal.credentialing.internalDailyDeadlineCheck,
  {},
);

// Daily re-engagement outreach for lapsed patients with active treatment plans.
crons.daily(
  "reengagement-daily",
  { hourUTC: 15, minuteUTC: 0 },
  internal.reengagement.internalDailyReengagement,
  {},
);

// Daily follow-up for prior auth packets with no response after 7 days.
crons.daily(
  "prior-auth-followup",
  { hourUTC: 15, minuteUTC: 30 },
  internal.authorizationBot.internalFollowUpNoResponse,
  {},
);

// Daily outcomes: assign monthly PHQ-9/GAD-7 when due and send reminders for incomplete assignments.
crons.daily(
  "outcomes-assign",
  { hourUTC: 13, minuteUTC: 30 },
  internal.outcomesBot.internalRunDaily,
  {},
);
crons.daily(
  "outcomes-reminders",
  { hourUTC: 17, minuteUTC: 0 },
  internal.outcomesBot.internalSendReminders,
  {},
);

// Marketing crons are defined in convex/marketingBot.ts.
// Note: if you add new cron targets, ensure the referenced internal functions exist
// before pushing. Convex will reject deploys with missing function references.

crons.daily(
  "marketing-google-reviews-sync",
  { hourUTC: 12, minuteUTC: 0 },
  internal.marketingBot.syncGoogleReviews,
  {},
);
crons.daily(
  "marketing-weekly-review-summary",
  { hourUTC: 12, minuteUTC: 15 },
  internal.marketingBot.internalWeeklySummary,
  {},
);
crons.daily(
  "marketing-send-review-requests",
  { hourUTC: 18, minuteUTC: 0 },
  internal.marketingBot.sendQueuedReviewRequests,
  {},
);

export default crons;
