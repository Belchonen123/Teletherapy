import { ConvexError } from "convex/values";
import { type Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { v } from "convex/values";

const staffRoles = new Set(["therapist", "supervisor", "admin"]);

type TherapistDraft = {
  shortBio?: string;
  bio?: string;
  treatmentApproach?: string;
  credentials?: string;
  specialties?: string[];
  modalities?: string[];
  languages?: string[];
  acceptedInsurance?: string[];
  videoIntroductionUrl?: string;
  availabilityMode?: string;
  acceptingNewPatients?: boolean;
};

type TherapistFilter = {
  searchText: string;
  specialties: string[];
  languages: string[];
  acceptedInsurance: string[];
  gender: string;
  availability: string;
};

type TherapistDirectoryItem = {
  _id: Id<"therapists">;
  displayName: string;
  shortBio: string;
  treatmentApproach?: string;
  credentials?: string;
  specialties: string[];
  modalities: string[];
  languages: string[];
  acceptedInsurance: string[];
  licenseStates: string[];
  availabilityMode: string;
  acceptingNewPatients: boolean;
  bio: string;
  videoIntroductionUrl?: string;
  photoUrl: string | null;
  pendingBioStatus: string;
};

function normalizeText(value: string | undefined) {
  return (value ?? "").trim().toLowerCase();
}

function normalizeTherapistDraft(args: TherapistDraft) {
  return {
    shortBio: args.shortBio?.trim(),
    bio: args.bio?.trim(),
    treatmentApproach: args.treatmentApproach?.trim(),
    credentials: args.credentials?.trim(),
    specialties: args.specialties
      ?.map((value) => value.trim())
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index),
    modalities: args.modalities
      ?.map((value) => value.trim())
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index),
    languages: args.languages
      ?.map((value) => value.trim())
      ?.filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index),
    acceptedInsurance: args.acceptedInsurance
      ?.map((value) => value.trim())
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index),
    videoIntroductionUrl: args.videoIntroductionUrl?.trim() || undefined,
    availabilityMode: args.availabilityMode?.trim() || undefined,
    acceptingNewPatients: args.acceptingNewPatients,
  };
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function getTherapistForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const appUser = await getAppUser(ctx, clerkUserId);

  if (!appUser || appUser.deletedAt) {
    return null;
  }

  if (appUser.role === "patient") {
    return null;
  }

  const therapistByEmail = appUser.email
    ? await ctx.db
        .query("therapists")
        .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
        .unique()
    : null;

  if (therapistByEmail) {
    return {
      role: appUser.role,
      user: appUser,
      therapistId: therapistByEmail._id,
    };
  }

  const therapistByClerkUser = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  return {
    role: appUser.role,
    user: appUser,
    therapistId: therapistByClerkUser?._id ?? null,
  };
}

function normalizePendingStatus(status?: string) {
  return status === "pending" || status === "approved" || status === "rejected"
    ? status
    : "none";
}

function fuzzyScore(haystack: string[], needle: string) {
  if (!needle.trim()) {
    return 0;
  }

  const tokens = normalizeText(needle).split(/\s+/).filter(Boolean);
  if (!tokens.length) {
    return 0;
  }

  const source = haystack.join(" ").toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (source.includes(token)) {
      score += 10;
      if (token.length >= 4) {
        score += 4;
      }
    }
  }

  return score;
}

function makeDefaultSet(value?: string[]) {
  return value ? [...new Set(value)] : [];
}

async function getPhotoUrl(ctx: QueryCtx, photoAssetId?: Id<"fileAssets">) {
  if (!photoAssetId) {
    return null;
  }

  const fileAsset = await ctx.db.get(photoAssetId);
  if (!fileAsset?.storageId) {
    return null;
  }

  return await ctx.storage.getUrl(fileAsset.storageId);
}

