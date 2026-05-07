import { z } from "zod";

export const settingsPatchSchema = z.object({
  preferredName: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  timezone: z.string().max(80).optional(),
  pronouns: z.string().max(80).optional(),
  notificationEmail: z.boolean().optional(),
  notificationSms: z.boolean().optional(),
  appointmentReminders: z.boolean().optional(),
  billingNotifications: z.boolean().optional(),
  productUpdates: z.boolean().optional(),
  quietHoursStartLocal: z.string().max(10).optional(),
  quietHoursEndLocal: z.string().max(10).optional(),
  emergencyContactName: z.string().max(120).optional(),
  emergencyContactPhone: z.string().max(40).optional(),
  emergencyContactRelationship: z.string().max(80).optional(),
  licenseType: z.string().max(80).optional(),
  licenseNumber: z.string().max(80).optional(),
  licenseState: z.string().max(40).optional(),
  licenseExpiresAt: z.string().max(40).optional(),
  npiNumber: z.string().max(40).optional(),
});

export const deletionRequestSchema = z.object({
  reason: z.string().max(500).optional(),
});

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export function cleanSettingsPatch(input: SettingsPatch): SettingsPatch {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() || undefined : value,
    ]),
  ) as SettingsPatch;
}
