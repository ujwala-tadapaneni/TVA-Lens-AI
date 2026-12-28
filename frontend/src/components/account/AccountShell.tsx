"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark,
  FileText,
  History,
  LayoutDashboard,
  Settings,
  User,
} from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { cn } from "@/lib/utils";

const ACCOUNT_NAV = [
  { href: "/account/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/account/history", label: "My Analyses", icon: History },
  { href: "/account/reports", label: "My Reports", icon: FileText },
  { href: "/account/saved-locations", label: "Saved Locations", icon: Bookmark },
  { href: "/account/profile", label: "Profile", icon: User },
  { href: "/account/settings", label: "Settings", icon: Settings },
] as const;

export function AccountShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-[#060B14] text-slate-100">
      <AppHeader />
      <div className="mx-auto max-w-7xl px-4 py-6 lg:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#203047] pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
            <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          </div>
          {actions}
        </div>

        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <nav
            aria-label="Account navigation"
            className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {ACCOUNT_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                    active
                      ? "border-[#00E5A0]/40 bg-[#00E5A0]/12 text-[#00E5A0]"
                      : "border-transparent text-slate-400 hover:bg-[#111C2E] hover:text-white"
                  )}
                >
                  <Icon className="size-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <section className="min-w-0 space-y-6">{children}</section>
        </div>
      </div>
    </div>
  );
}