function toUniqueSorted(values: string[]) {
  return Array.from(new Set(values))
    .map((value) => value.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "therapist",
    resourceId: targetId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

export const listForDirectory = query({
  args: {
    searchText: v.optional(v.string()),
    specialties: v.optional(v.array(v.string())),
    languages: v.optional(v.array(v.string())),
    acceptedInsurance: v.optional(v.array(v.string())),
    gender: v.optional(v.string()),
    availability: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const filter: TherapistFilter = {
      searchText: args.searchText ?? "",
      specialties: makeDefaultSet((args.specialties ?? []).map(normalizeText)),
      languages: makeDefaultSet((args.languages ?? []).map(normalizeText)),
      acceptedInsurance: makeDefaultSet(
        (args.acceptedInsurance ?? []).map(normalizeText),
      ),
      gender: normalizeText(args.gender),
      availability: normalizeText(args.availability),
    };

    const limit = Math.min(60, Math.max(1, args.limit ?? 24));

    const therapists = await ctx.db
      .query("therapists")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();

    const filtered = therapists
      .map((therapist) => {
        const specialties = makeDefaultSet(therapist.specialties ?? []);
        const languages = makeDefaultSet(therapist.languages ?? []);
        const acceptedInsurance = makeDefaultSet(
          therapist.acceptedInsurance ?? [],
        );
        const score = fuzzyScore(
          [
            therapist.displayName,
            therapist.bio ?? "",
            therapist.treatmentApproach ?? "",
            ...specialties,
            ...languages,
          ],
          filter.searchText,
        );
        const matchesSearch =
          filter.searchText.trim().length === 0 || score > 0;

        const matchesSpecialty =
          filter.specialties.length === 0 ||
          filter.specialties.some((specialty) =>
            specialties.some((value) =>
              normalizeText(value).includes(specialty),
            ),
          );

        const matchesLanguage =
          filter.languages.length === 0 ||
          filter.languages.some((language) =>
            languages.some((value) => normalizeText(value).includes(language)),
          );

        const matchesInsurance =
          filter.acceptedInsurance.length === 0 ||
          filter.acceptedInsurance.some((item) =>
            acceptedInsurance.some((value) =>
              normalizeText(value).includes(item),
            ),
          );

        const matchesGender =
          !filter.gender || normalizeText(therapist.gender) === filter.gender;

        const matchesAvailability =
          !filter.availability ||
          normalizeText(therapist.availabilityMode ?? "standard") ===
            filter.availability;

        if (
          !matchesSearch ||
          !matchesSpecialty ||
          !matchesLanguage ||
          !matchesInsurance ||
          !matchesGender ||
          !matchesAvailability
        ) {
          return null;
        }

        return { therapist, score };
      })
      .filter(
        (
          entry,
        ): entry is { therapist: (typeof therapists)[number]; score: number } =>
          entry !== null,
      )
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.therapist.displayName.localeCompare(b.therapist.displayName);
      })
      .slice(0, limit);

    const results = await Promise.all(
      filtered.map(async ({ therapist }) => ({
        _id: therapist._id,
        displayName: therapist.displayName,
        shortBio: therapist.shortBio ?? "",
        treatmentApproach: therapist.treatmentApproach ?? "",
        credentials: therapist.credentials ?? "",
        specialties: therapist.specialties ?? [],
        modalities: therapist.modalities ?? [],
        languages: therapist.languages ?? [],
        acceptedInsurance: therapist.acceptedInsurance ?? [],
        licenseStates: therapist.licenseStates ?? [],
        availabilityMode: therapist.availabilityMode ?? "",
        acceptingNewPatients: therapist.acceptingNewPatients ?? false,
        bio: therapist.bio ?? "",
        videoIntroductionUrl: therapist.videoIntroductionUrl,
        photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
        pendingBioStatus: normalizePendingStatus(therapist.pendingBioStatus),
      })),
    );

    return results as TherapistDirectoryItem[];
  },
});

// Internal helper for system automation (credentialing reminders, packets, etc.)
export const getByIdInternal = query({
  args: { therapistId: v.id("therapists") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.therapistId);
  },
});

export const listForManagement = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);

    if (!actor?.user) {
      return [];
    }

    if (actor.role === "admin") {
      const therapists = await ctx.db.query("therapists").collect();
      const sorted = therapists.sort((a, b) =>
        a.displayName.localeCompare(b.displayName),
      );

      return Promise.all(
        sorted.map(async (therapist) => ({
          _id: therapist._id,
          displayName: therapist.displayName,
          email: therapist.email,
          status: therapist.status,
          specialties: therapist.specialties ?? [],
          modalities: therapist.modalities ?? [],
          languages: therapist.languages ?? [],
          acceptedInsurance: therapist.acceptedInsurance ?? [],
          gender: therapist.gender ?? "",
          availabilityMode: therapist.availabilityMode ?? "",
          acceptingNewPatients: therapist.acceptingNewPatients ?? false,
          shortBio: therapist.shortBio ?? "",
          photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
          pendingBioStatus: normalizePendingStatus(therapist.pendingBioStatus),
          pendingBioSubmittedAt: therapist.pendingBio?.submittedAt,
          licenseType: therapist.licenseType ?? "",
          licenseNumber: therapist.licenseNumber ?? "",
          npiNumber: therapist.npiNumber ?? "",
          licenseExpiration: therapist.licenseExpiration ?? "",
          medicaidEnrollmentStatus:
            therapist.medicaidEnrollmentStatus ?? "unknown",
          licenseStates: therapist.licenseStates ?? [],
        })),
      );
    }

    if (!actor.therapistId) {
      return [];
    }

    const therapist = await ctx.db.get(actor.therapistId);
    if (!therapist) {
      return [];
    }

    return [
      {
        _id: therapist._id,
        displayName: therapist.displayName,
        email: therapist.email,
        status: therapist.status,
        specialties: therapist.specialties ?? [],
        modalities: therapist.modalities ?? [],
        languages: therapist.languages ?? [],
        acceptedInsurance: therapist.acceptedInsurance ?? [],
        gender: therapist.gender ?? "",
        availabilityMode: therapist.availabilityMode ?? "",
        acceptingNewPatients: therapist.acceptingNewPatients ?? false,
        shortBio: therapist.shortBio ?? "",
        photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
        pendingBioStatus: normalizePendingStatus(therapist.pendingBioStatus),
        pendingBioSubmittedAt: therapist.pendingBio?.submittedAt,
        licenseType: therapist.licenseType ?? "",
        licenseNumber: therapist.licenseNumber ?? "",
        npiNumber: therapist.npiNumber ?? "",
        licenseExpiration: therapist.licenseExpiration ?? "",
        medicaidEnrollmentStatus:
          therapist.medicaidEnrollmentStatus ?? "unknown",
        licenseStates: therapist.licenseStates ?? [],
      },
    ];
  },
});

