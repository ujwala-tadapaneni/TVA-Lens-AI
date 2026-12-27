"use client";

import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { sameAnalysisSelection } from "@/lib/analysisSelection";
import { formatChangeArea } from "@/lib/utils";
import { terraApi } from "@/lib/api";
import { useTerraStore } from "@/store/useTerraStore";

export function useAnalysisRunner() {
  const runningRef = useRef(false);

  const runAnalysis = useCallback(async () => {
    if (runningRef.current) return;
    const snapshot = useTerraStore.getState();
    const {
      analysisSelection,
      selectedLocation,
      startYear,
      endYear,
      latestAvailable,
      beginAnalysis,
      setAnalysisProgress,
      setAnalysisResults,
      setAnalysisError,
    } = snapshot;
    if (!analysisSelection) {
      toast.error("Plot a radius or polygon AOI before starting analysis.");
      return;
    }
    if (startYear >= endYear) {
      toast.error("Start year must be earlier than end year.");
      return;
    }

    runningRef.current = true;
    beginAnalysis();

    try {
      const payload = {
        locationId: `${analysisSelection.mode}-aoi`,
        locationName: selectedLocation.name,
        latitude: analysisSelection.latitude,
        longitude: analysisSelection.longitude,
        startYear,
        endYear,
        radiusKm: analysisSelection.radiusKm,
        aoiGeoJson:
          analysisSelection.mode === "polygon"
            ? analysisSelection.geometry
            : null,
        latestAvailable,
      };
      const isSnapshotCurrent = () => {
        const current = useTerraStore.getState();
        return (
          sameAnalysisSelection(current.analysisSelection, analysisSelection) &&
          current.startYear === startYear &&
          current.endYear === endYear &&
          current.latestAvailable === latestAvailable
        );
      };
      const { result } = await terraApi.analyze(payload, (status) =>
        isSnapshotCurrent() &&
        setAnalysisProgress(status.progress, status.stage, status.status)
      );
      if (!isSnapshotCurrent()) {
        toast.info("The analysis finished for an earlier selection; current results were not replaced.");
        return;
      }
      setAnalysisResults(result);

      toast.success(
        `Analysis complete for ${result.location.name} (${result.startYear}–${result.endYear})`,
        {
          description: (result.metrics.confidentAreaSqKm ?? result.metrics.validAreaSqKm) === 0
            ? "Insufficient reliable observations for this area."
            : `${formatChangeArea(result.metrics.changedAreaSqKm)} changed within the selected area.`,
        }
      );
    } catch (err) {
      const current = useTerraStore.getState();
      if (
        !sameAnalysisSelection(
          current.analysisSelection,
          snapshot.analysisSelection
        ) ||
        current.startYear !== startYear ||
        current.endYear !== endYear ||
        current.latestAvailable !== latestAvailable
      ) {
        toast.info("A request for an earlier selection ended; current state was left unchanged.");
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Unable to complete satellite change inference.";
      setAnalysisError(message);
      toast.error("Analysis failed", { description: message });
    } finally {
      runningRef.current = false;
    }
  }, []);

  return { runAnalysis };
}
