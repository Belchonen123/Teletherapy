export const appRoles = [
  "patient",
  "therapist",
  "supervisor",
  "admin",
] as const;

export type AppRole = (typeof appRoles)[number];

export const staffRoles = ["therapist", "supervisor", "admin"] as const;

export function normalizeRole(role: unknown): AppRole {
  return appRoles.includes(role as AppRole) ? (role as AppRole) : "patient";
}

export function isStaffRole(role: AppRole) {
  return staffRoles.includes(role as (typeof staffRoles)[number]);
}

export function normalizeAllowedRoles(roles: AppRole | AppRole[]) {
  return Array.isArray(roles) ? roles : [roles];
}

export function hasTwoFactorEnabled(user: unknown) {
  return (
    typeof user === "object" &&
    user !== null &&
    "twoFactorEnabled" in user &&
    Boolean((user as { twoFactorEnabled?: unknown }).twoFactorEnabled)
  );
}