export const directoryFilterValues = query({
  args: {
    status: v.optional(v.union(v.literal("active"), v.literal("inactive"))),
  },
  handler: async (ctx, args) => {
    const targetStatus = args.status ?? "active";
    const therapists = await ctx.db
      .query("therapists")
      .withIndex("by_status", (q) => q.eq("status", targetStatus))
      .collect();

    return {
      specialties: toUniqueSorted(
        therapists.flatMap((item) => item.specialties ?? []),
      ),
      languages: toUniqueSorted(
        therapists.flatMap((item) => item.languages ?? []),
      ),
      acceptedInsurance: toUniqueSorted(
        therapists.flatMap((item) => item.acceptedInsurance ?? []),
      ),
      genders: toUniqueSorted(
        therapists
          .map((item) => item.gender)
          .filter((item): item is string => Boolean(item)),
      ),
      availabilityModes: toUniqueSorted(
        therapists
          .map((item) => item.availabilityMode)
          .filter((item): item is string => Boolean(item)),
      ),
    };
  },
});

export const getPublicProfile = query({
  args: {
    therapistId: v.id("therapists"),
  },
  handler: async (ctx, args) => {
    const therapist = await ctx.db.get(args.therapistId);

    if (!therapist || therapist.status !== "active") {
      return null;
    }

    return {
      _id: therapist._id,
      displayName: therapist.displayName,
      shortBio: therapist.shortBio ?? "",
      bio: therapist.bio ?? "",
      treatmentApproach: therapist.treatmentApproach ?? "",
      credentials: therapist.credentials ?? "",
      specialties: therapist.specialties ?? [],
      modalities: therapist.modalities ?? [],
      languages: therapist.languages ?? [],
      acceptedInsurance: therapist.acceptedInsurance ?? [],
      licenseType: therapist.licenseType ?? "",
      licenseNumber: therapist.licenseNumber ?? "",
      npiNumber: therapist.npiNumber ?? "",
      licenseExpiration: therapist.licenseExpiration ?? "",
      medicaidEnrollmentStatus: therapist.medicaidEnrollmentStatus ?? "unknown",
      licenseStates: therapist.licenseStates ?? [],
      videoIntroductionUrl: therapist.videoIntroductionUrl,
      availabilityMode: therapist.availabilityMode ?? "",
      acceptingNewPatients: therapist.acceptingNewPatients ?? false,
      photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
      timezone: therapist.timezone ?? "America/New_York",
      bufferMinutes: therapist.bufferMinutes ?? 15,
      status: therapist.status,
    };
  },
});

export const getContactForBooking = query({
  args: {
    therapistId: v.id("therapists"),
  },
  handler: async (ctx, args) => {
    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || therapist.status !== "active") {
      return null;
    }

    return {
      therapistId: therapist._id,
      displayName: therapist.displayName,
      email: therapist.email,
    };
  },
});

export const getProfileForActor = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);

    if (!actor?.user) {
      return null;
    }

    const therapistId =
      args.therapistId ?? (actor.role === "admin" ? null : actor.therapistId);

    if (!therapistId) {
      return null;
    }

    const therapist = await ctx.db.get(therapistId);
    if (!therapist) {
      return null;
    }

    if (actor.role !== "admin") {
      if (
        !therapist.clerkUserId ||
        therapist.clerkUserId !== args.actorClerkUserId
      ) {
        return null;
      }
    }

    return {
      ...therapist,
      photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
    };
  },
});

