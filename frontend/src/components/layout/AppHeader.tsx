"use client";

import { AccountMenu } from "./AccountMenu";
import { HistoryButton } from "./HistoryAccess";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  FileText,
  Home,
  Layers,
  Map,
  Menu,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { terraApi } from "@/lib/api";
import { NAV_ROUTES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

const ROUTE_ICONS = {
  "/analysis": Map,
  "/comparison": Layers,
  "/dashboard": BarChart3,
  "/validation": CheckCircle2,
  "/reports": FileText,
} as const;

export function AppHeader() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const startYear = useTerraStore((s) => s.startYear);
  const endYear = useTerraStore((s) => s.endYear);
  const analysisStatus = useTerraStore((s) => s.analysisStatus);
  const analysisId = useTerraStore((s) => s.analysisId);
  const dataMode = useTerraStore((s) => s.results.dataMode);
  const isMock = terraApi.isMockMode() || dataMode === "simulated";
  const routeWithAnalysis = (href: string) =>
    analysisId &&
    (href === "/comparison" ||
      href === "/dashboard" ||
      href === "/validation" ||
      href === "/reports")
      ? `${href}?analysisId=${encodeURIComponent(analysisId)}`
      : href;

  return (
    <header className="no-print sticky top-0 z-40 h-14 w-full border-b border-[#203047] bg-[#060B14]/90 backdrop-blur-md">
      <div className="flex h-full items-center justify-between gap-3 px-4 lg:px-6">
        {/* Brand + Home link */}
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <BrandLogo className="size-8 transition-transform group-hover:scale-105" />
            <div className="flex flex-col leading-none">
              <span className="text-sm font-semibold tracking-tight text-white">
                TVA Lens <span className="text-[#00E5A0]">AI</span>
              </span>
              <span className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                TVA Lens GIS
              </span>
            </div>
          </Link>

          <div className="hidden h-5 w-px bg-[#203047] md:block" />

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Workspace navigation">
            {NAV_ROUTES.map((route) => {
              const Icon = ROUTE_ICONS[route.href];
              const isActive = pathname === route.href;
              return (
                <Link
                  key={route.href}
                  href={routeWithAnalysis(route.href)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                    isActive
                      ? "border border-[#00E5A0]/35 bg-[#00E5A0]/12 text-[#00E5A0] shadow-[0_0_16px_rgba(0,229,160,0.12)]"
                      : "border border-transparent text-slate-400 hover:bg-[#111C2E] hover:text-slate-100"
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{route.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Telemetry Status & Mobile Drawer */}
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-lg border border-[#203047] bg-[#0B1220] px-2.5 py-1 text-xs 2xl:flex">
            <span className="size-2 rounded-full bg-[#00E5A0] animate-pulse" />
            <span className="font-medium text-slate-200">{selectedLocation.name}</span>
            <span className="text-slate-500">•</span>
            <span className="font-mono text-[11px] text-[#00C8FF]">
              {startYear}–{endYear}
            </span>
          </div>

          <HistoryButton />
          <AccountMenu />
          <Badge
            variant="outline"
            className="hidden border-[#203047] bg-[#111C2E] text-[11px] text-slate-300 sm:inline-flex"
          >
            <Activity className="mr-1 size-3 text-[#00C8FF]" />
            {analysisStatus === "processing"
              ? "Inferring"
              : isMock
                ? "Simulated data"
                : dataMode === "earthengine" ? "Earth Engine" : "API"}
          </Badge>

          <Link href="/" className="hidden sm:inline-flex">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-slate-300 hover:bg-[#111C2E] hover:text-white"
            >
              <Home className="size-3.5" />
              <span>Overview</span>
            </Button>
          </Link>

          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="border-[#203047] bg-[#0B1220] text-slate-200 md:hidden"
                  aria-label="Open navigation menu"
                />
              }
            >
              <Menu className="size-4" />
            </SheetTrigger>
            <SheetContent
              side="right"
              className="border-l border-[#203047] bg-[#0B1220] text-slate-100"
            >
              <SheetHeader className="border-b border-[#203047]">
                <SheetTitle className="flex items-center gap-2 text-white">
                  <SlidersHorizontal className="size-4 text-[#00E5A0]" />
                  <span>Workspace Navigation</span>
                </SheetTitle>
              </SheetHeader>
              <div className="flex flex-col gap-1.5 p-4">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-300 hover:bg-[#111C2E]"
                >
                  <Home className="size-4 text-slate-400" />
                  <span>Home Landing</span>
                </Link>
                {NAV_ROUTES.map((route) => {
                  const Icon = ROUTE_ICONS[route.href];
                  const isActive = pathname === route.href;
                  return (
                    <Link
                      key={route.href}
                      href={routeWithAnalysis(route.href)}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium",
                        isActive
                          ? "border border-[#00E5A0]/35 bg-[#00E5A0]/12 text-[#00E5A0]"
                          : "text-slate-300 hover:bg-[#111C2E]"
                      )}
                    >
                      <Icon className="size-4" />
                      <span>{route.label}</span>
                    </Link>
                  );
                })}
              </div>
              <div className="mt-auto border-t border-[#203047] p-4 text-xs text-slate-400">
                <p className="font-medium text-slate-200">{selectedLocation.name}</p>
                <p className="mt-0.5 font-mono text-[#00C8FF]">
                  {selectedLocation.latitude.toFixed(4)}°N,{" "}
                  {selectedLocation.longitude.toFixed(4)}°E
                </p>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
