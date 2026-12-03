"use server";

import { cookies } from "next/headers";
import { auth } from "@clerk/nextjs/server";

import { type AppRole, appRoles } from "@/lib/auth/roles";

const cookieName = "teletherapy_dev_role";
const ownerCookieName = "teletherapy_dev_role_owner";

export async function switchDevRole(role: AppRole | "off") {
  if (process.env.NODE_ENV === "production") {
    return;
  }

  const cookieStore = await cookies();

  if (role === "off") {
    cookieStore.delete(cookieName);
    cookieStore.delete(ownerCookieName);
    return;
  }

  if (!appRoles.includes(role)) {
    throw new Error("Invalid role.");
  }

  const { userId } = await auth();

  cookieStore.set(cookieName, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  if (userId) {
    cookieStore.set(ownerCookieName, userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
  }
}

export async function setDevRoleIfDev(role: AppRole) {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  if (!appRoles.includes(role)) {
    return false;
  }

  const cookieStore = await cookies();
  const { userId } = await auth();
  cookieStore.set(cookieName, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  if (userId) {
    cookieStore.set(ownerCookieName, userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
  }
  return true;
}
