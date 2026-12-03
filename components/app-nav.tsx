"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { UserButton, useUser } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import {
  BarChart3,
  CalendarCheck,
  ClipboardList,
  ClipboardCheck,
  FileText,
  HeartPulse,
  Inbox,
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
  Video,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { api } from "@/convex/_generated/api";

type NavItem = {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  badge?: "agentInbox";
};

const patientLinks: NavItem[] = [
  { label: "Home", href: "/account", icon: HeartPulse },
  { label: "Intake", href: "/patient/register", icon: ClipboardList },
  {
    label: "Therapist directory",
    href: "/patient/find-care",
    icon: Stethoscope,
  },
  { label: "Visits", href: "/patient/appointments", icon: CalendarCheck },
  { label: "Messages", href: "/patient/messages", icon: MessageSquare },
];

const therapistLinks: NavItem[] = [
  { label: "Today", href: "/staff", icon: Stethoscope },
  { label: "Maya", href: "/staff/maya", icon: PhoneCall },
  { label: "Intake queue", href: "/staff/intake-queue", icon: ClipboardList },
  { label: "Ezra", href: "/staff/ezra", icon: ClipboardCheck },
  { label: "Nora", href: "/staff/nora", icon: CalendarCheck },
  { label: "Schedule", href: "/staff/schedule", icon: CalendarCheck },
  { label: "Inbox", href: "/staff/agent-inbox", icon: Inbox, badge: "agentInbox" },
  { label: "Patient directory", href: "/staff/patients", icon: Users },
  { label: "My availability", href: "/staff/availability", icon: Video },
  { label: "Notes", href: "/staff/notes", icon: FileText },
  { label: "Roles", href: "/staff/portal", icon: LayoutDashboard },
];

const supervisorLinks: NavItem[] = [
  { label: "Supervision", href: "/staff/supervision", icon: ShieldCheck },
  { label: "Inbox", href: "/staff/agent-inbox", icon: Inbox, badge: "agentInbox" },
  { label: "Alerts", href: "/staff/alerts", icon: HeartPulse },
  { label: "Notes aging", href: "/admin/reports/notes-aging", icon: FileText },
  { label: "Patient directory", href: "/staff/patients", icon: Users },
  { label: "Roles", href: "/staff/portal", icon: LayoutDashboard },
];

const adminLinks: NavItem[] = [
  { label: "Admin", href: "/admin", icon: Settings },
  { label: "Users", href: "/admin/users", icon: Users },
  { label: "Maya", href: "/staff/maya", icon: PhoneCall },
  { label: "Intake queue", href: "/staff/intake-queue", icon: ClipboardList },
  { label: "Ezra", href: "/staff/ezra", icon: ClipboardCheck },
  { label: "Nora", href: "/staff/nora", icon: CalendarCheck },
  { label: "Inbox", href: "/staff/agent-inbox", icon: Inbox, badge: "agentInbox" },
  { label: "Billing", href: "/staff/billing/ar", icon: BarChart3 },
  { label: "Replay Lab", href: "/staff/billing/replay-lab", icon: ClipboardCheck },
  { label: "Waitlist", href: "/admin/waitlist", icon: ClipboardList },
  { label: "Patient directory", href: "/admin/patients", icon: Users },
  { label: "Therapists", href: "/admin/therapists", icon: Stethoscope },
  { label: "Roles", href: "/staff/portal", icon: LayoutDashboard },
];

const staffPortalLinks: NavItem[] = [
  {
    label: "Therapist",
    href: "/staff/open/therapist?next=/staff",
    icon: Stethoscope,
  },
  {
    label: "Supervisor",
    href: "/staff/open/supervisor?next=/staff/supervision",
    icon: ShieldCheck,
  },
  { label: "Admin", href: "/staff/open/admin?next=/admin", icon: Settings },
];

const hiddenPrefixes = [
  "/sign-in",
  "/sign-up",
  "/staff/sign-in",
  "/staff/sign-up",
  "/staff/open",
  "/patient/open",
];

