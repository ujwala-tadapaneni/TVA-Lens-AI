"use client";

import {
  Crosshair,
  Circle,
  Hand,
  PanelLeft,
  PanelRight,
  Pencil,
  Pentagon,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";
import type { DrawToolMode } from "@/types";

interface TopToolbarProps {
  pixelInspectActive: boolean;
  onTogglePixelInspect: () => void;
  onClearDrawing: () => void;
  onOpenMobileSidebar: () => void;
  onOpenMobileAnalytics: () => void;
}

const DRAW_TOOLS: { id: DrawToolMode; label: string; icon: typeof Hand }[] = [
  { id: "pan", label: "Pan", icon: Hand },
  { id: "radius", label: "Radius", icon: Circle },
  { id: "polygon", label: "Polygon", icon: Pentagon },
  { id: "select", label: "Edit", icon: Pencil },
];

export function TopToolbar({
  pixelInspectActive,
  onTogglePixelInspect,
  onClearDrawing,
  onOpenMobileSidebar,
  onOpenMobileAnalytics,
}: TopToolbarProps) {
  const drawMode = useTerraStore((s) => s.drawMode);
  const setDrawMode = useTerraStore((s) => s.setDrawMode);
  const drawnAreaSqKm = useTerraStore((s) => s.drawnAreaSqKm);
  const radiusKm = useTerraStore((s) => s.radiusKm);
  const analysisSelection = useTerraStore((s) => s.analysisSelection);
  const leftSidebarOpen = useTerraStore((s) => s.leftSidebarOpen);
  const rightPanelOpen = useTerraStore((s) => s.rightPanelOpen);
  const setLeftSidebarOpen = useTerraStore((s) => s.setLeftSidebarOpen);
  const setRightPanelOpen = useTerraStore((s) => s.setRightPanelOpen);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#203047] bg-[#0B1220]/95 px-3 py-2">
      {/* Left Sidebar Toggles + Draw Modes */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
          className="hidden border-[#203047] bg-[#060B14] text-slate-300 hover:text-white lg:inline-flex"
          title="Toggle controls sidebar"
        >
          <PanelLeft className="size-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenMobileSidebar}
          className="gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 lg:hidden"
        >
          <PanelLeft className="size-3.5 text-[#00E5A0]" />
          <span>Controls</span>
        </Button>

        <div className="mx-1 hidden h-5 w-px bg-[#203047] sm:block" />

        <div className="flex items-center gap-1 rounded-lg border border-[#203047] bg-[#060B14] p-0.5">
          {DRAW_TOOLS.map((tool) => {
            const Icon = tool.icon;
            const active = drawMode === tool.id;
            return (
              <Button
                key={tool.id}
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setDrawMode(tool.id)}
                className={cn(
                  "gap-1.5 rounded-md px-2.5 text-xs",
                  active
                    ? "bg-[#00E5A0]/18 text-[#00E5A0]"
                    : "text-slate-400 hover:bg-[#111C2E] hover:text-white"
                )}
              >
                <Icon className="size-3.5" />
                <span className="hidden sm:inline">{tool.label}</span>
              </Button>
            );
          })}
        </div>

        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onClearDrawing}
          className="gap-1 border-[#203047] bg-[#060B14] px-2.5 text-xs text-slate-300 hover:border-red-500/40 hover:text-red-400"
        >
          <Trash2 className="size-3.5" />
          <span className="hidden sm:inline">Clear</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onTogglePixelInspect}
          className={cn(
            "gap-1.5 border-[#203047] bg-[#060B14] px-2.5 text-xs",
            pixelInspectActive
              ? "border-[#00C8FF] bg-[#00C8FF]/15 text-[#00C8FF]"
              : "text-slate-300 hover:text-white"
          )}
        >
          <Crosshair className="size-3.5" />
          <span className="hidden md:inline">Pixel Inspector</span>
        </Button>
      </div>

      {/* Right Status & Analytics Drawer Toggles */}
      <div className="flex items-center gap-2">
        <Badge
          variant="outline"
          className="border-[#203047] bg-[#060B14] font-mono text-[11px] text-slate-300"
        >
          AOI:{" "}
          <span className="ml-1 text-[#00E5A0]">
            {!analysisSelection
              ? "Not selected"
              : analysisSelection.mode === "polygon"
                ? `${drawnAreaSqKm ?? analysisSelection.areaSqKm.toFixed(2)} km² (Polygon)`
                : `${analysisSelection.areaSqKm.toFixed(2)} km² (${radiusKm}km R)`}
          </span>
        </Badge>

        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className="hidden border-[#203047] bg-[#060B14] text-slate-300 hover:text-white xl:inline-flex"
          title="Toggle analytics panel"
        >
          <PanelRight className="size-4" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenMobileAnalytics}
          className="gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 xl:hidden"
        >
          <PanelRight className="size-3.5 text-[#00C8FF]" />
          <span>Analytics</span>
        </Button>
      </div>
    </div>
  );
}