export const getProfileByIdForDirectory = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user) {
      return null;
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist) {
      return null;
    }

    if (actor.role === "admin") {
      return {
        ...therapist,
        photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
      };
    }

    if (
      !therapist.clerkUserId ||
      therapist.clerkUserId !== args.actorClerkUserId
    ) {
      return null;
    }

    return {
      ...therapist,
      photoUrl: await getPhotoUrl(ctx, therapist.photoAssetId),
    };
  },
});

export const listPendingBioChanges = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user || actor.role !== "admin") {
      return [];
    }

    const pending = await ctx.db
      .query("therapists")
      .filter((q) => q.eq(q.field("pendingBioStatus"), "pending"))
      .collect();

    return pending.map((therapist) => ({
      _id: therapist._id,
      displayName: therapist.displayName,
      email: therapist.email,
      pendingBio: therapist.pendingBio ?? null,
      pendingBioStatus: normalizePendingStatus(therapist.pendingBioStatus),
      pendingBioSubmittedAt: therapist.pendingBio?.submittedAt,
      pendingBioSubmittedBy: therapist.pendingBio?.submittedByClerkUserId,
    }));
  },
});

export const submitBioDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    shortBio: v.optional(v.string()),
    bio: v.optional(v.string()),
    treatmentApproach: v.optional(v.string()),
    credentials: v.optional(v.string()),
    specialties: v.optional(v.array(v.string())),
    modalities: v.optional(v.array(v.string())),
    languages: v.optional(v.array(v.string())),
    acceptedInsurance: v.optional(v.array(v.string())),
    videoIntroductionUrl: v.optional(v.string()),
    availabilityMode: v.optional(v.string()),
    acceptingNewPatients: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user) {
      throw new ConvexError(
        "Only authenticated users can submit therapist profiles.",
      );
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist) {
      throw new ConvexError("Therapist not found.");
    }

    const payload = normalizeTherapistDraft(args);
    const now = Date.now();

    if (actor.role === "admin") {
      await ctx.db.patch(args.therapistId, {
        ...payload,
        pendingBio: undefined,
        pendingBioStatus: "approved",
        pendingBioReviewedBy: args.actorClerkUserId,
        pendingBioReviewedAt: now,
        updatedAt: now,
      });

      await audit(
        ctx,
        args.actorClerkUserId,
        "therapist_profile.updated",
        args.therapistId,
        {
          actorRole: actor.role,
          source: "admin_direct",
        },
      );
      return;
    }

    if (!staffRoles.has(actor.role)) {
      throw new ConvexError("Only staff can update therapist profiles.");
    }

    if (
      !therapist.clerkUserId ||
      therapist.clerkUserId !== args.actorClerkUserId
    ) {
      throw new ConvexError("You can only update your own therapist profile.");
    }

    await ctx.db.patch(args.therapistId, {
      pendingBio: {
        ...payload,
        submittedByClerkUserId: args.actorClerkUserId,
        submittedAt: now,
      },
      pendingBioStatus: "pending",
      pendingBioReviewNotes: undefined,
      pendingBioReviewedBy: undefined,
      pendingBioReviewedAt: undefined,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "therapist_profile.pending_update",
      args.therapistId,
      {
        actorRole: actor.role,
        pendingFields: Object.entries(payload).filter(([, value]) => {
          if (Array.isArray(value)) {
            return value.length > 0;
          }
          return typeof value === "string"
            ? value.trim().length > 0
            : value === true || value === false;
        }).length,
      },
    );
  },
});

export const approveOrRejectBioDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    action: v.union(v.literal("approve"), v.literal("reject")),
    reviewNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user || actor.role !== "admin") {
      throw new ConvexError(
        "Only admins can review therapist profile changes.",
      );
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist || !therapist.pendingBio) {
      throw new ConvexError("No pending change to review.");
    }

    const now = Date.now();

    if (args.action === "approve") {
      await ctx.db.patch(args.therapistId, {
        shortBio: therapist.pendingBio.shortBio,
        bio: therapist.pendingBio.bio,
        treatmentApproach: therapist.pendingBio.treatmentApproach,
        credentials: therapist.pendingBio.credentials,
        specialties: therapist.pendingBio.specialties ?? therapist.specialties,
        modalities: therapist.pendingBio.modalities ?? therapist.modalities,
        languages: therapist.pendingBio.languages ?? therapist.languages,
        acceptedInsurance:
          therapist.pendingBio.acceptedInsurance ?? therapist.acceptedInsurance,
        videoIntroductionUrl: therapist.pendingBio.videoIntroductionUrl,
        availabilityMode: therapist.pendingBio.availabilityMode,
        acceptingNewPatients: therapist.pendingBio.acceptingNewPatients,
        pendingBio: undefined,
        pendingBioStatus: "approved",
        pendingBioReviewNotes: args.reviewNotes?.trim(),
        pendingBioReviewedBy: args.actorClerkUserId,
        pendingBioReviewedAt: now,
        updatedAt: now,
      });

      await audit(
        ctx,
        args.actorClerkUserId,
        "therapist_profile.approved",
        args.therapistId,
        {
          pendingStatus: therapist.pendingBioStatus,
        },
      );
      return;
    }

    await ctx.db.patch(args.therapistId, {
      pendingBioStatus: "rejected",
      pendingBioReviewNotes: args.reviewNotes?.trim(),
      pendingBioReviewedBy: args.actorClerkUserId,
      pendingBioReviewedAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "therapist_profile.rejected",
      args.therapistId,
      {
        pendingStatus: therapist.pendingBioStatus,
      },
    );
  },
});

