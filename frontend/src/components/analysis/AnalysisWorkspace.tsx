"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AnalysisSidebar } from "@/components/analysis/AnalysisSidebar";
import { BottomTimeline } from "@/components/analysis/BottomTimeline";
import { RightAnalyticsPanel } from "@/components/analysis/RightAnalyticsPanel";
import { TopToolbar } from "@/components/analysis/TopToolbar";
import { GisMap } from "@/components/map/GisMap";
import { ErrorCard } from "@/components/shared/ErrorCard";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAnalysisRunner } from "@/hooks/useAnalysisRunner";
import { useAnalysisRestore } from "@/hooks/useAnalysisRestore";
import { useTerraStore } from "@/store/useTerraStore";

export function AnalysisWorkspace() {
  const [pixelInspectActive, setPixelInspectActive] = useState(false);
  const [clearTrigger, setClearTrigger] = useState(0);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileAnalyticsOpen, setMobileAnalyticsOpen] = useState(false);

  const leftSidebarOpen = useTerraStore((s) => s.leftSidebarOpen);
  const rightPanelOpen = useTerraStore((s) => s.rightPanelOpen);
  const errorMessage = useTerraStore((s) => s.errorMessage);
  const { restoreError, retryRestore } = useAnalysisRestore();
  const { runAnalysis } = useAnalysisRunner();

  const handleClearDrawing = () => {
    setClearTrigger((c) => c + 1);
    toast.info("Cleared drawn AOI polygons");
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col overflow-hidden bg-[#060B14]">
      <TopToolbar
        pixelInspectActive={pixelInspectActive}
        onTogglePixelInspect={() => setPixelInspectActive((prev) => !prev)}
        onClearDrawing={handleClearDrawing}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onOpenMobileAnalytics={() => setMobileAnalyticsOpen(true)}
      />

      {errorMessage && (
        <div className="p-3">
          <ErrorCard message={errorMessage} onRetry={() => void runAnalysis()} />
        </div>
      )}
      {restoreError && (
        <div className="p-3">
          <ErrorCard message={restoreError} onRetry={retryRestore} />
        </div>
      )}

      {/* Main 3-Pane GIS Body */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar (300px on Desktop) */}
        {leftSidebarOpen && (
          <aside className="hidden w-[300px] shrink-0 border-r border-[#203047] bg-[#0B1220] lg:block">
            <AnalysisSidebar />
          </aside>
        )}

        {/* Center Map */}
        <main className="relative min-w-0 flex-1">
          <GisMap
            pixelInspectActive={pixelInspectActive}
            clearTrigger={clearTrigger}
          />
        </main>

        {/* Right Analytics Panel */}
        {rightPanelOpen && (
          <aside className="hidden w-[330px] shrink-0 border-l border-[#203047] bg-[#0B1220] xl:block">
            <RightAnalyticsPanel />
          </aside>
        )}
      </div>

      {/* Bottom Temporal Timeline */}
      <BottomTimeline />

      {/* Mobile/Tablet Left Drawer */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side="left"
          className="w-[310px] border-r border-[#203047] bg-[#0B1220] p-0 text-slate-100"
        >
          <SheetHeader className="border-b border-[#203047] px-4 py-3">
            <SheetTitle className="text-sm text-white">GIS Query & Layers</SheetTitle>
          </SheetHeader>
          <div className="h-[calc(100%-3rem)] overflow-y-auto">
            <AnalysisSidebar />
          </div>
        </SheetContent>
      </Sheet>

      {/* Mobile/Tablet Right Drawer */}
      <Sheet open={mobileAnalyticsOpen} onOpenChange={setMobileAnalyticsOpen}>
        <SheetContent
          side="right"
          className="w-[320px] border-l border-[#203047] bg-[#0B1220] p-0 text-slate-100"
        >
          <SheetHeader className="border-b border-[#203047] px-4 py-3">
            <SheetTitle className="text-sm text-white">
              Transformation Telemetry
            </SheetTitle>
          </SheetHeader>
          <div className="h-[calc(100%-3rem)] overflow-y-auto">
            <RightAnalyticsPanel />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
