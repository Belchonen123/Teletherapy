import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/server";

export default async function SettingsLicenseShortcutPage() {
  await requireRole(
    ["therapist", "supervisor", "admin"],
    "/settings?tab=profile",
  );
  redirect("/settings?tab=license");
}
