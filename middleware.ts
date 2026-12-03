import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { type NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { appRoles, type AppRole } from "@/lib/auth/roles";

const isPublicStaffRoute = createRouteMatcher([
  "/staff/sign-in(.*)",
  "/staff/sign-up(.*)",
]);

const isProtectedRoute = createRouteMatcher([
  "/account(.*)",
  "/settings(.*)",
  "/patient(.*)",
  "/dashboard(.*)",
  "/staff(.*)",
  "/mfa-required(.*)",
]);

const protectedRoleRoutes: Array<{
  matcher: ReturnType<typeof createRouteMatcher>;
  roles: AppRole[];
  fallback: string;
}> = [
  {
    matcher: createRouteMatcher(["/admin(.*)"]),
    roles: ["admin"],
    fallback: "/account",
  },
  {
    matcher: createRouteMatcher([
      "/staff/billing(.*)",
      "/staff/credentialing(.*)",
    ]),
    roles: ["admin"],
    fallback: "/staff",
  },
  {
    matcher: createRouteMatcher(["/staff/supervision(.*)"]),
    roles: ["supervisor", "admin"],
    fallback: "/staff",
  },
  {
    matcher: createRouteMatcher(["/therapist(.*)"]),
    roles: ["therapist", "supervisor", "admin"],
    fallback: "/account",
  },
  {
    matcher: createRouteMatcher(["/supervisor(.*)"]),
    roles: ["supervisor", "admin"],
    fallback: "/account",
  },
];

function normalizeRole(role: unknown): AppRole {
  return appRoles.includes(role as AppRole) ? (role as AppRole) : "patient";
}

function getDevRole(req: NextRequest) {
  const devRole = req.cookies.get("teletherapy_dev_role")?.value;

  if (
    process.env.NODE_ENV !== "production" &&
    appRoles.includes(devRole as AppRole)
  ) {
    return devRole as AppRole;
  }

  return undefined;
}

function getEffectiveRole(req: NextRequest, claims: unknown) {
  const devRole = getDevRole(req);

  if (devRole) {
    return devRole;
  }

  const publicMetadata =
    typeof claims === "object" && claims !== null && "publicMetadata" in claims
      ? (claims as { publicMetadata?: { role?: unknown } }).publicMetadata
      : typeof claims === "object" &&
          claims !== null &&
          "public_metadata" in claims
        ? (claims as { public_metadata?: { role?: unknown } }).public_metadata
        : undefined;

  return normalizeRole(publicMetadata?.role);
}

export default clerkMiddleware(async (auth, req) => {
  if (isPublicStaffRoute(req)) {
    return;
  }

  if (isProtectedRoute(req)) {
    const authResult = await auth();

    if (!authResult.userId) {
      return NextResponse.redirect(new URL("/sign-in", req.url));
    }
  }

  for (const route of protectedRoleRoutes) {
    if (!route.matcher(req)) {
      continue;
    }

    const devRole = getDevRole(req);

    if (devRole && !route.roles.includes(devRole)) {
      return NextResponse.redirect(new URL(route.fallback, req.url));
    }

    const authResult = await auth();

    if (!authResult.userId) {
      return NextResponse.redirect(new URL("/sign-in", req.url));
    }

    const role = getEffectiveRole(req, authResult.sessionClaims);

    if (!route.roles.includes(role)) {
      return NextResponse.redirect(new URL(route.fallback, req.url));
    }
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
