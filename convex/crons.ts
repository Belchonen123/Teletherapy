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

export default crons;
