"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

function parseStringArray(raw: FormDataEntryValue | null) {
  if (typeof raw !== "string") {
    return [];
  }

  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function parseBoolean(raw: FormDataEntryValue | null) {
  return raw === "on" || raw === "true" || raw === "1";
}

function toStringValue(raw: FormDataEntryValue | null) {
  return typeof raw === "string" && raw.trim().length > 0
    ? raw.trim()
    : undefined;
}

async function uploadToStorage(file: File) {
  const client = getConvexServerClient();
  const uploadUrl = await client.mutation(api.files.generateUploadUrl, {});
  const upload = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
    },
    body: file,
  });

  if (!upload.ok) {
    throw new Error("Could not upload therapist image.");
  }

  const body = (await upload.json()) as { storageId: string };
  return body.storageId as Id<"_storage">;
}

export async function submitTherapistDraft(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole(["therapist", "supervisor", "admin"]);

  const therapistId = formData.get("therapistId");
  if (!(typeof therapistId === "string")) {
    throw new Error("Therapist is missing.");
  }
  const therapistRecordId = therapistId as Id<"therapists">;

  await getConvexServerClient().mutation(api.therapists.submitBioDraft, {
    actorClerkUserId: userId,
    therapistId: therapistRecordId,
    shortBio: toStringValue(formData.get("shortBio")),
    bio: toStringValue(formData.get("bio")),
    treatmentApproach: toStringValue(formData.get("treatmentApproach")),
    credentials: toStringValue(formData.get("credentials")),
    specialties: parseStringArray(formData.get("specialties")),
    modalities: parseStringArray(formData.get("modalities")),
    languages: parseStringArray(formData.get("languages")),
    acceptedInsurance: parseStringArray(formData.get("acceptedInsurance")),
    videoIntroductionUrl: toStringValue(formData.get("videoIntroductionUrl")),
    availabilityMode: toStringValue(formData.get("availabilityMode")),
    acceptingNewPatients: parseBoolean(formData.get("acceptingNewPatients")),
  });

  revalidatePath("/staff/therapists/profile");
  revalidatePath("/staff/therapists");
}

export async function updateTherapistComplianceProfile(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole("admin");

  const therapistId = formData.get("therapistId");
  if (!(typeof therapistId === "string")) {
    throw new Error("Therapist is missing.");
  }
  const therapistRecordId = therapistId as Id<"therapists">;

  await getConvexServerClient().mutation(
    api.therapists.updateAdminComplianceFields,
    {
      actorClerkUserId: userId,
      therapistId: therapistRecordId,
      licenseType: toStringValue(formData.get("licenseType")),
      licenseNumber: toStringValue(formData.get("licenseNumber")),
      npiNumber: toStringValue(formData.get("npiNumber")),
      licenseExpiration: toStringValue(formData.get("licenseExpiration")),
      medicaidEnrollmentStatus: toStringValue(
        formData.get("medicaidEnrollmentStatus"),
      ) as "enrolled" | "pending" | "not_enrolled" | "unknown" | undefined,
      licenseStates: parseStringArray(formData.get("licenseStates")),
      specialties: parseStringArray(formData.get("specialties")),
      modalities: parseStringArray(formData.get("modalities")),
      acceptedInsurance: parseStringArray(formData.get("acceptedInsurance")),
      videoIntroductionUrl: toStringValue(formData.get("videoIntroductionUrl")),
    },
  );

  revalidatePath("/staff/therapists");
  revalidatePath("/staff/therapists/profile");
}

export async function reviewTherapistDraft(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole("admin");

  const therapistId = formData.get("therapistId");
  const action = formData.get("action");

  if (
    typeof therapistId !== "string" ||
    (action !== "approve" && action !== "reject")
  ) {
    throw new Error("Missing or invalid review input.");
  }
  const therapistRecordId = therapistId as Id<"therapists">;

  await getConvexServerClient().mutation(
    api.therapists.approveOrRejectBioDraft,
    {
      actorClerkUserId: userId,
      therapistId: therapistRecordId,
      action,
      reviewNotes: toStringValue(formData.get("reviewNotes")),
    },
  );

  revalidatePath("/staff/therapists");
  revalidatePath("/patient/find-care");
}

export async function setTherapistPhoto(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole(["therapist", "supervisor", "admin"]);

  const therapistId = formData.get("therapistId");
  const photo = formData.get("photo");

  if (!(typeof therapistId === "string")) {
    throw new Error("Therapist is missing.");
  }
  const therapistRecordId = therapistId as Id<"therapists">;

  if (!(photo instanceof File)) {
    throw new Error("Photo is missing.");
  }

  const storageId = await uploadToStorage(photo);
  const client = getConvexServerClient();

  const fileAssetId = await client.mutation(api.files.attachStoredFile, {
    storageId,
    ownerType: "therapist",
    ownerId: therapistRecordId,
    fileKind: "other",
    displayName: `${therapistId}-profile-photo`,
    contentType: photo.type || "image/jpeg",
  });

  await client.mutation(api.therapists.setProfilePhotoAsset, {
    actorClerkUserId: userId,
    therapistId: therapistRecordId,
    photoAssetId: fileAssetId,
  });

  revalidatePath("/staff/therapists/profile");
  revalidatePath("/patient/find-care");
}

export async function seedTherapistDirectoryData() {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole("admin");

  await getConvexServerClient().mutation(
    api.therapists.seedTherapistDirectory,
    {
      actorClerkUserId: userId,
    },
  );

  revalidatePath("/patient/find-care");
  revalidatePath("/staff/therapists");
}
