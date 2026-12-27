"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useTerraStore } from "@/store/useTerraStore";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Crosshair,
  Download,
  FileText,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Target,
  Upload,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { ErrorCard } from "@/components/shared/ErrorCard";
import { SkeletonDashboard } from "@/components/shared/SkeletonDashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAnalysisRestore } from "@/hooks/useAnalysisRestore";
import { terraApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { BlindValidationSample, ValidationMetrics } from "@/types";

function matrixCellStyle(val: number, isDiag: boolean): string {
  if (isDiag) {
    return "border-[#00E5A0]/50 bg-[#00E5A0]/20 text-[#00E5A0] font-bold";
  }
  if (val >= 25) return "border-red-500/40 bg-red-500/20 text-red-300";
  if (val >= 15) return "border-amber-500/35 bg-amber-500/15 text-amber-300";
  return "border-[#203047] bg-[#060B14]/80 text-slate-400";
}

export function ValidationView() {
  const analysisId = useTerraStore((state) => state.analysisId);
  const results = useTerraStore((state) => state.results);
  const { restoring, restoreError, retryRestore } = useAnalysisRestore();
  const [data, setData] = useState<ValidationMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Interactive blind review state (predictions are intentionally hidden)
  const [reviewOpen, setReviewOpen] = useState(false);
  const [samples, setSamples] = useState<BlindValidationSample[]>([]);
  const [obsDates, setObsDates] = useState<{
    before_start?: string | null;
    before_end?: string | null;
    after_start?: string | null;
    after_end?: string | null;
  }>({});
  const [sampleIdx, setSampleIdx] = useState(0);
  const [submittingReview, setSubmittingReview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadValidation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await terraApi.validation(analysisId);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch model validation metrics."
      );
    } finally {
      setLoading(false);
    }
  }, [analysisId]);

  useEffect(() => {
    if (restoring) return;
    let active = true;
    terraApi
      .validation(analysisId)
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to fetch model validation metrics."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [analysisId, restoring]);

  const handleUploadCsv = async (file: File | undefined) => {
    if (!file || !analysisId) return;
    setUploading(true);
    try {
      const score = await terraApi.uploadValidationCsv(analysisId, file);
      if (score.evaluated_samples) toast.success("Reference labels validated and saved");
      else toast.info("No eligible labels were provided. Validation is still pending.");
      await loadValidation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "CSV validation failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleStartInteractiveReview = async () => {
    if (!analysisId) return;
    try {
      const payload = await terraApi.validationSamples(analysisId);
      if (!payload.samples.length) {
        toast.info("No eligible validation samples exist for this analysis.");
        return;
      }
      setSamples(payload.samples);
      setObsDates(payload.observation_dates || {});
      setSampleIdx(0);
      setReviewOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load blind review samples");
    }
  };

  const setCurrentSampleLabel = (label: "1" | "0" | "") => {
    setSamples((prev) =>
      prev.map((s, idx) => (idx === sampleIdx ? { ...s, reference_changed: label } : s))
    );
    if (sampleIdx < samples.length - 1) {
      setSampleIdx((i) => i + 1);
    }
  };

  const handleSubmitInteractiveReview = async () => {
    if (!analysisId) return;
    const labeled = samples.filter((s) => s.reference_changed === "0" || s.reference_changed === "1");
    if (!labeled.length) {
      toast.error("Mark at least one sample as Changed or Unchanged before submitting.");
      return;
    }
    setSubmittingReview(true);
    try {
      const score = await terraApi.submitValidationReviews(
        analysisId,
        samples.map((s) => ({
          sample_id: s.sample_id,
          reference_changed: s.reference_changed,
          review_notes: s.review_notes,
        }))
      );
      if (!score.evaluated_samples) {
        toast.info("No eligible labels were provided. Validation is still pending.");
        return;
      }
      toast.success(`Validation completed on ${score.evaluated_samples} reviewed samples`);
      setReviewOpen(false);
      await loadValidation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit validation labels");
    } finally {
      setSubmittingReview(false);
    }
  };

  if (restoring || loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <SkeletonDashboard />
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

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <ErrorCard
          message={error ?? "Validation telemetry unavailable."}
          onRetry={() => void loadValidation()}
        />
      </div>
    );
  }

  const fmtPct = (v: number | null | undefined) => (v === null || v === undefined ? "N/A" : `${v}%`);
  const topMetrics = [
    { label: "Overall Accuracy", value: fmtPct(data.accuracy), icon: CheckCircle2, color: "text-[#00E5A0]" },
    { label: "Precision", value: fmtPct(data.precision), icon: Crosshair, color: "text-[#00C8FF]" },
    { label: "Recall", value: fmtPct(data.recall), icon: Target, color: "text-[#00E5A0]" },
    { label: "F1-Score", value: fmtPct(data.f1Score), icon: Gauge, color: "text-[#00C8FF]" },
    { label: "IoU", value: fmtPct(data.iou), icon: ShieldCheck, color: "text-[#00E5A0]" },
  ];

  const dq = data.dataQuality;
  const activeSample = samples[sampleIdx];
  const bounds = results.imageBounds;
  const samplePosition = bounds && activeSample ? {
    left: 100 * (activeSample.longitude - bounds.west) / (bounds.east - bounds.west) + "%",
    top: 100 * (bounds.north - activeSample.latitude) / (bounds.north - bounds.south) + "%",
  } : null;
  const labeledCount = samples.filter((s) => s.reference_changed === "0" || s.reference_changed === "1").length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Header + Action Controls */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]"
            >
              {data.status === "completed" ? "Validated" : "Pending Reference Labels"}
            </Badge>
            <Badge
              variant="outline"
              className="border-[#203047] bg-[#0B1220] font-mono text-[11px] text-[#00C8FF]"
            >
              n = {data.sampleCount} | skipped = {data.skippedCount ?? 0}
            </Badge>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Data Quality & Independent Reference Validation
          </h1>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <Cpu className="size-3.5 text-[#00C8FF]" />
            <span>
              {data.modelName} · {data.backbone} · {data.datasetName}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-400">{data.message}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p className="w-full text-xs text-slate-400">
            Check locations against independent evidence. In the CSV, set reference_changed to 1 for change,
            0 for no change, or leave it blank if unsure.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Reviewed CSV"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void handleUploadCsv(e.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!analysisId || terraApi.isMockMode()}
            onClick={() => void terraApi.downloadValidationTemplate(analysisId).catch(() => toast.error("Download failed. Please retry."))}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200"
          >
            <Download className="size-3.5" />
            <span>Reference CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!analysisId || terraApi.isMockMode()}
            onClick={() => void terraApi.downloadBlindReviewSheet(analysisId).catch(() => toast.error("Download failed. Please retry."))}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200"
          >
            <FileText className="size-3.5" />
            <span>Blind Review PDF</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!analysisId || uploading || terraApi.isMockMode()}
            onClick={() => fileInputRef.current?.click()}
            className="gap-1.5 border-[#00C8FF]/40 bg-[#00C8FF]/10 text-xs text-[#00C8FF]"
          >
            <Upload className="size-3.5" />
            <span>{uploading ? "Validating..." : "Upload CSV"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!analysisId || terraApi.isMockMode()}
            onClick={() => void handleStartInteractiveReview()}
            className="gap-1.5 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00E5A0]/90"
          >
            <ClipboardCheck className="size-3.5" />
            <span>Interactive Review</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadValidation()}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200"
          >
            <RefreshCw className="size-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Automatic Data Quality Panel (Clearly distinct from Reference Accuracy) */}
      {dq && (
        <Card className="border-[#203047] bg-[#0B1220]/90">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-[#00C8FF]">
                Automatic Data Quality Checks (Not Ground-Truth Accuracy)
              </CardTitle>
              <Badge
                variant="outline"
                className={cn(
                  "text-[10px] uppercase",
                  dq.status === "good"
                    ? "border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                )}
              >
                {dq.status}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Valid Coverage</p>
              <p className="mt-1 font-mono font-bold text-white">{dq.valid_coverage_pct ?? "N/A"}%</p>
            </div>
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Uncertain Share</p>
              <p className="mt-1 font-mono font-bold text-amber-300">{dq.uncertain_pct ?? "N/A"}%</p>
            </div>
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Avg DW Conf.</p>
              <p className="mt-1 font-mono font-bold text-[#00C8FF]">
                {dq.mean_confidence_after !== null && dq.mean_confidence_after !== undefined
                  ? `${(dq.mean_confidence_after * 100).toFixed(1)}%`
                  : "N/A"}
              </p>
            </div>
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Grid Alignment</p>
              <p className="mt-1 font-mono font-bold text-[#00E5A0]">
                {dq.alignment_ok ? "PASS" : "CHECK"}
              </p>
            </div>
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Area Invariants</p>
              <p className="mt-1 font-mono font-bold text-[#00E5A0]">
                {dq.area_invariants_ok ? "PASS" : "CHECK"}
              </p>
            </div>
            <div className="rounded-lg border border-[#203047] bg-[#111C2E]/70 p-2.5">
              <p className="text-slate-400">Matrix Check</p>
              <p className="mt-1 font-mono font-bold text-[#00E5A0]">
                {dq.matrix_consistent ? "PASS" : "CHECK"}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Interactive Blind Manual Review Drawer */}
      {reviewOpen && activeSample && (
        <Card className="border-[#00E5A0]/40 bg-[#0B1220]">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-white">
                Interactive Blind Review — Sample {sampleIdx + 1} / {samples.length} ({activeSample.sample_id})
              </CardTitle>
              <Badge variant="outline" className="border-[#00C8FF]/40 text-[#00C8FF]">
                Predictions Hidden · {labeledCount} Labeled
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1">
                <p className="text-xs text-slate-400">
                  Before ({obsDates.before_start ?? results.startYear} → {obsDates.before_end ?? ""})
                </p>
                {results.comparisonAssets.beforeImageUrl && (
                  <div className="relative mx-auto aspect-square w-full max-w-96 overflow-hidden rounded-lg bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={results.comparisonAssets.beforeImageUrl}
                      alt="Before satellite preview"
                      className="size-full"
                    />
                    {samplePosition && (
                      <span aria-label="Review location" role="img" style={samplePosition}
                        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-2 ring-black" />
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-xs text-slate-400">
                  After ({obsDates.after_start ?? results.endYear} → {obsDates.after_end ?? ""})
                </p>
                {results.comparisonAssets.afterImageUrl && (
                  <div className="relative mx-auto aspect-square w-full max-w-96 overflow-hidden rounded-lg bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={results.comparisonAssets.afterImageUrl}
                      alt="After satellite preview"
                      className="size-full"
                    />
                    {samplePosition && (
                      <span aria-label="Review location" role="img" style={samplePosition}
                        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-2 ring-black" />
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#203047] bg-[#111C2E]/70 p-3 text-xs">
              <span className="font-mono text-slate-200">
                Lat: {activeSample.latitude.toFixed(6)}° | Lon: {activeSample.longitude.toFixed(6)}°
              </span>
              <span className="text-slate-400">
                Current label:{" "}
                <strong className="text-white">
                  {activeSample.reference_changed === "1"
                    ? "Changed"
                    : activeSample.reference_changed === "0"
                      ? "Unchanged"
                      : "Unsure / Skipped"}
                </strong>
              </span>
            </div>

            <Input
              value={activeSample.review_notes}
              onChange={(e) =>
                setSamples((prev) =>
                  prev.map((s, idx) =>
                    idx === sampleIdx ? { ...s, review_notes: e.target.value } : s
                  )
                )
              }
              placeholder="Optional reviewer note..."
              className="border-[#203047] bg-[#060B14] text-xs text-white"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCurrentSampleLabel("1")}
                  className="bg-red-500 text-xs text-white hover:bg-red-500/90"
                >
                  Changed (1)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCurrentSampleLabel("0")}
                  className="bg-[#00E5A0] text-xs text-[#060B14] hover:bg-[#00E5A0]/90"
                >
                  Unchanged (0)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentSampleLabel("")}
                  className="border-[#203047] text-xs text-slate-300"
                >
                  Unsure / Skip
                </Button>
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={sampleIdx === 0}
                  onClick={() => setSampleIdx((i) => Math.max(0, i - 1))}
                  className="border-[#203047] text-xs"
                >
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReviewOpen(false)}
                  className="border-[#203047] text-xs"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={submittingReview || labeledCount === 0}
                  onClick={() => void handleSubmitInteractiveReview()}
                  className="bg-[#00C8FF] text-xs font-semibold text-[#060B14] hover:bg-[#00C8FF]/90"
                >
                  {submittingReview ? "Scoring..." : "Validate & Save Results"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5 Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {topMetrics.map((m) => {
          const Icon = m.icon;
          return (
            <Card key={m.label} className="border-[#203047] bg-[#111C2E]/85">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{m.label}</span>
                  <Icon className={cn("size-4", m.color)} />
                </div>
                <p className={cn("mt-2 font-mono text-2xl font-bold", m.color)}>
                  {m.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {data.sampleCount > 0
                    ? `Evaluated on ${data.sampleCount.toLocaleString()} reference samples`
                    : "Pending independent labels"}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Confusion Matrix + Limitations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Reference Confusion Matrix (n = {data.sampleCount.toLocaleString()})
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[380px] space-y-2">
              {data.confusionMatrix.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Confusion matrix is unavailable until independent reference labels are submitted.
                  Use <strong>Interactive Review</strong> or upload a reviewed <strong>Reference CSV</strong>.
                </p>
              ) : (
                <>
                  <div
                    className="grid gap-1.5 text-center text-[11px] font-semibold text-slate-400"
                    style={{ gridTemplateColumns: `repeat(${data.classLabels.length + 1}, minmax(0, 1fr))` }}
                  >
                    <div className="text-left">True \ Pred</div>
                    {data.classLabels.map((lbl) => (
                      <div key={lbl}>{lbl}</div>
                    ))}
                  </div>
                  {data.confusionMatrix.map((row, rowIdx) => (
                    <div
                      key={data.classLabels[rowIdx]}
                      className="grid items-center gap-1.5 text-xs"
                      style={{ gridTemplateColumns: `repeat(${row.length + 1}, minmax(0, 1fr))` }}
                    >
                      <div className="font-medium text-slate-200">
                        {data.classLabels[rowIdx]}
                      </div>
                      {row.map((cell, colIdx) => (
                        <div
                          key={`${rowIdx}-${colIdx}`}
                          className={cn(
                            "rounded-lg border py-2.5 text-center font-mono text-xs",
                            matrixCellStyle(cell, rowIdx === colIdx)
                          )}
                        >
                          {cell}
                        </div>
                      ))}
                    </div>
                  ))}
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-white">
              <AlertCircle className="size-4 text-amber-400" />
              <span>Dataset Limitations & Mitigation Controls</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.limitations.map((lim) => (
              <div
                key={lim.title}
                className="rounded-xl border border-[#203047] bg-[#0B1220]/90 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">
                    {lim.title}
                  </h3>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      lim.severity === "High"
                        ? "border-red-500/40 bg-red-500/15 text-red-400"
                        : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    )}
                  >
                    {lim.severity} Risk
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {lim.description}
                </p>
                <p className="mt-2 text-xs text-[#00E5A0]">
                  <strong>Mitigation:</strong> {lim.mitigation}
                </p>
              </div>
            ))}
            {data.limitations.length === 0 && (
              <p className="text-sm text-slate-400">
                Sample-level validation measures agreement only on independently reviewed locations.
                Dynamic World V1 is a pretrained external model, not ground truth.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Render per-class chart only when genuinely supplied */}
      {data.perClassMetrics.length > 0 && (
        <Card className="border-[#203047] bg-[#111C2E]/85">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Per-Class Precision, F1 & IoU (%)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.perClassMetrics}>
                <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                <XAxis dataKey="className" stroke="#94A3B8" fontSize={10} tickLine={false} />
                <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1220",
                    borderColor: "#203047",
                    borderRadius: "10px",
                    color: "#F8FAFC",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="precision" name="Precision" fill="#00C8FF" radius={[4, 4, 0, 0]} />
                <Bar dataKey="f1" name="F1-Score" fill="#00E5A0" radius={[4, 4, 0, 0]} />
                <Bar dataKey="iou" name="IoU" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
    </motion.div>
  );
}
