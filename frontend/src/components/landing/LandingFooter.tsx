import Link from "next/link";
import { BrandLogo } from "@/components/shared/BrandLogo";

export function LandingFooter() {
  return (
    <footer className="border-t border-[#203047] bg-[#060B14] py-12">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-4 sm:px-6 md:flex-row md:items-center lg:px-8">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="size-8" />
            <span className="text-sm font-bold text-white">
              TerraLens <span className="text-[#00E5A0]">AI</span>
            </span>
          </div>
          <p className="max-w-sm text-xs leading-relaxed text-slate-400">
            TVA Lens AI — Satellite Intelligence & Multi-Temporal Environmental
            Change Detection Platform.
          </p>
        </div>

        <div className="flex flex-wrap gap-6 text-xs font-medium text-slate-400">
          <Link href="/analysis" className="hover:text-[#00E5A0]">
            GIS Workspace
          </Link>
          <Link href="/comparison" className="hover:text-[#00E5A0]">
            Swipe Compare
          </Link>
          <Link href="/dashboard" className="hover:text-[#00E5A0]">
            Analytics Dashboard
          </Link>
          <Link href="/validation" className="hover:text-[#00E5A0]">
            Model Validation
          </Link>
          <Link href="/reports" className="hover:text-[#00E5A0]">
            Reports
          </Link>
        </div>

        <div className="text-xs text-slate-500">
          <p>Sentinel-2 L2A · MapLibre GL · Siamese Swin-U-Net</p>
          <p className="mt-1">© 2026 TVA Lens AI. Built for Earth Observation.</p>
        </div>
      </div>
    </footer>
  );
}
