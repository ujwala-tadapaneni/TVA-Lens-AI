"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

export function BottomTimeline() {
  const results = useTerraStore((s) => s.results);
  const activeTimelineYear = useTerraStore((s) => s.activeTimelineYear);
  const setActiveTimelineYear = useTerraStore((s) => s.setActiveTimelineYear);
  const [playing, setPlaying] = useState(false);

  const years = results.annualTrend;
  const currentPoint =
    years.find((p) => p.year === activeTimelineYear) ?? years[years.length - 1];

  useEffect(() => {
    if (!playing || years.length <= 1) return;
    const timer = window.setInterval(() => {
      const state = useTerraStore.getState();
      const trend = state.results.annualTrend;
      const idx = trend.findIndex((p) => p.year === state.activeTimelineYear);
      const next = trend[(idx + 1) % trend.length];
      if (next) {
        state.setActiveTimelineYear(next.year);
      }
    }, 1100);
    return () => window.clearInterval(timer);
  }, [playing, years.length]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#203047] bg-[#0B1220]/95 py-2.5 pl-4 pr-24 sm:pr-48">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={years.length < 2}
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? "Pause temporal playback" : "Play temporal playback"}
          className="border-[#203047] bg-[#060B14] text-[#00E5A0] hover:border-[#00E5A0]/50"
        >
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </Button>
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Temporal Scrubber
          </p>
          <p className="font-mono text-xs font-semibold text-white">
            Epoch {currentPoint?.year ?? results.endYear}
          </p>
        </div>
      </div>

      {/* Year Pill Track */}
      <div className="flex flex-1 items-center gap-1 overflow-x-auto py-0.5">
        {years.map((pt) => {
          const active = pt.year === currentPoint?.year;
          return (
            <button
              key={pt.year}
              type="button"
              onClick={() => {
                setPlaying(false);
                setActiveTimelineYear(pt.year);
              }}
              className={cn(
                "shrink-0 rounded-md border px-2.5 py-1 font-mono text-[11px] transition-all",
                active
                  ? "border-[#00E5A0] bg-[#00E5A0]/18 font-semibold text-[#00E5A0]"
                  : "border-[#203047] bg-[#060B14] text-slate-400 hover:text-white"
              )}
            >
              {pt.year}
            </button>
          );
        })}
      </div>

      {/* Epoch Telemetry */}
      {currentPoint && (
        <div className="hidden items-center gap-4 font-mono text-[11px] lg:flex">
          <span className="text-slate-400">
            VEG <strong className="text-[#00E5A0]">{currentPoint.vegetation.toFixed(4)} km²</strong>
          </span>
          <span className="text-slate-400">
            URBAN <strong className="text-red-400">{currentPoint.urban.toFixed(4)} km²</strong>
          </span>
          <span className="text-slate-400">
            MEAN NDVI{" "}
            <strong className="text-[#00C8FF]">
              {currentPoint.ndviMean?.toFixed(3) ?? "Unavailable"}
            </strong>
          </span>
        </div>
      )}
    </div>
  );
}
