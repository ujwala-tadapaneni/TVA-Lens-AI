"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { terraApi } from "@/lib/api";
import {
  ACTIVE_ANALYSIS_STORAGE_KEY,
  useTerraStore,
} from "@/store/useTerraStore";

export function useAnalysisRestore() {
  const analysisId = useTerraStore((state) => state.analysisId);
  const resultId = useTerraStore((state) => state.results.analysisId);
  const setAnalysisResults = useTerraStore((state) => state.setAnalysisResults);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const initialRequest = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const queryId = new URLSearchParams(window.location.search).get("analysisId");
    let storedId: string | null = null;
    try {
      storedId = window.localStorage.getItem(ACTIVE_ANALYSIS_STORAGE_KEY);
    } catch (error) {
      console.error("Unable to read the saved analysis ID.", error);
    }
    // Consume the history deep link once. Otherwise clearing the AOI or
    // starting a new run can silently restore the old result over the new one.
    if (queryId) {
      initialRequest.current = queryId.trim();
      const url = new URL(window.location.href);
      url.searchParams.delete("analysisId");
      window.history.replaceState(window.history.state, "", url);
    }
    const requestedId = initialRequest.current || storedId?.trim() || analysisId;

    if (!requestedId || (analysisId === requestedId && resultId === requestedId)) {
      initialRequest.current = null;
      queueMicrotask(() => {
        if (active) {
          setRestoring(false);
          setRestoreError(null);
        }
      });
      return () => {
        active = false;
      };
    }

    queueMicrotask(() => {
      if (active) {
        setRestoring(true);
        setRestoreError(null);
      }
    });
    void terraApi
      .results(requestedId)
      .then((result) => {
        if (active) {
          initialRequest.current = null;
          setAnalysisResults(result);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setRestoreError(
            error instanceof Error
              ? error.message
              : "Unable to restore this analysis from the backend."
          );
        }
      })
      .finally(() => {
        if (active) setRestoring(false);
      });

    return () => {
      active = false;
    };
  }, [analysisId, attempt, resultId, setAnalysisResults]);

  const retryRestore = useCallback(() => setAttempt((value) => value + 1), []);
  const refreshAnalysis = useCallback(async () => {
    let requestedId = analysisId;
    try {
      requestedId =
        new URLSearchParams(window.location.search).get("analysisId")?.trim() ||
        window.localStorage.getItem(ACTIVE_ANALYSIS_STORAGE_KEY)?.trim() ||
        analysisId;
    } catch (error) {
      console.error("Unable to access the saved analysis ID.", error);
    }
    if (!requestedId) {
      setRestoreError("No analysis is selected to refresh.");
      return;
    }
    setRestoring(true);
    setRestoreError(null);
    try {
      const result = await terraApi.results(requestedId);
      setAnalysisResults(result);
    } catch (error) {
      setRestoreError(
        error instanceof Error
          ? error.message
          : "Unable to refresh this analysis from the backend."
      );
    } finally {
      setRestoring(false);
    }
  }, [analysisId, setAnalysisResults]);

  return { restoring, restoreError, retryRestore, refreshAnalysis };
}
