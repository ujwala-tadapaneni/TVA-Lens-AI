"use client";

import Link from "next/link";
import { Globe2, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { BrandLogo } from "@/components/shared/BrandLogo";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#060B14] text-slate-100 lg:grid lg:grid-cols-2">
      {/* Left branding panel (desktop) */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[#203047] bg-gradient-to-br from-[#060B14] via-[#0B1220] to-[#071A1D] p-12 lg:flex">
        <div className="pointer-events-none absolute -top-24 -left-24 size-96 rounded-full bg-[#00E5A0]/10 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-[#00C8FF]/10 blur-3xl" />

        <Link href="/" className="relative z-10 flex items-center gap-3">
          <BrandLogo className="size-10" />
          <div>
            <p className="text-lg font-bold tracking-tight text-white">
              TVA Lens <span className="text-[#00E5A0]">AI</span>
            </p>
            <p className="text-[11px] tracking-widest text-slate-400 uppercase">
              Geospatial Intelligence
            </p>
          </div>
        </Link>

        <div className="relative z-10 max-w-md space-y-6">
          <h2 className="text-4xl leading-tight font-bold tracking-tight text-white">
            Observe the Earth. <span className="text-[#00E5A0]">Understand the Change.</span>
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Track vegetation loss, urban expansion, shoreline shifts, and agricultural conversion
            with Sentinel-2 surface reflectance and Google Dynamic World inside your private workspace.
          </p>

          <ul className="space-y-3 text-xs text-slate-300">
            <li className="flex items-center gap-2.5">
              <Globe2 className="size-4 text-[#00C8FF]" />
              <span>Multi-temporal Sentinel-2 &amp; Dynamic World analysis</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Layers className="size-4 text-[#00E5A0]" />
              <span>Pixel-accurate change masks &amp; interactive swipe comparison</span>
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="size-4 text-[#00C8FF]" />
              <span>Private per-user history, reports, and Row Level Security</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Sparkles className="size-4 text-[#00E5A0]" />
              <span>Independent blind reference validation &amp; PDF exports</span>
            </li>
          </ul>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          TVA Lens AI · IGNITE 2026
        </p>
      </div>

      {/* Right auth form panel */}
      <div className="flex min-h-screen flex-col items-center justify-center p-5 sm:p-10">
        <div className="mb-6 flex items-center gap-2.5 lg:hidden">
          <BrandLogo className="size-8" />
          <span className="text-base font-bold text-white">
            TVA Lens <span className="text-[#00E5A0]">AI</span>
          </span>
        </div>

        <div className="w-full max-w-md space-y-6 rounded-2xl border border-[#203047] bg-[#0B1220]/95 p-6 shadow-2xl sm:p-8">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
            <p className="text-sm text-slate-400">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