export const updateAdminComplianceFields = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    licenseType: v.optional(v.string()),
    licenseNumber: v.optional(v.string()),
    npiNumber: v.optional(v.string()),
    licenseExpiration: v.optional(v.string()),
    medicaidEnrollmentStatus: v.optional(
      v.union(
        v.literal("enrolled"),
        v.literal("pending"),
        v.literal("not_enrolled"),
        v.literal("unknown"),
      ),
    ),
    licenseStates: v.optional(v.array(v.string())),
    specialties: v.optional(v.array(v.string())),
    modalities: v.optional(v.array(v.string())),
    acceptedInsurance: v.optional(v.array(v.string())),
    videoIntroductionUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user || actor.role !== "admin") {
      throw new ConvexError(
        "Only admins can update therapist compliance fields.",
      );
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist) {
      throw new ConvexError("Therapist not found.");
    }

    const now = Date.now();
    await ctx.db.patch(args.therapistId, {
      licenseType: args.licenseType?.trim() ?? therapist.licenseType,
      licenseNumber: args.licenseNumber ?? therapist.licenseNumber,
      npiNumber: args.npiNumber ?? therapist.npiNumber,
      licenseExpiration: args.licenseExpiration ?? therapist.licenseExpiration,
      medicaidEnrollmentStatus:
        args.medicaidEnrollmentStatus ?? therapist.medicaidEnrollmentStatus,
      licenseStates: args.licenseStates
        ? args.licenseStates.map((value) => value.trim()).filter(Boolean)
        : therapist.licenseStates,
      specialties: args.specialties
        ? args.specialties.map((value) => value.trim()).filter(Boolean)
        : therapist.specialties,
      modalities: args.modalities
        ? args.modalities.map((value) => value.trim()).filter(Boolean)
        : therapist.modalities,
      acceptedInsurance: args.acceptedInsurance
        ? args.acceptedInsurance.map((value) => value.trim()).filter(Boolean)
        : therapist.acceptedInsurance,
      videoIntroductionUrl:
        args.videoIntroductionUrl ?? therapist.videoIntroductionUrl,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "therapist_profile.admin_updated",
      args.therapistId,
      {
        licenseType: args.licenseType,
        licenseNumber: args.licenseNumber,
        npiNumber: args.npiNumber,
        medicaidEnrollmentStatus: args.medicaidEnrollmentStatus,
      },
    );
  },
});

export const createTherapistProfile = mutation({
  args: {
    actorClerkUserId: v.string(),
    displayName: v.string(),
    email: v.string(),
    shortBio: v.optional(v.string()),
    bio: v.optional(v.string()),
    credentials: v.optional(v.string()),
    treatmentApproach: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);

    if (!actor || actor.deletedAt) {
      throw new ConvexError("Authentication required.");
    }

    const displayName = args.displayName.trim();
    const email = args.email.trim().toLowerCase();

    const isAdminOrSupervisor =
      actor.role === "admin" || actor.role === "supervisor";
    const isSelfCreate =
      typeof actor.email === "string" &&
      actor.email.trim().toLowerCase() === email;

    if (!isAdminOrSupervisor && !isSelfCreate) {
      throw new ConvexError(
        "Only supervisors or admins can add therapists for others. To create your own profile, use your own email.",
      );
    }

    if (!displayName) {
      throw new ConvexError("Display name is required.");
    }

    if (!email || !email.includes("@")) {
      throw new ConvexError("A valid email is required.");
    }

    const existing = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (existing) {
      // Self-create against an existing row by the same email: ensure the
      // therapist row is linked to this Clerk user and elevate the user's
      // appUsers.role so downstream staff queries work.
      if (isSelfCreate) {
        const now = Date.now();
        const patch: Record<string, unknown> = { updatedAt: now };
        if (!existing.clerkUserId) {
          patch.clerkUserId = args.actorClerkUserId;
        }
        if (Object.keys(patch).length > 1) {
          await ctx.db.patch(existing._id, patch);
        }
        if (actor.role !== "therapist") {
          await ctx.db.patch(actor._id, {
            role: "therapist",
            mfaRequired: true,
            updatedAt: now,
          });
        }
      }
      return { therapistId: existing._id, created: false as const };
    }

    const now = Date.now();
    const therapistId = await ctx.db.insert("therapists", {
      displayName,
      email,
      shortBio: args.shortBio?.trim() || undefined,
      bio: args.bio?.trim() || undefined,
      credentials: args.credentials?.trim() || undefined,
      treatmentApproach: args.treatmentApproach?.trim() || undefined,
      clerkUserId: isSelfCreate ? args.actorClerkUserId : undefined,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });

    // Self-create: also elevate the user's appUsers.role to "therapist" so
    // downstream queries (availability, schedule, etc.) recognize them as
    // staff. Without this the row exists but listForTherapist returns null.
    if (isSelfCreate && actor.role !== "therapist") {
      await ctx.db.patch(actor._id, {
        role: "therapist",
        mfaRequired: true,
        updatedAt: now,
      });
    }

    await audit(ctx, args.actorClerkUserId, "therapist.created", therapistId, {
      email,
      displayName,
    });

    return { therapistId, created: true as const };
  },
});

