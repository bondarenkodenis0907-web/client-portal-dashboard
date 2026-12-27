"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { PortalIcon, type PortalIconName } from "./PortalIcon";

type NavItem = {
  label: string;
  icon: PortalIconName;
  href: string;
};

const workspaceNav: NavItem[] = [
  {
    label: "Sites",
    icon: "building",
    href: "/dashboard/sites",
  },
  {
    label: "Overview",
    icon: "dashboard",
    href: "/dashboard",
  },
  {
    label: "Service requests",
    icon: "requests",
    href: "/dashboard/requests",
  },
];

export function DashboardShell({
  children,
  isStaff = false,
}: {
  children: ReactNode;
  isStaff?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [supabase] = useState(createClient);

  const [accountEmail, setAccountEmail] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const navigation = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!navOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const resize = () => {
      if (desktop.matches) setNavOpen(false);
    };
    desktop.addEventListener("change", resize);
    const overflow = document.body.style.overflow;
    const trigger = opener.current;
    document.body.style.overflow = "hidden";
    closer.current?.focus();
    return () => {
      desktop.removeEventListener("change", resize);
      document.body.style.overflow = overflow;
      if (trigger?.getClientRects().length) trigger.focus();
    };
  }, [navOpen]);

  useEffect(() => {
    let active = true;

    void supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active) {
          setAccountEmail(data.user?.email ?? "");
        }
      })
      .catch(() => {
        // Session errors are handled by route protection.
      });

    return () => {
      active = false;
    };
  }, [supabase]);

  async function signOut() {
    if (signingOut) return;

    setSigningOut(true);
    setSignOutError("");

    try {
      const { error } = await supabase.auth.signOut();

      if (error) {
        throw error;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setSignOutError("Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const initials = accountEmail ? accountEmail.slice(0, 2).toUpperCase() : "CP";

  const isRequestsPage = pathname.startsWith("/dashboard/requests");

  const isSettingsPage = pathname.startsWith("/dashboard/settings");

  const heading = pathname.startsWith("/dashboard/sites")
    ? "Sites"
    : isRequestsPage
      ? "Service requests"
      : isSettingsPage
        ? "Settings"
        : pathname.startsWith("/dashboard/staff")
          ? "Service queue"
          : "Overview";

  function navItem(item: NavItem) {
    const selected =
      item.href === "/dashboard"
        ? pathname === "/dashboard"
        : pathname.startsWith(item.href);

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setNavOpen(false)}
        aria-current={selected ? "page" : undefined}
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          selected
            ? "bg-blue-50 text-blue-700"
            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        }`}
      >
        <PortalIcon name={item.icon} />
        <span>{item.label}</span>
      </Link>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#172238]">
      <div className="mx-auto flex min-h-screen max-w-[1720px]">
        {navOpen && (
          <button
            type="button"
            tabIndex={-1}
            className="fixed inset-0 z-40 bg-slate-950/30 lg:hidden"
            onClick={() => setNavOpen(false)}
            aria-label="Close navigation"
          />
        )}

        <aside
          id="portal-navigation"
          ref={navigation}
          role={navOpen ? "dialog" : undefined}
          aria-label={navOpen ? "Navigation" : undefined}
          aria-modal={navOpen || undefined}
          onKeyDown={(event) => {
            if (!navOpen) return;
            if (event.key === "Escape") {
              event.preventDefault();
              setNavOpen(false);
            }
            if (event.key !== "Tab") return;
            const links = Array.from(
              navigation.current?.querySelectorAll<HTMLElement>(
                "a[href],button:not([disabled])",
              ) ?? [],
            ).filter(
              (el) =>
                el.getClientRects().length &&
                getComputedStyle(el).visibility !== "hidden",
            );
            const target = event.shiftKey ? links.at(-1) : links[0];
            if (
              document.activeElement ===
              (event.shiftKey ? links[0] : links.at(-1))
            ) {
              event.preventDefault();
              target?.focus();
            }
          }}
          className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
            navOpen
              ? "visible translate-x-0"
              : "invisible -translate-x-full lg:visible"
          }`}
        >
          <div className="flex items-center justify-between px-3 pb-8">
            <Link
              href="/dashboard"
              onClick={() => setNavOpen(false)}
              className="flex items-center gap-2.5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#315fd4] text-sm font-bold tracking-tight text-white">
                CP
              </span>

              <span>
                <span className="block text-[14px] font-bold tracking-tight text-slate-900">
                  Client Portal
                </span>

                <span className="block text-[11px] text-slate-500">
                  Service workspace
                </span>
              </span>
            </Link>

            <button
              type="button"
              className="rounded-md p-2 text-slate-600 lg:hidden"
              onClick={() => setNavOpen(false)}
              aria-label="Close menu"
              ref={closer}
            >
              <PortalIcon name="close" />
            </button>
          </div>

          <nav aria-label="Main navigation" className="flex-1">
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.15em] text-slate-400">
              Workspace
            </p>

            <div className="space-y-1">
              {workspaceNav.map(navItem)}
              {isStaff &&
                navItem({
                  label: "Service queue",
                  icon: "requests",
                  href: "/dashboard/staff",
                })}
            </div>

            <p className="px-3 pb-2 pt-8 text-[10px] font-semibold uppercase tracking-[.15em] text-slate-400">
              Account
            </p>

            <Link
              href="/dashboard/settings"
              onClick={() => setNavOpen(false)}
              aria-current={isSettingsPage ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isSettingsPage
                  ? "bg-blue-50 text-blue-700"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <PortalIcon name="settings" />
              <span>Settings</span>
            </Link>
            {isStaff &&
              navItem({
                label: "Two-factor authentication",
                icon: "shield",
                href: "/mfa",
              })}
          </nav>

          <div className="mt-6 border-t border-slate-100 px-2 pt-5">
            <div className="mb-3 flex items-center gap-2.5 px-1">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                {initials}
              </span>

              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900">
                  {isStaff ? "Service staff" : "Client account"}
                </div>

                <div
                  className="truncate text-[11px] text-slate-500"
                  title={accountEmail}
                >
                  {accountEmail || "Signed in"}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={signOut}
              disabled={signingOut}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <PortalIcon name="logout" />

              {signingOut ? "Signing out..." : "Sign out"}
            </button>

            {signOutError && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {signOutError}
              </p>
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col" inert={navOpen}>
          <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-7 lg:px-9">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                className="-ml-1 rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
                onClick={() => setNavOpen(true)}
                aria-label="Open navigation"
                aria-controls="portal-navigation"
                aria-expanded={navOpen}
                ref={opener}
              >
                <PortalIcon name="menu" />
              </button>

              <div className="text-sm">
                <span className="hidden text-slate-400 sm:inline">
                  Workspace
                </span>

                <span className="mx-2 hidden text-slate-300 sm:inline">/</span>

                <span className="font-semibold text-slate-800">{heading}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {!isRequestsPage && (
                <Link
                  href="/dashboard/requests#new-request"
                  aria-label="New request"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#315fd4] px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:text-sm"
                >
                  <PortalIcon name="plus" className="h-4 w-4" />

                  <span className="hidden min-[380px]:inline">New request</span>
                </Link>
              )}

              <Link
                href="/dashboard/settings"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700"
                aria-label="Account settings"
              >
                {initials}
              </Link>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-14 pt-7 sm:px-7 lg:px-9 lg:pt-9">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
