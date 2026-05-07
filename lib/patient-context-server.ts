import { cookies } from "next/headers";

import type { Id } from "@/convex/_generated/dataModel";

import {
  defaultPatientContextCookieValue,
  getPatientContextCookieName,
  normalizePatientContextCookieValue,
} from "@/lib/patient-context";
import { getConvexServerClient } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";

export async function getActivePatientContextFromCookies(args: {
  actorClerkUserId: string;
}) {
  const raw = (await cookies()).get(getPatientContextCookieName())?.value;
  const contextCookie = normalizePatientContextCookieValue(raw);

  return getConvexServerClient().query(api.patients.getPatientByContext, {
    actorClerkUserId: args.actorClerkUserId,
    activePatientId: contextCookie.activePatientId as
      | Id<"patients">
      | undefined,
  });
}

export async function getActivePatientIdFromCookies(): Promise<
  Id<"patients"> | undefined
> {
  const raw = (await cookies()).get(getPatientContextCookieName())?.value;
  return normalizePatientContextCookieValue(raw).activePatientId as
    | Id<"patients">
    | undefined;
}

export function defaultPatientContextCookieValueForServer() {
  return defaultPatientContextCookieValue();
}

export async function getPatientContextActiveMode() {
  const raw = (await cookies()).get(getPatientContextCookieName())?.value;

  return normalizePatientContextCookieValue(raw).mode;
}
