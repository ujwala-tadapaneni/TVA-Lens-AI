"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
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
} from "react-compare-slider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorCard } from "@/components/shared/ErrorCard";
import { useAnalysisRestore } from "@/hooks/useAnalysisRestore";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

type ComparisonLayoutMode = "horizontal" | "vertical" | "side-by-side";
type SpectralBandMode = "rgb" | "ndvi" | "change";

function ComparisonRasterImage({
  imageUrl,
  label,
}: {
  imageUrl: string;
  label: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#0B1220] px-4 text-center text-sm text-slate-300">
        This analysis image could not be loaded from the backend.
      </div>
    );
  }
  return (
    <div className="absolute inset-0">
      <Image
        src={imageUrl}
        alt={label}
        fill
        loading="eager"
        sizes="100vw"
        unoptimized
        className="bg-black object-contain"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function ComparisonWorkspace() {
  const results = useTerraStore((s) => s.results);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sliderContainerRef = useRef<HTMLDivElement | null>(null);
  const { restoring, restoreError, retryRestore } = useAnalysisRestore();

  const [layoutMode, setLayoutMode] = useState<ComparisonLayoutMode>("horizontal");
  const [bandMode, setBandMode] = useState<SpectralBandMode>("rgb");
  const [sliderKey, setSliderKey] = useState(0);
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const activeSliderPointer = useRef<number | null>(null);

  const beforeImg = bandMode === "ndvi"
    ? results.comparisonAssets.ndviBeforeUrl
    : results.comparisonAssets.beforeImageUrl;

  const afterImg =
    bandMode === "ndvi"
      ? results.comparisonAssets.ndviAfterUrl
      : bandMode === "change"
        ? results.comparisonAssets.changeOverlayUrl
        : results.comparisonAssets.afterImageUrl;
  const hasBounds = Boolean(results.imageBounds);
  const observationLabel = (date: string | null | undefined, year: number) =>
    date || String(year);

  const handleReset = () => {
    setSliderPosition(50);
    setSliderKey((k) => k + 1);
  };

  const updateSliderPosition = (clientX: number, clientY: number) => {
    const bounds = sliderContainerRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const offset = layoutMode === "vertical"
      ? clientY - bounds.top
      : clientX - bounds.left;
    const length = layoutMode === "vertical" ? bounds.height : bounds.width;
    if (length === 0) return;

    setSliderPosition(Math.round(Math.min(100, Math.max(0, (offset / length) * 100))));
  };

  const handleSliderPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;

    activeSliderPointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateSliderPosition(event.clientX, event.clientY);
  };

  const handleSliderPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activeSliderPointer.current !== event.pointerId) return;
    updateSliderPosition(event.clientX, event.clientY);
  };

  const handleSliderPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activeSliderPointer.current !== event.pointerId) return;
    activeSliderPointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSliderKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const increasingKey = layoutMode === "vertical" ? "ArrowDown" : "ArrowRight";
    const decreasingKey = layoutMode === "vertical" ? "ArrowUp" : "ArrowLeft";

    if (event.key === increasingKey || event.key === decreasingKey) {
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 10 : 5;
      setSliderPosition((position) =>
        Math.min(100, Math.max(0, position + (event.key === increasingKey ? step : -step))),
      );
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      setSliderPosition(event.key === "Home" ? 0 : 100);
    }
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

  if (restoring) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-[#203047] bg-[#0B1220] p-8 text-center text-sm text-slate-300">
          Restoring analysis imagery…
        </div>
      </div>
    );
  }

  if (restoreError) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <ErrorCard message={restoreError} onRetry={retryRestore} />
      </div>
    );
  }

  if (!results.analysisId) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-[#203047] bg-[#0B1220] p-8 text-center">
          <h1 className="text-xl font-bold text-white">No comparison data available</h1>
          <p className="mt-2 text-sm text-slate-400">
            Run an analysis first to load historical and recent satellite imagery.
          </p>
        </div>
      </div>
    );
  }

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
              disabled={!results.comparisonAssets.ndviBeforeUrl || !results.comparisonAssets.ndviAfterUrl}
              className={cn(
                "text-xs",
                bandMode === "ndvi"
                  ? "bg-[#00E5A0]/18 text-[#00E5A0]"
                  : "text-slate-400 hover:text-white",
                (!results.comparisonAssets.ndviBeforeUrl || !results.comparisonAssets.ndviAfterUrl) &&
                  "cursor-not-allowed opacity-40"
              )}
            >
              NDVI Index
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setBandMode("change")}
              disabled={!results.comparisonAssets.changeOverlayUrl}
              className={cn(
                "text-xs",
                bandMode === "change"
                  ? "bg-[#00C8FF]/18 text-[#00C8FF]"
                  : "text-slate-400 hover:text-white",
                !results.comparisonAssets.changeOverlayUrl &&
                  "cursor-not-allowed opacity-40"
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
        ref={sliderContainerRef}
        className="relative overflow-hidden rounded-2xl border border-[#203047] bg-[#0B1220] p-3 shadow-2xl"
      >
        {!hasBounds ? (
          <div className="flex aspect-[16/10] items-center justify-center rounded-xl border border-[#203047] text-sm text-slate-300">
            Geographic bounds are unavailable for this analysis.
          </div>
        ) : layoutMode === "side-by-side" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-[#203047]">
              <ComparisonRasterImage
                key={beforeImg}
                imageUrl={beforeImg}
                label={`Satellite baseline ${results.startYear}`}
              />
              <div className="glass-panel absolute top-3 left-3 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold text-white">
                BEFORE · {observationLabel(results.observationDates?.before, results.startYear)}
              </div>
            </div>
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-[#203047]">
              <ComparisonRasterImage
                key={afterImg}
                imageUrl={afterImg}
                label={`Satellite target ${results.endYear}`}
              />
              <div className="glass-panel absolute top-3 right-3 rounded-lg border-[#00E5A0]/40 px-3 py-1.5 font-mono text-xs font-semibold text-[#00E5A0]">
                AFTER · {observationLabel(results.observationDates?.after, results.endYear)}
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={containerRef}
            className="relative aspect-[16/10] w-full touch-none overflow-hidden rounded-xl border border-[#203047]"
            onKeyDownCapture={handleSliderKeyDown}
            onPointerDown={handleSliderPointerDown}
            onPointerMove={handleSliderPointerMove}
            onPointerUp={handleSliderPointerUp}
            onPointerCancel={handleSliderPointerUp}
          >
            <ReactCompareSlider
              key={`${layoutMode}-${bandMode}-${sliderKey}`}
              defaultPosition={sliderPosition}
              portrait={layoutMode === "vertical"}
              onPositionChange={(pos) => setSliderPosition(Math.round(pos))}
              className="h-full w-full"
              handle={
                <ReactCompareSliderHandle className="text-[#00E5A0]" />
              }
              itemOne={
                <ComparisonRasterImage
                  imageUrl={beforeImg}
                  label={`Satellite imagery ${results.startYear}`}
                />
              }
              itemTwo={
                <ComparisonRasterImage
                  imageUrl={afterImg}
                  label={`Satellite imagery ${results.endYear}`}
                />
              }
            />

            {/* Year Badges */}
            <div className="glass-panel pointer-events-none absolute top-3 left-3 z-10 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold text-white">
              BASELINE · {observationLabel(results.observationDates?.before, results.startYear)}
            </div>
            <div className="glass-panel pointer-events-none absolute top-3 right-3 z-10 rounded-lg border-[#00E5A0]/40 px-3 py-1.5 font-mono text-xs font-semibold text-[#00E5A0]">
              TARGET · {observationLabel(results.observationDates?.after, results.endYear)}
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
              {results.metrics.changedAreaSqKm.toFixed(4)} km² (
              {results.metrics.changedAreaPct === null
                ? "Unavailable"
                : `${results.metrics.changedAreaPct.toFixed(2)}%`}
              )
            </p>
          </CardContent>
        </Card>
        <Card className="border-[#203047] bg-[#111C2E]/85">
          <CardContent className="p-4">
            <p className="text-xs text-slate-400">Cloud Contamination</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#00E5A0]">
              {results.cloudCoverPct === null ? "Unavailable" : `${results.cloudCoverPct}% (QA Filtered)`}
            </p>
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
