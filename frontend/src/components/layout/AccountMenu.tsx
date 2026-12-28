"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  ChevronDown,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Settings,
  User,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

export function AccountMenu() {
  const router = useRouter();
  const { user, isCloudConfigured, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  if (!user && isCloudConfigured) {
    return (
      <div className="flex items-center gap-1.5">
        <Link
          href="/login"
          className="rounded-lg border border-[#203047] bg-[#0B1220] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#111C2E]"
        >
          Sign In
        </Link>
        <Link
          href="/signup"
          className="hidden rounded-lg bg-[#00E5A0] px-2.5 py-1.5 text-xs font-semibold text-[#060B14] hover:bg-[#00cf91] sm:inline-flex"
        >
          Sign Up
        </Link>
      </div>
    );
  }

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Account";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "TL";

  const items = [
    { href: "/account/dashboard", label: "My Dashboard", icon: LayoutDashboard },
    { href: "/account/history", label: "My Analyses", icon: History },
    { href: "/account/reports", label: "My Reports", icon: FileText },
    { href: "/account/saved-locations", label: "Saved Locations", icon: Bookmark },
    { href: "/account/profile", label: "My Profile", icon: User },
    { href: "/account/settings", label: "Settings", icon: Settings },
  ] as const;

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-1.5 rounded-lg border border-[#203047] bg-[#0B1220] px-2 py-1 text-xs text-slate-200 hover:bg-[#111C2E]"
        aria-expanded={open}
        aria-label="Account menu"
      >
        <span className="flex size-6 items-center justify-center rounded-full bg-[#00E5A0]/20 text-[10px] font-bold text-[#00E5A0]">
          {initials}
        </span>
        <span className="hidden max-w-[96px] truncate sm:inline">{displayName}</span>
        <ChevronDown className="size-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-[#203047] bg-[#0B1220] shadow-2xl">
          <div className="border-b border-[#203047] px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-white">{displayName}</p>
            <p className="truncate text-[11px] text-slate-400">{user?.email ?? "Local dev workspace"}</p>
          </div>
          <div className="p-1.5">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-300 hover:bg-[#111C2E] hover:text-white"
                >
                  <Icon className="size-3.5 text-slate-400" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
          {user && (
            <div className="border-t border-[#203047] p-1.5">
              <button
                type="button"
                onClick={async () => {
                  setOpen(false);
                  await signOut();
                  router.replace("/login");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-red-300 hover:bg-red-500/10"
              >
                <LogOut className="size-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
