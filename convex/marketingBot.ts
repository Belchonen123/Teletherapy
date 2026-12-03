import { ConvexError, v } from "convex/values";
import {
  action,
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

type Tone = "calm_professional" | "warm_apologetic" | "brief_neutral";

type GoogleReview = {
  reviewId?: string;
  reviewer?: {
    displayName?: string;
    profilePhotoUrl?: string;
  };
  starRating?: "ONE" | "TWO" | "THREE" | "FOUR" | "FIVE";
  comment?: string;
  createTime?: string;
  updateTime?: string;
  reviewReply?: {
    comment?: string;
    updateTime?: string;
  };
};

function safeClip(input: string | undefined | null, max: number) {
  if (!input) return undefined;
  const t = input.trim();
  if (!t) return undefined;
  return t.length > max ? t.slice(0, max) : t;
}

function computeSentiment(stars: number): "positive" | "neutral" | "negative" {
  if (stars >= 4) return "positive";
  if (stars === 3) return "neutral";
  return "negative";
}

function parseTimeMs(iso: string | undefined) {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : undefined;
}

function starsFromEnum(starRating: GoogleReview["starRating"]) {
  switch (starRating) {
    case "ONE":
      return 1;
    case "TWO":
      return 2;
    case "THREE":
      return 3;
    case "FOUR":
      return 4;
    case "FIVE":
      return 5;
    default:
      return 0;
  }
}

function therapistNameMentions(comment: string | undefined | null) {
  const text = (comment ?? "").trim();
  if (!text) return { contains: false, names: [] as string[] };
  // Placeholder heuristic. Later: link to therapists table + fuzzy match.
  const patterns = ["dr.", "doctor", "therapist", "counselor"];
  const contains = patterns.some((p) => text.toLowerCase().includes(p));
  return { contains, names: [] as string[] };
}

function hipaaSafeResponseTemplate(args: {
  tone: Tone;
  stars: number;
  reviewerName?: string;
}) {
  const firstName = args.reviewerName ? args.reviewerName.split(" ")[0] : null;
  const greet = firstName ? `Hi ${firstName},` : "Hi there,";

  // HIPAA constraint: never confirm someone is a patient, never reference PHI,
  // and never discuss specifics publicly. Always redirect to a private channel.
  if (args.stars <= 2) {
    if (args.tone === "warm_apologetic") {
      return (
        `${greet}\n\n` +
        `Thanks for taking the time to share feedback. We're sorry to hear your experience didn't meet expectations.\n\n` +
        `For privacy reasons, we can't discuss details here, but we'd like to learn more and help. Please contact our office directly.\n\n` +
        `Thank you,\nThe Clinic Team`
      );
    }
    if (args.tone === "brief_neutral") {
      return (
        `${greet}\n\n` +
        `Thank you for your feedback. For privacy reasons we can't discuss specifics here, but we'd like to connect directly. Please contact our office.\n\n` +
        `The Clinic Team`
      );
    }
    return (
      `${greet}\n\n` +
      `Thank you for sharing feedback. We take concerns seriously. For privacy reasons, we can't discuss details here, but we'd appreciate the chance to speak with you directly. Please contact our office at your convenience.\n\n` +
      `The Clinic Team`
    );
  }

  if (args.stars === 3) {
    return (
      `${greet}\n\n` +
      `Thank you for sharing feedback. For privacy reasons we can't discuss specifics here, but we're always looking to improve. If you're open to it, please contact our office so we can learn more.\n\n` +
      `The Clinic Team`
    );
  }

  return `${greet}\n\nThank you for the kind words and for taking the time to leave a review. We really appreciate it.\n\nThe Clinic Team`;
}

function base64BasicAuth(user: string, pass: string) {
  const raw = `${user}:${pass}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const maybeBuffer = (globalThis as any).Buffer as
    | undefined
    | { from: (s: string) => { toString: (e: string) => string } };
  if (maybeBuffer?.from) return maybeBuffer.from(raw).toString("base64");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const btoaFn = (globalThis as any).btoa as undefined | ((s: string) => string);
  if (btoaFn) return btoaFn(raw);
  return null;
}

async function sendSms(to: string, message: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || (!from && !messagingServiceSid)) {
    return { status: "skipped" as const, error: "missing_twilio_env" };
  }

  const basic = base64BasicAuth(sid, token);
  if (!basic) return { status: "failed" as const, error: "base64_unavailable" };

  try {
    const params = new URLSearchParams();
    params.set("To", to);
    params.set("Body", message);
    if (messagingServiceSid) params.set("MessagingServiceSid", messagingServiceSid);
    else if (from) params.set("From", from);

    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      },
    );
    if (!resp.ok) throw new Error(`Twilio SMS failed with ${resp.status}`);
    return { status: "sent" as const };
  } catch (err) {
    return {
      status: "failed" as const,
      error: err instanceof Error ? err.message : "sms_failed",
    };
  }
}

async function sendEmail(args: { to: string; subject: string; text: string }) {
  if (!process.env.RESEND_API_KEY) {
    return { status: "skipped" as const, error: "missing_resend_key" };
  }
  try {
    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from: process.env.MARKETING_FROM_EMAIL ?? "Teletherapy <care@resend.dev>",
      to: args.to,
      subject: args.subject,
      text: args.text,
    });
    return { status: "sent" as const };
  } catch (err) {
    return {
      status: "failed" as const,
      error: err instanceof Error ? err.message : "email_failed",
    };
  }
}

async function googleAccessToken() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new ConvexError("Missing Google OAuth env vars.");
  }

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new ConvexError(
      `Google token exchange failed (${resp.status}): ${text.slice(0, 300)}`,
    );
  }
  const data = (await resp.json()) as { access_token?: string };
  if (!data.access_token) throw new ConvexError("Google token missing access_token.");
  return data.access_token;
}

async function notifyAdminsOfNegativeReview(
  ctx: ActionCtx,
  review: {
    _id: Id<"googleReviews">;
    starRating: number;
    comment?: string;
    reviewerDisplayName?: string;
  },
) {
  const toEnv =
    process.env.MARKETING_ALERT_TO_EMAILS ?? process.env.CLINICAL_ALERT_TO_EMAILS;
  if (!toEnv || !process.env.RESEND_API_KEY) return;
  const to = toEnv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!to.length) return;

  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  const reviewer = review.reviewerDisplayName ?? "Anonymous";
  const comment = safeClip(review.comment, 500) ?? "(No comment)";

  await resend.emails.send({
    from:
      process.env.MARKETING_ALERT_FROM_EMAIL ??
      "Teletherapy <alerts@resend.dev>",
    to,
    subject: `New negative Google review (${review.starRating} stars)`,
    text:
      `A new Google review requires attention.\n\n` +
      `Reviewer: ${reviewer}\n` +
      `Stars: ${review.starRating}\n` +
      `Comment: ${comment}\n\n` +
      `(For privacy, do not reply with any PHI. Use the in-app HIPAA-safe draft templates.)`,
  });

  await ctx.runMutation(internal.marketingBot.internalMarkAlertSent, {
    reviewDocId: review._id,
  });
  await ctx.runMutation(internal.marketingBot.audit, {
    action: "marketing.google_review.alert_sent",
    metadataJson: JSON.stringify({ reviewDocId: String(review._id) }),
  });
}

export const listReviews = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    return await ctx.db
      .query("googleReviews")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
  },
});

export const getReviewById = query({
  args: { reviewDocId: v.id("googleReviews") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.reviewDocId);
  },
});

export const getDraftsForReview = query({
  args: { reviewDocId: v.id("googleReviews") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("reviewResponseDrafts")
      .withIndex("by_review", (q) => q.eq("reviewId", args.reviewDocId))
      .order("desc")
      .take(10);
  },
});

export const markAdminSeen = mutation({
  args: { reviewDocId: v.id("googleReviews") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.reviewDocId);
    if (!row) throw new ConvexError("Review not found.");
    const now = Date.now();
    await ctx.db.patch(args.reviewDocId, { adminSeenAt: now, updatedAt: now });
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: "marketing.google_review.seen",
      resourceType: "googleReview",
      resourceId: String(args.reviewDocId),
      createdAt: now,
    });
    return { ok: true };
  },
});

export const saveDraft = mutation({
  args: {
    reviewDocId: v.id("googleReviews"),
    tone: v.union(
      v.literal("calm_professional"),
      v.literal("warm_apologetic"),
      v.literal("brief_neutral"),
    ),
    draftText: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("reviewResponseDrafts", {
      reviewId: args.reviewDocId,
      platform: "google",
      tone: args.tone,
      draftText: args.draftText.slice(0, 3000),
      generatedBy: "template",
      generatedAt: now,
    });
    return { ok: true };
  },
});

export const draftResponse = mutation({
  args: {
    reviewDocId: v.id("googleReviews"),
    tone: v.union(
      v.literal("calm_professional"),
      v.literal("warm_apologetic"),
      v.literal("brief_neutral"),
    ),
  },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewDocId);
    if (!review) throw new ConvexError("Review not found.");

    const tone = args.tone as Tone;
    const draftText = hipaaSafeResponseTemplate({
      tone,
      stars: review.starRating,
      reviewerName: review.reviewerDisplayName,
    });

    const now = Date.now();
    await ctx.db.insert("reviewResponseDrafts", {
      reviewId: review._id,
      platform: "google",
      tone,
      draftText: draftText.slice(0, 3000),
      generatedBy: "template",
      generatedAt: now,
    });

    return { ok: true, draftText, tone, generatedAt: now };
  },
});

export const syncNow = action({
  args: {},
  handler: async (ctx) => {
    await ctx.runAction(internal.marketingBot.syncGoogleReviews, {});
    return { ok: true };
  },
});

export const seedMockReviews = mutation({
  args: {},
  handler: async (ctx) => {
    if (process.env.NODE_ENV === "production") {
      throw new ConvexError("Mock seeding is disabled in production.");
    }

    const now = Date.now();
    const samples: Array<{
      reviewId: string;
      starRating: number;
      reviewerDisplayName: string;
      comment: string;
    }> = [
      {
        reviewId: `mock-${crypto.randomUUID()}`,
        starRating: 5,
        reviewerDisplayName: "Taylor R",
        comment:
          "Scheduling was smooth and the team was kind. Really appreciated how organized everything felt.",
      },
      {
        reviewId: `mock-${crypto.randomUUID()}`,
        starRating: 4,
        reviewerDisplayName: "Jordan L",
        comment: "Good experience overall. The reminders were helpful and easy.",
      },
      {
        reviewId: `mock-${crypto.randomUUID()}`,
        starRating: 3,
        reviewerDisplayName: "Sam P",
        comment:
          "It was okay. I had some trouble finding the right time slot at first.",
      },
      {
        reviewId: `mock-${crypto.randomUUID()}`,
        starRating: 1,
        reviewerDisplayName: "Anonymous",
        comment:
          "Not happy with the experience. Please reach out to me to resolve this.",
      },
    ];

    for (const s of samples) {
      const existing = await ctx.db
        .query("googleReviews")
        .withIndex("by_platform_review_id", (q) =>
          q.eq("platform", "google").eq("reviewId", s.reviewId),
        )
        .unique();
      if (existing) continue;

      await ctx.db.insert("googleReviews", {
        platform: "google",
        reviewId: s.reviewId,
        starRating: s.starRating,
        sentiment: computeSentiment(s.starRating),
        reviewerDisplayName: s.reviewerDisplayName,
        comment: s.comment,
        createTime: now,
        updateTime: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    return { ok: true };
  },
});

export const enqueueReviewRequestFromFeedback = mutation({
  args: {
    clerkUserId: v.string(),
    patientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("reviewRequests", {
      clerkUserId: args.clerkUserId,
      patientId: args.patientId,
      source: "feedback_survey",
      channel: "sms",
      status: "queued",
      createdAt: now,
      updatedAt: now,
    });
    return { ok: true };
  },
});

export const sendQueuedReviewRequests = internalAction({
  args: {},
  handler: async (ctx) => {
    const link = process.env.GOOGLE_REVIEW_REQUEST_URL;
    if (!link) return;

    const queued = await ctx.runQuery(internal.marketingBot.listQueuedReviewRequests, {});
    for (const req of queued) {
      await ctx.runAction(internal.marketingBot.sendSingleReviewRequest, {
        requestId: req._id,
      });
    }
  },
});

export const internalWeeklySummary = internalAction({
  args: {},
  handler: async (ctx) => {
    const d = new Date();
    if (d.getUTCDay() !== 1) return;

    const toEnv = process.env.MARKETING_SUMMARY_TO_EMAILS;
    if (!toEnv || !process.env.RESEND_API_KEY) return;
    const to = toEnv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!to.length) return;

    const sinceMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recent: Array<{ starRating?: number; comment?: string }> =
      await ctx.runQuery(
      internal.marketingBot.listReviewsSince,
      { sinceMs },
    );
    const count = recent.length;
    const avg = count ? recent.reduce((a, r) => a + (r.starRating ?? 0), 0) / count : 0;
    const negatives = recent.filter((r) => (r.starRating ?? 0) <= 3);

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from:
        process.env.MARKETING_SUMMARY_FROM_EMAIL ??
        "Teletherapy <marketing@resend.dev>",
      to,
      subject: "Weekly review summary",
      text:
        `Reviews received (last 7 days): ${count}\n` +
        `Average rating: ${avg.toFixed(2)}\n` +
        `Negative/neutral (<=3 stars): ${negatives.length}\n\n` +
        `Top items to address:\n` +
        (negatives
          .slice(0, 5)
          .map((r) => `- ${r.starRating} stars: ${(r.comment ?? "").slice(0, 120) || "(No comment)"}`)
          .join("\n") || "- None") +
        "\n\nReminder: Responses must remain HIPAA-compliant (never confirm someone is a patient).",
    });

    await ctx.runMutation(internal.marketingBot.audit, {
      action: "marketing.google_review.weekly_summary_sent",
      metadataJson: JSON.stringify({ count, avg, negatives: negatives.length }),
    });
  },
});

export const audit = internalMutation({
  args: { action: v.string(), metadataJson: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditEvents", {
      actorId: "system",
      action: args.action,
      resourceType: "marketing",
      resourceId: "google",
      metadata: args.metadataJson?.slice(0, 5000),
      createdAt: Date.now(),
    });
  },
});

export const listReviewsSince = internalQuery({
  args: { sinceMs: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("googleReviews")
      .withIndex("by_created_at")
      .order("desc")
      .take(500);
    return rows.filter((r) => (r.createdAt ?? 0) >= args.sinceMs);
  },
});

export const listQueuedReviewRequests = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("reviewRequests")
      .withIndex("by_status", (q) => q.eq("status", "queued"))
      .order("asc")
      .take(10);
  },
});

export const getReviewRequest = internalQuery({
  args: { requestId: v.id("reviewRequests") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.requestId);
  },
});

export const patchReviewRequest = internalMutation({
  args: {
    requestId: v.id("reviewRequests"),
    status: v.union(v.literal("sent"), v.literal("skipped"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.requestId, {
      status: args.status,
      error: args.error?.slice(0, 400),
      sentAt: args.status === "sent" ? now : undefined,
      updatedAt: now,
    });
  },
});

export const getUserSettings = internalQuery({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .unique();
  },
});

export const getUserEmail = internalQuery({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .unique();
    return user?.email ?? null;
  },
});

export const sendSingleReviewRequest = internalAction({
  args: { requestId: v.id("reviewRequests") },
  handler: async (ctx, args) => {
    const row = await ctx.runQuery(internal.marketingBot.getReviewRequest, {
      requestId: args.requestId,
    });
    if (!row) return;

    const link = process.env.GOOGLE_REVIEW_REQUEST_URL;
    if (!link) {
      await ctx.runMutation(internal.marketingBot.patchReviewRequest, {
        requestId: args.requestId,
        status: "skipped",
        error: "missing_google_review_request_url",
      });
      return;
    }

    const message =
      "Thanks again for sharing feedback. If you'd like, you can leave a public review here: " +
      link;

    const settings = await ctx.runQuery(internal.marketingBot.getUserSettings, {
      clerkUserId: row.clerkUserId,
    });
    if (settings?.doNotContact) {
      await ctx.runMutation(internal.marketingBot.patchReviewRequest, {
        requestId: args.requestId,
        status: "skipped",
        error: "do_not_contact",
      });
      return;
    }

    const allowSms = (settings?.notificationSms ?? true) && !!settings?.phone;
    const allowEmail = settings?.notificationEmail ?? true;
    const email = await ctx.runQuery(internal.marketingBot.getUserEmail, {
      clerkUserId: row.clerkUserId,
    });

    let ok = false;
    let lastErr: string | undefined;

    if (allowSms && settings?.phone) {
      const r = await sendSms(settings.phone, message);
      if (r.status === "sent") ok = true;
      else lastErr = r.error;
    }

    if (!ok && allowEmail && email) {
      const r = await sendEmail({
        to: email,
        subject: "Would you leave a quick review?",
        text: message,
      });
      if (r.status === "sent") ok = true;
      else lastErr = r.error;
    }

    await ctx.runMutation(internal.marketingBot.patchReviewRequest, {
      requestId: args.requestId,
      status: ok ? "sent" : "failed",
      error: ok ? undefined : (lastErr ?? "send_failed"),
    });
  },
});

export const internalUpsertSyncState = internalMutation({
  args: {
    key: v.string(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("googleReviewSyncState")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        lastSyncAt: args.lastSyncAt,
        lastError: args.lastError?.slice(0, 400),
        updatedAt: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("googleReviewSyncState", {
      key: args.key,
      lastSyncAt: args.lastSyncAt,
      lastError: args.lastError?.slice(0, 400),
      updatedAt: now,
    });
  },
});

export const internalMarkAlertSent = internalMutation({
  args: { reviewDocId: v.id("googleReviews") },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.reviewDocId, { alertSentAt: now, updatedAt: now });
  },
});

export const getByPlatformReviewId = internalQuery({
  args: { platform: v.literal("google"), reviewId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("googleReviews")
      .withIndex("by_platform_review_id", (q) =>
        q.eq("platform", args.platform).eq("reviewId", args.reviewId),
      )
      .unique();
  },
});

export const insertReview = internalMutation({
  args: { doc: v.any() },
  handler: async (ctx, args) => {
    const doc = args.doc as Omit<Doc<"googleReviews">, "_id" | "_creationTime">;
    return await ctx.db.insert("googleReviews", doc);
  },
});

export const patchReview = internalMutation({
  args: { id: v.id("googleReviews"), patch: v.any() },
  handler: async (ctx, args) => {
    const patch = args.patch as Partial<Doc<"googleReviews">>;
    await ctx.db.patch(args.id, patch);
  },
});

export const syncGoogleReviews = internalAction({
  args: {},
  handler: async (ctx) => {
    const key = "google:default";
    const now = Date.now();

    try {
      const access = await googleAccessToken();
      const accountId = process.env.GOOGLE_BUSINESS_PROFILE_ACCOUNT_ID;
      const locationId = process.env.GOOGLE_BUSINESS_PROFILE_LOCATION_ID;
      if (!accountId || !locationId) {
        throw new ConvexError(
          "Missing Google Business Profile account/location env vars.",
        );
      }

      const url = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews?pageSize=50`;
      const resp = await fetch(url, {
        headers: {
          Authorization: `Bearer ${access}`,
          Accept: "application/json",
        },
      });

      if (!resp.ok) {
        const text = await resp.text();
        throw new ConvexError(
          `Google reviews fetch failed (${resp.status}): ${text.slice(0, 300)}`,
        );
      }

      const data = (await resp.json()) as {
        reviews?: GoogleReview[];
        locationName?: string;
      };
      const reviews = data.reviews ?? [];
      const locationName = data.locationName;

      const newNegative: Array<{
        _id: Id<"googleReviews">;
        starRating: number;
        comment?: string;
        reviewerDisplayName?: string;
      }> = [];

      for (const r of reviews) {
        if (!r.reviewId) continue;
        const stars = starsFromEnum(r.starRating);
        if (!stars) continue;

        const existing = await ctx.runQuery(internal.marketingBot.getByPlatformReviewId, {
          platform: "google",
          reviewId: r.reviewId,
        });

        const { contains, names } = therapistNameMentions(r.comment);
        const patch = {
          platform: "google" as const,
          reviewId: r.reviewId,
          locationName,
          reviewerDisplayName: safeClip(r.reviewer?.displayName, 120),
          reviewerProfilePhotoUrl: safeClip(r.reviewer?.profilePhotoUrl, 500),
          starRating: stars,
          comment: safeClip(r.comment, 4000),
          createTime: parseTimeMs(r.createTime),
          updateTime: parseTimeMs(r.updateTime),
          sentiment: computeSentiment(stars),
          containsTherapistName: contains || undefined,
          mentionedTherapistNames: names.length ? names : undefined,
          ownerReplied: !!r.reviewReply?.comment,
          ownerReplyText: safeClip(r.reviewReply?.comment, 2000),
          ownerReplyUpdatedAt: parseTimeMs(r.reviewReply?.updateTime),
          updatedAt: now,
        };

        if (existing) {
          await ctx.runMutation(internal.marketingBot.patchReview, {
            id: existing._id,
            patch,
          });
        } else {
          const id = await ctx.runMutation(internal.marketingBot.insertReview, {
            doc: { ...patch, createdAt: now },
          });
          if (stars <= 2) {
            newNegative.push({
              _id: id,
              starRating: stars,
              comment: patch.comment,
              reviewerDisplayName: patch.reviewerDisplayName,
            });
          }
        }
      }

      await ctx.runMutation(internal.marketingBot.internalUpsertSyncState, {
        key,
        lastSyncAt: now,
        lastError: undefined,
      });

      for (const r of newNegative) {
        await notifyAdminsOfNegativeReview(ctx, r);
      }

      await ctx.runMutation(internal.marketingBot.audit, {
        action: "marketing.google_review.sync_ok",
        metadataJson: JSON.stringify({
          fetched: reviews.length,
          newNegative: newNegative.length,
        }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown_error";
      await ctx.runMutation(internal.marketingBot.internalUpsertSyncState, {
        key,
        lastSyncAt: now,
        lastError: msg.slice(0, 400),
      });
      await ctx.runMutation(internal.marketingBot.audit, {
        action: "marketing.google_review.sync_failed",
        metadataJson: JSON.stringify({ error: msg }),
      });
    }
  },
});
