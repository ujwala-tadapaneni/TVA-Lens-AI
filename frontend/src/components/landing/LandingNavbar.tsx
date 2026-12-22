"use client";

import Link from "next/link";
import { ArrowUpRight, Menu } from "lucide-react";
import { useState } from "react";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const LANDING_LINKS = [
  { href: "#home", label: "Home" },
  { href: "#features", label: "Features" },
  { href: "/dashboard", label: "Dashboard" },
];

export function LandingNavbar() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#203047]/80 bg-[#060B14]/80 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-3 group">
          <BrandLogo className="transition-transform group-hover:scale-105" />
          <div className="flex flex-col leading-none">
            <span className="text-base font-bold tracking-tight text-white">
              TerraLens <span className="text-[#00E5A0]">AI</span>
            </span>
            <span className="text-[10px] font-medium tracking-widest text-slate-400 uppercase">
              TVA Lens Platform
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-8 md:flex" aria-label="Main navigation">
          {LANDING_LINKS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="text-sm font-medium text-slate-300 transition-colors hover:text-[#00E5A0]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link href="/comparison">
            <Button
              variant="ghost"
              size="sm"
              className="text-xs font-medium text-slate-300 hover:bg-[#111C2E] hover:text-white"
            >
              Compare Imagery
            </Button>
          </Link>
          <Link href="/analysis">
            <Button
              size="sm"
              className="gap-1.5 rounded-lg bg-[#00E5A0] px-4 font-semibold text-[#060B14] hover:bg-[#00E5A0]/90"
            >
              <span>Launch Analysis</span>
              <ArrowUpRight className="size-3.5" />
            </Button>
          </Link>
        </div>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            render={
              <Button
                variant="outline"
                size="icon-sm"
                className="border-[#203047] bg-[#0B1220] text-slate-200 md:hidden"
                aria-label="Open menu"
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
              <SheetTitle className="text-white">TerraLens AI</SheetTitle>
            </SheetHeader>
            <div className="flex flex-col gap-2 p-4">
              {LANDING_LINKS.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-[#111C2E] hover:text-[#00E5A0]"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                href="/analysis"
                onClick={() => setOpen(false)}
                className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#00E5A0] px-4 py-2.5 text-sm font-semibold text-[#060B14]"
              >
                Launch Analysis
                <ArrowUpRight className="size-4" />
              </Link>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
