import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Daily recording retention cleanup.
crons.daily("recording-retention-cleanup", { hourUTC: 7, minuteUTC: 0 }, internal.recordings.cleanupExpiredRecordings);

// Daily reminder: incomplete session handoffs.
crons.daily("handoff-incomplete-reminders", { hourUTC: 14, minuteUTC: 0 }, internal.handoffInternal.remindIncompleteHandoffs);

export default crons;
