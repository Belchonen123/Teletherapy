import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import {
  SettingsClient,
  type SettingsSnapshot,
} from "@/components/settings/settings-client";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole, type AppRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

const patientTabs = [
  "profile",
  "notifications",
  "emergency",
  "security",
  "privacy",
];
const staffTabs = [...patientTabs, "license"];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  const role = (await getCurrentRole()) ?? "patient";
  const isStaff = isStaffRole(role);
  const params = await searchParams;
  const requestedTab = params?.tab ?? "profile";
  const allowedTabs = isStaff ? staffTabs : patientTabs;

  if (!allowedTabs.includes(requestedTab)) {
    redirect("/settings?tab=profile");
  }

  const data = await getConvexServerClient().query(api.settings.getMine, {
    clerkUserId: user.id,
  });
  const settings = data.settings as Partial<SettingsSnapshot> & {
    notificationEmail: boolean;
    notificationSms: boolean;
    appointmentReminders: boolean;
    billingNotifications: boolean;
    productUpdates: boolean;
    quietHoursStartLocal?: string;
    quietHoursEndLocal?: string;
  };
  const initialSettings: SettingsSnapshot = {
    preferredName:
      settings.preferredName ??
      [user.firstName, user.lastName].filter(Boolean).join(" "),
    email: user.primaryEmailAddress?.emailAddress ?? data.appUser?.email ?? "",
    phone: settings.phone ?? "",
    timezone: settings.timezone ?? "America/New_York",
    pronouns: settings.pronouns ?? "",
    notificationEmail: settings.notificationEmail,
    notificationSms: settings.notificationSms,
    appointmentReminders: settings.appointmentReminders,
    billingNotifications: settings.billingNotifications,
    productUpdates: settings.productUpdates,
    quietHoursStartLocal: settings.quietHoursStartLocal ?? "21:00",
    quietHoursEndLocal: settings.quietHoursEndLocal ?? "08:00",
    emergencyContactName: settings.emergencyContactName ?? "",
    emergencyContactPhone: settings.emergencyContactPhone ?? "",
    emergencyContactRelationship: settings.emergencyContactRelationship ?? "",
    licenseType: settings.licenseType ?? "",
    licenseNumber: settings.licenseNumber ?? "",
    licenseState: settings.licenseState ?? "",
    licenseExpiresAt: settings.licenseExpiresAt ?? "",
    npiNumber: settings.npiNumber ?? "",
    deletionRequestedAt: settings.deletionRequestedAt,
    deletionStatus: settings.deletionStatus ?? "not_requested",
  };

  return (
    <SettingsClient
      initialSettings={initialSettings}
      initialTab={requestedTab}
      role={role as AppRole}
      isStaff={isStaff}
    />
  );
}
