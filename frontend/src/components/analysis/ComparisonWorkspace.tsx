"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Columns2,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
  SplitSquareHorizontal,
  SplitSquareVertical,
} from "lucide-react";
import {
  ReactCompareSlider,
  ReactCompareSliderHandle,
  ReactCompareSliderImage,
} from "react-compare-slider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

type ComparisonLayoutMode = "horizontal" | "vertical" | "side-by-side";
type SpectralBandMode = "rgb" | "ndvi" | "change";

export function ComparisonWorkspace() {
  const results = useTerraStore((s) => s.results);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [layoutMode, setLayoutMode] = useState<ComparisonLayoutMode>("horizontal");
  const [bandMode, setBandMode] = useState<SpectralBandMode>("rgb");
  const [sliderKey, setSliderKey] = useState(0);
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const beforeImg =
    bandMode === "ndvi"
      ? results.comparisonAssets.ndviBeforeUrl
      : results.comparisonAssets.beforeImageUrl;

  const afterImg =
    bandMode === "ndvi"
      ? results.comparisonAssets.ndviAfterUrl
      : bandMode === "change"
        ? results.comparisonAssets.changeOverlayUrl
        : results.comparisonAssets.afterImageUrl;

  const handleReset = () => {
    setSliderPosition(50);
    setSliderKey((k) => k + 1);
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Page Title & Controls */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]"
            >
              Bi-Temporal Verification
            </Badge>
            <span className="font-mono text-xs text-slate-400">
              {results.location.name} ({results.startYear} vs {results.endYear})
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Satellite Imagery Swipe Comparison
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Spectral Band Mode */}
          <div className="flex items-center gap-1 rounded-xl border border-[#203047] bg-[#0B1220] p-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setBandMode("rgb")}
              className={cn(
                "text-xs",
                bandMode === "rgb"
                  ? "bg-[#00E5A0]/18 text-[#00E5A0]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              True Color
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setBandMode("ndvi")}
              className={cn(
                "text-xs",
                bandMode === "ndvi"
                  ? "bg-[#00E5A0]/18 text-[#00E5A0]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              NDVI Index
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setBandMode("change")}
              className={cn(
                "text-xs",
                bandMode === "change"
                  ? "bg-[#00C8FF]/18 text-[#00C8FF]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              AI Mask
            </Button>
          </div>

          {/* Comparison Mode Toggle */}
          <div className="flex items-center gap-1 rounded-xl border border-[#203047] bg-[#0B1220] p-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setLayoutMode("horizontal")}
              className={cn(
                "gap-1 text-xs",
                layoutMode === "horizontal"
                  ? "bg-[#00C8FF]/18 text-[#00C8FF]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              <SplitSquareHorizontal className="size-3.5" />
              <span className="hidden sm:inline">Horizontal</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setLayoutMode("vertical")}
              className={cn(
                "gap-1 text-xs",
                layoutMode === "vertical"
                  ? "bg-[#00C8FF]/18 text-[#00C8FF]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              <SplitSquareVertical className="size-3.5" />
              <span className="hidden sm:inline">Vertical</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setLayoutMode("side-by-side")}
              className={cn(
                "gap-1 text-xs",
                layoutMode === "side-by-side"
                  ? "bg-[#00C8FF]/18 text-[#00C8FF]"
                  : "text-slate-400 hover:text-white"
              )}
            >
              <Columns2 className="size-3.5" />
              <span className="hidden sm:inline">Side-by-Side</span>
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200 hover:border-[#00E5A0]/50"
          >
            <RotateCcw className="size-3.5" />
            <span>Reset</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void toggleFullscreen()}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200 hover:border-[#00C8FF]/50"
          >
            {isFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
            <span>{isFullscreen ? "Exit" : "Fullscreen"}</span>
          </Button>
        </div>
      </div>

      {/* Viewer Surface */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-2xl border border-[#203047] bg-[#0B1220] p-3 shadow-2xl"
      >
        {layoutMode === "side-by-side" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-[#203047]">
              <Image
                src={beforeImg}
                alt={`Satellite baseline ${results.startYear}`}
                fill
                className="object-cover"
              />
              <div className="glass-panel absolute top-3 left-3 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold text-white">
                BEFORE · {results.startYear}
              </div>
            </div>
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-[#203047]">
              <Image
                src={afterImg}
                alt={`Satellite target ${results.endYear}`}
                fill
                className="object-cover"
              />
              <div className="glass-panel absolute top-3 right-3 rounded-lg border-[#00E5A0]/40 px-3 py-1.5 font-mono text-xs font-semibold text-[#00E5A0]">
                AFTER · {results.endYear}
              </div>
            </div>
          </div>
        ) : (
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-[#203047]">
            <ReactCompareSlider
              key={`${layoutMode}-${bandMode}-${sliderKey}`}
              defaultPosition={50}
              portrait={layoutMode === "vertical"}
              onPositionChange={(pos) => setSliderPosition(Math.round(pos))}
              className="h-full w-full"
              handle={
                <ReactCompareSliderHandle className="text-[#00E5A0]" />
              }
              itemOne={
                <ReactCompareSliderImage
                  src={beforeImg}
                  alt={`Satellite imagery ${results.startYear}`}
                  className="h-full w-full object-cover"
                />
              }
              itemTwo={
                <ReactCompareSliderImage
                  src={afterImg}
                  alt={`Satellite imagery ${results.endYear}`}
                  className="h-full w-full object-cover"
                />
              }
            />

            {/* Year Badges */}
            <div className="glass-panel pointer-events-none absolute top-3 left-3 z-10 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold text-white">
              BASELINE · {results.startYear}
            </div>
            <div className="glass-panel pointer-events-none absolute top-3 right-3 z-10 rounded-lg border-[#00E5A0]/40 px-3 py-1.5 font-mono text-xs font-semibold text-[#00E5A0]">
              TARGET · {results.endYear}
            </div>
            <div className="glass-panel pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full px-3.5 py-1 font-mono text-[11px] text-slate-200">
              SPLIT: <strong className="text-[#00C8FF]">{sliderPosition}%</strong>
            </div>
          </div>
        )}
      </div>

      {/* Metadata Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="border-[#203047] bg-[#111C2E]/85">
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex size-10 items-center justify-center rounded-xl border border-[#203047] bg-[#0B1220] text-[#00E5A0]">
              <Layers className="size-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400">Sensor Constellation</p>
              <p className="text-sm font-semibold text-white">
                {results.satelliteSource}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#203047] bg-[#111C2E]/85">
          <CardContent className="p-4">
            <p className="text-xs text-slate-400">Detected Net Change</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#00C8FF]">
              {results.metrics.changedAreaSqKm} km² ({results.metrics.changedAreaPct}%)
            </p>
          </CardContent>
        </Card>
        <Card className="border-[#203047] bg-[#111C2E]/85">
          <CardContent className="p-4">
            <p className="text-xs text-slate-400">Cloud Contamination</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#00E5A0]">
              {results.cloudCoverPct}% (QA Filtered)
            </p>
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
