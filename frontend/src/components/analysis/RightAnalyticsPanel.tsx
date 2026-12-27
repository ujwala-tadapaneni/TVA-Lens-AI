"use client";

import { formatChangeArea } from "@/lib/utils";

import Link from "next/link";
import {
  ArrowUpRight,
  Crosshair,
  Flame,
  Trees,
  TrendingUp,
  Waves,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { LAND_COVER_META } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

export function RightAnalyticsPanel() {
  const results = useTerraStore((s) => s.results);
  const selectedHotspotId = useTerraStore((s) => s.selectedHotspotId);
  const setSelectedHotspotId = useTerraStore((s) => s.setSelectedHotspotId);
  const setMapState = useTerraStore((s) => s.setMapState);
  const inspectedPixel = useTerraStore((s) => s.inspectedPixel);

  const { metrics, classDistribution, hotspots } = results;

  if (!results.analysisId) {
    return (
      <div className="p-5 text-sm leading-relaxed text-slate-400">
        <h2 className="mb-2 font-semibold text-white">Change summary</h2>
        Select a radius or draw a polygon, then run an analysis to see measurements and ranked hotspots.
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-semibold tracking-widest text-[#00E5A0] uppercase">
            Telemetry Summary
          </p>
          <h2 className="text-sm font-semibold text-white">
            {results.location.name} ({results.startYear}–{results.endYear})
          </h2>
        </div>
        <Badge
          variant="outline"
          className="border-[#00C8FF]/40 bg-[#00C8FF]/10 font-mono text-[10px] text-[#00C8FF]"
        >
          {results.resolutionMeters}m GSD
        </Badge>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-[#203047] bg-[#111C2E]/85 p-3">
          <span className="text-[11px] text-slate-400">Changed Area</span>
          <p className="mt-1 font-mono text-lg font-bold text-[#00C8FF]">
            {formatChangeArea(metrics.changedAreaSqKm, metrics.confidentAreaSqKm ?? metrics.validAreaSqKm)}
          </p>
          <span className="text-[10px] text-slate-400">
            {metrics.changedAreaPct === null ? "Unavailable" : `${metrics.changedAreaPct}%`} of {metrics.confidentAreaSqKm == null ? "valid" : "confidently classified"} area
          </span>
        </div>

        <div className="rounded-xl border border-[#203047] bg-[#111C2E]/85 p-3">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <Trees className="size-3 text-[#00E5A0]" /> Veg Loss
          </span>
          <p className="mt-1 font-mono text-lg font-bold text-amber-400">
            -{metrics.vegetationLossSqKm}{" "}
            <span className="text-xs font-normal">km²</span>
          </p>
          <span className="text-[10px] text-slate-400">
            {metrics.vegetationLossPct === null ? "Unavailable" : `-${metrics.vegetationLossPct.toFixed(2)}% share`}
          </span>
        </div>

        <div className="rounded-xl border border-[#203047] bg-[#111C2E]/85 p-3">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <TrendingUp className="size-3 text-red-400" /> Urban Growth
          </span>
          <p className="mt-1 font-mono text-lg font-bold text-red-400">
            +{metrics.urbanExpansionSqKm}{" "}
            <span className="text-xs font-normal">km²</span>
          </p>
          <span className="text-[10px] text-slate-400">
            {metrics.urbanExpansionPct === null ? "Unavailable" : `+${metrics.urbanExpansionPct.toFixed(2)}% sprawl`}
          </span>
        </div>

        <div className="rounded-xl border border-[#203047] bg-[#111C2E]/85 p-3">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <Waves className="size-3 text-[#00C8FF]" /> Water Loss
          </span>
          <p className="mt-1 font-mono text-lg font-bold text-[#00C8FF]">
            -{metrics.waterLossSqKm} <span className="text-xs font-normal">km²</span>
          </p>
          <span className="text-[10px] text-slate-400">
            {metrics.waterLossPct === null ? "Unavailable" : `-${metrics.waterLossPct.toFixed(2)}% delta`}
          </span>
        </div>
      </div>

      {/* Pixel Spectral Readout */}
      {inspectedPixel && (
        <div className="rounded-xl border border-[#00C8FF]/40 bg-[#0B1220] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#00C8FF]">
              <Crosshair className="size-3.5" />
              Pixel Spectral Inspector
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {inspectedPixel.confidence === null ? "Unavailable" : `${Math.round(inspectedPixel.confidence * 100)}% conf`}
            </span>
          </div>
          <p className="text-[11px] text-slate-300">{inspectedPixel.zoneLabel}</p>
          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
            {Math.abs(inspectedPixel.latitude)}°{inspectedPixel.latitude < 0 ? "S" : "N"},{" "}
            {Math.abs(inspectedPixel.longitude)}°{inspectedPixel.longitude < 0 ? "W" : "E"} ·{" "}
            {inspectedPixel.elevationMeters === null ? "Elevation unavailable" : `${inspectedPixel.elevationMeters}m elev`}
          </p>
          <div className="mt-2 flex items-center gap-2 text-[11px]">
            <Badge
              variant="outline"
              className={
                inspectedPixel.classBefore
                  ? LAND_COVER_META[inspectedPixel.classBefore].badgeClass
                  : "border-slate-500/40 text-slate-400"
              }
            >
              {inspectedPixel.classBefore
                ? LAND_COVER_META[inspectedPixel.classBefore].label
                : "Unavailable"}
            </Badge>
            <span className="text-slate-500">→</span>
            <Badge
              variant="outline"
              className={
                inspectedPixel.classAfter
                  ? LAND_COVER_META[inspectedPixel.classAfter].badgeClass
                  : "border-slate-500/40 text-slate-400"
              }
            >
              {inspectedPixel.classAfter
                ? LAND_COVER_META[inspectedPixel.classAfter].label
                : "Unavailable"}
            </Badge>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
            <div className="rounded bg-[#111C2E] p-1.5">
              <div className="text-slate-400">NDVI</div>
              <div className="text-[#00E5A0]">
                {inspectedPixel.ndviBefore ?? "Unavailable"} → {inspectedPixel.ndviAfter ?? "Unavailable"}
              </div>
            </div>
            <div className="rounded bg-[#111C2E] p-1.5">
              <div className="text-slate-400">NDWI</div>
              <div className="text-[#00C8FF]">
                {inspectedPixel.ndwiBefore ?? "Unavailable"} → {inspectedPixel.ndwiAfter ?? "Unavailable"}
              </div>
            </div>
            <div className="rounded bg-[#111C2E] p-1.5">
              <div className="text-slate-400">NDBI</div>
              <div className="text-amber-400">
                {inspectedPixel.ndbiBefore ?? "Unavailable"} → {inspectedPixel.ndbiAfter ?? "Unavailable"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Land Cover Share */}
      <section className="space-y-2.5">
        <span className="text-xs font-semibold tracking-wider text-slate-300 uppercase">
          Land Cover Composition
        </span>
        <div className="space-y-2">
          {classDistribution.map((cls) => (
            <div key={cls.category ?? cls.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{cls.label}</span>
                <span className="font-mono text-[11px] text-slate-300">
                  {cls.areaSqKm} km² ({cls.sharePct}%)
                </span>
              </div>
              <svg
                viewBox="0 0 100 4"
                className="h-1.5 w-full overflow-hidden rounded-full bg-[#060B14]"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect
                  x="0"
                  y="0"
                  width={Math.max(2, cls.sharePct)}
                  height="4"
                  rx="2"
                  fill={cls.color}
                />
              </svg>
            </div>
          ))}
        </div>
      </section>

      <Separator className="bg-[#203047]" />

      {/* Detected Hotspots */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Flame className="size-3.5 text-amber-400" />
            Detected Hotspots ({hotspots.length})
          </span>
        </div>

        <div className="space-y-2">
          {hotspots.map((hs, index) => {
            const selected = hs.id === selectedHotspotId;
            return (
              <button
                key={hs.id}
                type="button"
                onClick={() => {
                  setSelectedHotspotId(hs.id);
                  setMapState({
                    longitude: hs.coordinates[0],
                    latitude: hs.coordinates[1],
                    zoom: 12.5,
                  });
                }}
                className={cn(
                  "w-full rounded-xl border p-2.5 text-left transition-colors",
                  selected
                    ? "border-[#00E5A0]/55 bg-[#00E5A0]/10"
                    : "border-[#203047] bg-[#111C2E]/70 hover:border-[#203047]/90 hover:bg-[#111C2E]"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-white">
                    {index + 1}. {hs.zoneName}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      hs.severity === "Critical"
                        ? "border-red-500/40 bg-red-500/15 text-red-400"
                        : hs.severity === "High"
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-[#00C8FF]/40 bg-[#00C8FF]/15 text-[#00C8FF]"
                    )}
                  >
                    {hs.severity}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] text-[#00E5A0]">
                  {hs.transitionType} · {hs.areaSqKm} km²
                </p>
                <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
                  {hs.summary}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Deep-Dive Links */}
      <div className="mt-auto grid grid-cols-2 gap-2 pt-2">
        <Link href="/comparison">
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-1 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:border-[#00C8FF]/50 hover:text-[#00C8FF]"
          >
            <span>Compare</span>
            <ArrowUpRight className="size-3.5" />
          </Button>
        </Link>
        <Link href="/dashboard">
          <Button
            size="sm"
            className="w-full gap-1 bg-[#00C8FF] text-xs font-semibold text-[#060B14] hover:bg-[#00C8FF]/90"
          >
            <span>Dashboard</span>
            <ArrowUpRight className="size-3.5" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
