"use client";

import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { terraApi } from "@/lib/api";
import { ANALYSIS_PIPELINE_STAGES } from "@/lib/constants";
import { useTerraStore } from "@/store/useTerraStore";

export function useAnalysisRunner() {
  const runningRef = useRef(false);
  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const startYear = useTerraStore((s) => s.startYear);
  const endYear = useTerraStore((s) => s.endYear);
  const radiusKm = useTerraStore((s) => s.radiusKm);
  const drawnPolygon = useTerraStore((s) => s.drawnPolygon);
  const setAnalysisProgress = useTerraStore((s) => s.setAnalysisProgress);
  const setAnalysisId = useTerraStore((s) => s.setAnalysisId);
  const setAnalysisResults = useTerraStore((s) => s.setAnalysisResults);
  const setAnalysisError = useTerraStore((s) => s.setAnalysisError);

  const runAnalysis = useCallback(async () => {
    if (runningRef.current) return;
    if (startYear >= endYear) {
      toast.error("Start year must be earlier than end year.");
      return;
    }

    runningRef.current = true;
    setAnalysisError(null);
    setAnalysisProgress(8, ANALYSIS_PIPELINE_STAGES[0].label, "processing");

    try {
      for (const stage of ANALYSIS_PIPELINE_STAGES.slice(0, -1)) {
        setAnalysisProgress(stage.threshold, stage.label, "processing");
        await new Promise((resolve) => setTimeout(resolve, 260));
      }

      const { analysisId, result } = await terraApi.analyze({
        locationId: selectedLocation.id,
        locationName: selectedLocation.name,
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        startYear,
        endYear,
        radiusKm,
        aoiGeoJson: drawnPolygon,
      });

      setAnalysisId(analysisId);
      await terraApi.status(analysisId, 100);
      setAnalysisResults(result);

      toast.success(
        `Analysis complete for ${result.location.name} (${result.startYear}–${result.endYear})`,
        {
          description: `${result.metrics.changedAreaSqKm} km² transformation detected across ${result.hotspots.length} hotspots.`,
        }
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Unable to complete satellite change inference.";
      setAnalysisError(message);
      toast.error("Analysis failed", { description: message });
    } finally {
      runningRef.current = false;
    }
  }, [
    drawnPolygon,
    endYear,
    radiusKm,
    selectedLocation.id,
    selectedLocation.name,
    selectedLocation.latitude,
    selectedLocation.longitude,
    setAnalysisError,
    setAnalysisId,
    setAnalysisProgress,
    setAnalysisResults,
    startYear,
  ]);

  return { runAnalysis };
}