export const setProfilePhotoAsset = mutation({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.id("therapists"),
    photoAssetId: v.id("fileAssets"),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user) {
      throw new ConvexError("Authentication required.");
    }

    const therapist = await ctx.db.get(args.therapistId);
    if (!therapist) {
      throw new ConvexError("Therapist not found.");
    }

    const isOwner =
      actor.role !== "admin" &&
      Boolean(
        therapist.clerkUserId &&
        therapist.clerkUserId === args.actorClerkUserId,
      );
    if (actor.role !== "admin" && !isOwner) {
      throw new ConvexError("Not authorized to update this photo.");
    }

    await ctx.db.patch(args.therapistId, {
      photoAssetId: args.photoAssetId,
      updatedAt: Date.now(),
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "therapist_profile.photo_updated",
      args.therapistId,
      {
        source: actor.role,
      },
    );
  },
});

export const seedTherapistDirectory = mutation({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getTherapistForActor(ctx, args.actorClerkUserId);
    if (!actor?.user || actor.role !== "admin") {
      throw new ConvexError("Only admins can seed therapist samples.");
    }

    const now = Date.now();
    const existing = await ctx.db.query("therapists").collect();
    const existingNames = new Set(
      existing.map((row) => row.displayName.toLowerCase()),
    );

    const sampleTherapists: Array<{
      displayName: string;
      email: string;
      shortBio: string;
      bio: string;
      treatmentApproach: string;
      credentials: string;
      licenseType: string;
      licenseNumber: string;
      npiNumber: string;
      licenseExpiration: string;
      medicaidEnrollmentStatus:
        | "enrolled"
        | "pending"
        | "not_enrolled"
        | "unknown";
      licenseStates: string[];
      specialties: string[];
      modalities: string[];
      languages: string[];
      acceptedInsurance: string[];
      availabilityMode: string;
      acceptingNewPatients: boolean;
    }> = [
      {
        displayName: "Ava Monroe",
        email: "ava.monroe@exampleclinic.com",
        shortBio: "Trauma-informed CBT specialist for adults.",
        bio: "Dr. Ava Monroe is a licensed clinical social worker focused on anxiety, trauma, and relationship dynamics for adults and teens transitioning to college.",
        treatmentApproach:
          "Integrated CBT + DBT skills, psychoeducation, and graded exposure.",
        credentials: "LCSW, LADC, Licensed in CA",
        licenseType: "LCSW",
        licenseNumber: "LCSW-CA-77101",
        npiNumber: "1456678832",
        licenseExpiration: "2026-06-30",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["CA", "NV"],
        specialties: ["Anxiety", "Trauma", "Grief", "CBT"],
        modalities: ["Telehealth", "In-person"],
        languages: ["English", "Spanish"],
        acceptedInsurance: ["Medicaid", "UnitedHealthcare", "Aetna"],
        availabilityMode: "Weekdays",
        acceptingNewPatients: true,
      },
      {
        displayName: "Malik Johnson",
        email: "malik.johnson@exampleclinic.com",
        shortBio:
          "Specialist in attachment-informed therapy for adults with depression.",
        bio: "Malik combines CBT with mindfulness-based acceptance approaches for depression, stress, and burnout recovery.",
        treatmentApproach: "CBT and interpersonal work for life transitions.",
        credentials: "LPC, EMDR-Trained",
        licenseType: "LPC",
        licenseNumber: "LPC-MA-33421",
        npiNumber: "1098432210",
        licenseExpiration: "2025-12-31",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["MA", "RI"],
        specialties: ["Depression", "Life transitions", "DBT"],
        modalities: ["Video", "Telehealth", "CBT"],
        languages: ["English"],
        acceptedInsurance: ["Medicaid", "BCBS", "Humana"],
        availabilityMode: "Afternoons",
        acceptingNewPatients: true,
      },
      {
        displayName: "Priya Das",
        email: "priya.das@exampleclinic.com",
        shortBio: "EMDR clinician supporting trauma recovery and panic cycles.",
        bio: "Priya works with adults and young adults navigating trauma responses, panic disorder, and relationship stress.",
        treatmentApproach:
          "Phase-based EMDR and grounding protocols with between-session practice.",
        credentials: "LADC, EMDRIA Certified",
        licenseType: "LADC",
        licenseNumber: "LADC-NY-99817",
        npiNumber: "1122993345",
        licenseExpiration: "2027-04-15",
        medicaidEnrollmentStatus: "pending",
        licenseStates: ["NY"],
        specialties: ["Trauma", "Panic", "EMDR"],
        modalities: ["Telehealth", "EMDR"],
        languages: ["English", "Hindi"],
        acceptedInsurance: ["Medicaid", "Molina", "Optum"],
        availabilityMode: "Evenings",
        acceptingNewPatients: true,
      },
      {
        displayName: "Carlos Rivera",
        email: "carlos.rivera@exampleclinic.com",
        shortBio:
          "Focuses on anger management and behavioral planning for families.",
        bio: "Carlos supports high-stress families and individual clients through structured behavioral techniques.",
        treatmentApproach:
          "Solution-focused therapy and behavior activation with in-session practice.",
        credentials: "LPC, Family Therapy Fellow",
        licenseType: "LPC",
        licenseNumber: "LPC-TX-44210",
        npiNumber: "1200998899",
        licenseExpiration: "2026-11-20",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["TX"],
        specialties: [
          "Family therapy",
          "Anger management",
          "Behavioral activation",
        ],
        modalities: ["Telehealth", "Group", "DBT"],
        languages: ["English", "Spanish"],
        acceptedInsurance: ["Medicaid", "UnitedHealthcare", "Cigna"],
        availabilityMode: "Mornings",
        acceptingNewPatients: true,
      },
      {
        displayName: "Maya Patel",
        email: "maya.patel@exampleclinic.com",
        shortBio: "Adolescent therapist using trauma-sensitive CBT methods.",
        bio: "Maya supports teenagers and families with social anxiety, bullying recovery, and school stress.",
        treatmentApproach:
          "Adolescent CBT, play-informed check-ins for younger teens, caregiver sessions.",
        credentials: "LMFT, Youth Focused",
        licenseType: "LMFT",
        licenseNumber: "LMFT-IL-77122",
        npiNumber: "1213345567",
        licenseExpiration: "2026-09-30",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["IL", "IN"],
        specialties: ["Adolescent anxiety", "School avoidance", "CBT"],
        modalities: ["Telehealth", "CBT", "Family"],
        languages: ["English", "Spanish"],
        acceptedInsurance: ["Medicaid", "Aetna", "Kaiser"],
        availabilityMode: "Weekdays",
        acceptingNewPatients: true,
      },
      {
        displayName: "Ethan Brooks",
        email: "ethan.brooks@exampleclinic.com",
        shortBio:
          "Specializes in trauma-informed DBT and self-harm prevention.",
        bio: "Ethan combines evidence-informed DBT and behavioral skill building for emotional regulation.",
        treatmentApproach:
          "DBT skills groups, individualized safety planning, and family psychoeducation.",
        credentials: "MSW, DBT Certified",
        licenseType: "LMFT",
        licenseNumber: "LMFT-CA-33219",
        npiNumber: "1300998877",
        licenseExpiration: "2027-01-10",
        medicaidEnrollmentStatus: "not_enrolled",
        licenseStates: ["CA"],
        specialties: ["DBT", "Self-harm", "Emotion regulation"],
        modalities: ["Telehealth", "DBT", "Group"],
        languages: ["English"],
        acceptedInsurance: ["UnitedHealthcare", "Optum", "Aetna"],
        availabilityMode: "Hybrid",
        acceptingNewPatients: true,
      },
      {
        displayName: "Nora Kim",
        email: "nora.kim@exampleclinic.com",
        shortBio: "LGBTQ+ affirming therapist with OCD and anxiety expertise.",
        bio: "Nora supports identity-stability work and anxiety reduction through acceptance-based approaches.",
        treatmentApproach:
          "ACT-informed CBT with therapist-guided habit loops and anxiety exposure.",
        credentials: "PhD, Licensed Psychologist",
        licenseType: "Psychologist",
        licenseNumber: "PSY-WA-55344",
        npiNumber: "1234007788",
        licenseExpiration: "2026-08-18",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["WA", "CO"],
        specialties: ["Anxiety", "OCD", "LGBTQ", "CBT", "ACT"],
        modalities: ["Telehealth", "CBT", "ACT"],
        languages: ["English", "Korean"],
        acceptedInsurance: ["Medicaid", "BlueCross", "Molina"],
        availabilityMode: "Afternoons",
        acceptingNewPatients: true,
      },
      {
        displayName: "Daniel Reed",
        email: "daniel.reed@exampleclinic.com",
        shortBio:
          "Depression and relationship therapist using interpersonal methods.",
        bio: "Daniel helps clients with depression, emotional disconnection, and communication loops in relationships.",
        treatmentApproach:
          "Interpersonal and CBT-based care with clear, session-to-session goals.",
        credentials: "LMFT, Clinical Counselor",
        licenseType: "LMFT",
        licenseNumber: "LMFT-OR-44233",
        npiNumber: "1155669988",
        licenseExpiration: "2025-10-11",
        medicaidEnrollmentStatus: "unknown",
        licenseStates: ["OR"],
        specialties: ["Depression", "Relationships", "Interpersonal"],
        modalities: ["Telehealth", "Telepresence", "EMDR"],
        languages: ["English"],
        acceptedInsurance: ["Medicaid", "Cigna", "United"],
        availabilityMode: "Weekends",
        acceptingNewPatients: false,
      },
      {
        displayName: "Sofia Alvarez",
        email: "sofia.alvarez@exampleclinic.com",
        shortBio:
          "Bilingual trauma and stress therapist for new parent households.",
        bio: "Sofia works with parents and adults navigating post-partum stress, sleep disruption, and role transitions.",
        treatmentApproach: "CBT/DBT blend with parenting-focused coping tools.",
        credentials: "LCSW, Perinatal Specialist",
        licenseType: "LCSW",
        licenseNumber: "LCSW-FL-77190",
        npiNumber: "1100223344",
        licenseExpiration: "2026-02-20",
        medicaidEnrollmentStatus: "pending",
        licenseStates: ["FL", "GA"],
        specialties: ["Postpartum", "Parenting", "Stress", "DBT"],
        modalities: ["Telehealth", "In-person"],
        languages: ["English", "Spanish"],
        acceptedInsurance: ["Medicaid", "Blue Shield", "Humana"],
        availabilityMode: "Mornings",
        acceptingNewPatients: true,
      },
      {
        displayName: "Ryan O'Neill",
        email: "ryan.oneill@exampleclinic.com",
        shortBio:
          "Behavioral specialist focused on ADHD coaching and emotional support.",
        bio: "Ryan combines ADHD-informed coaching with practical structure around routines, sleep, and interpersonal stress.",
        treatmentApproach:
          "Behavioral coaching integrated with supportive CBT for adult clients.",
        credentials: "LPC, ADHD Coaching",
        licenseType: "LPC",
        licenseNumber: "LPC-NY-22111",
        npiNumber: "1223344556",
        licenseExpiration: "2025-07-19",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["NY"],
        specialties: ["ADHD", "Executive functioning", "CBT", "Anxiety"],
        modalities: ["Telehealth", "Video", "CBT"],
        languages: ["English"],
        acceptedInsurance: ["Medicaid", "Aetna", "UnitedHealthcare"],
        availabilityMode: "Evenings",
        acceptingNewPatients: true,
      },
      {
        displayName: "Leah Chen",
        email: "leah.chen@exampleclinic.com",
        shortBio:
          "EMDR and trauma specialist with strong behavioral stabilization practice.",
        bio: "Leah works in trauma-informed stabilization and relapse-prevention planning for adults under stress.",
        treatmentApproach:
          "EMDR, cognitive framing, and behavior-based anxiety exposure.",
        credentials: "PsyD, EMDRIA",
        licenseType: "Psychologist",
        licenseNumber: "PSY-VA-99887",
        npiNumber: "1300456677",
        licenseExpiration: "2028-01-08",
        medicaidEnrollmentStatus: "enrolled",
        licenseStates: ["VA"],
        specialties: ["Trauma", "Crisis coping", "EMDR", "PTSD"],
        modalities: ["Telehealth", "EMDR", "CBT"],
        languages: ["English", "Mandarin"],
        acceptedInsurance: ["Medicaid", "Cigna", "Blue Cross"],
        availabilityMode: "Weekdays",
        acceptingNewPatients: true,
      },
    ];

    const toInsert = sampleTherapists.filter(
      (therapist) => !existingNames.has(therapist.displayName.toLowerCase()),
    );

    for (const therapist of toInsert) {
      await ctx.db.insert("therapists", {
        ...therapist,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
    }

    return toInsert.length;
  },
});
