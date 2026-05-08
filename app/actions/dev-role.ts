"use server";

import { cookies } from "next/headers";

import { type AppRole, appRoles } from "@/lib/auth/roles";

const cookieName = "teletherapy_dev_role";

export async function switchDevRole(role: AppRole | "off") {
  if (process.env.NODE_ENV === "production") {
    return;
  }

  const cookieStore = await cookies();

  if (role === "off") {
    cookieStore.delete(cookieName);
    return;
  }

  if (!appRoles.includes(role)) {
    throw new Error("Invalid role.");
  }

  cookieStore.set(cookieName, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
}

export async function setDevRoleIfDev(role: AppRole) {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  if (!appRoles.includes(role)) {
    return false;
  }

  const cookieStore = await cookies();
  cookieStore.set(cookieName, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  return true;
}