function isActive(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

function shouldHideNav(pathname: string | null) {
  if (!pathname) {
    return true;
  }

  return hiddenPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function getNavItems(pathname: string | null) {
  if (!pathname) {
    return [];
  }

  if (pathname === "/" || pathname.startsWith("/dashboard")) {
    return [
      { label: "Patient portal", href: "/patient/open", icon: HeartPulse },
      { label: "Staff portals", href: "/staff/portal", icon: LayoutDashboard },
      { label: "Settings", href: "/settings", icon: Settings },
    ];
  }

  if (pathname === "/staff/portal") {
    return staffPortalLinks;
  }

  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/staff/billing") ||
    pathname.startsWith("/staff/credentialing")
  ) {
    return adminLinks;
  }

  if (
    pathname.startsWith("/staff/supervision") ||
    pathname.startsWith("/staff/alerts") ||
    pathname.startsWith("/staff/reports")
  ) {
    return supervisorLinks;
  }

  if (pathname.startsWith("/staff")) {
    return therapistLinks;
  }

  if (
    pathname.startsWith("/patient") ||
    pathname.startsWith("/intake") ||
    pathname.startsWith("/account")
  ) {
    return patientLinks;
  }

  return patientLinks;
}

function getWorkspaceLabel(pathname: string | null) {
  if (!pathname) {
    return "Signed in";
  }

  if (pathname === "/staff/portal") {
    return "Role selector";
  }

  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/staff/billing") ||
    pathname.startsWith("/staff/credentialing")
  ) {
    return "Admin account";
  }

  if (
    pathname.startsWith("/staff/supervision") ||
    pathname.startsWith("/staff/alerts") ||
    pathname.startsWith("/staff/reports")
  ) {
    return "Supervisor account";
  }

  if (pathname.startsWith("/staff")) {
    return "Therapist account";
  }

  if (
    pathname.startsWith("/patient") ||
    pathname.startsWith("/intake") ||
    pathname.startsWith("/account")
  ) {
    return "Patient account";
  }

  return "Signed in";
}

function getWorkspaceKind(pathname: string | null) {
  if (!pathname) {
    return null;
  }

  if (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/staff/billing") ||
    pathname.startsWith("/staff/credentialing")
  ) {
    return "admin" as const;
  }

  if (
    pathname.startsWith("/staff/supervision") ||
    pathname.startsWith("/staff/alerts") ||
    pathname.startsWith("/staff/reports")
  ) {
    return "supervisor" as const;
  }

  if (pathname.startsWith("/staff")) {
    return "therapist" as const;
  }

  if (
    pathname.startsWith("/patient") ||
    pathname.startsWith("/intake") ||
    pathname.startsWith("/account")
  ) {
    return "patient" as const;
  }

  return null;
}

function NavLink({
  item,
  pathname,
  badgeCount,
}: {
  item: NavItem;
  pathname: string;
  badgeCount?: number;
}) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active &&
          "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
      )}
      aria-current={active ? "page" : undefined}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span>{item.label}</span>
      {item.badge === "agentInbox" && badgeCount ? (
        <span className="ml-0.5 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] leading-none text-destructive-foreground">
          {badgeCount > 99 ? "99+" : badgeCount}
        </span>
      ) : null}
    </Link>
  );
}

export function AppNav() {
  const pathname = usePathname();
  const { isLoaded, isSignedIn, user } = useUser();
  const workspaceKind = getWorkspaceKind(pathname);
  const workspaceIdentity = useQuery(
    api.auth.getWorkspaceIdentity,
    isLoaded && isSignedIn && user?.id && workspaceKind
      ? {
          clerkUserId: user.id,
          workspace: workspaceKind,
        }
      : "skip",
  );
  const agentInboxCount = useQuery(
    api.agentEscalations.unreadCount,
    isLoaded &&
      isSignedIn &&
      user?.id &&
      workspaceKind &&
      workspaceKind !== "patient"
      ? {
          actorClerkUserId: user.id,
          role: workspaceKind,
        }
      : "skip",
  );

  if (!isLoaded || !isSignedIn || !user || shouldHideNav(pathname)) {
    return null;
  }

  const navItems = getNavItems(pathname);
  const workspaceLabel = getWorkspaceLabel(pathname);

  const displayName =
    workspaceIdentity?.displayName ||
    user.firstName ||
    user.fullName ||
    user.primaryEmailAddress?.emailAddress ||
    "Signed in";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Teletherapy home"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <HeartPulse className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold leading-tight">
                Teletherapy
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                Clinic workspace
              </span>
            </span>
          </Link>

          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground sm:inline-flex">
              {workspaceLabel}
            </span>
            <Link
              href="/settings"
              className={cn(
                "hidden h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex",
                pathname === "/settings" &&
                  "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
              )}
              aria-current={pathname === "/settings" ? "page" : undefined}
            >
              <Settings className="size-4" aria-hidden="true" />
              Settings
            </Link>
            <span className="hidden max-w-56 truncate text-xs font-medium text-muted-foreground sm:block">
              {displayName}
            </span>
            <UserButton />
          </div>
        </div>

        <nav
          aria-label="Signed-in workspace navigation"
          className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1"
        >
          {navItems.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname ?? ""}
              badgeCount={agentInboxCount ?? 0}
            />
          ))}
        </nav>
      </div>
    </header>
  );
}
