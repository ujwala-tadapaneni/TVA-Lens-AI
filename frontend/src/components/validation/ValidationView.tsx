"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useTerraStore } from "@/store/useTerraStore";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Crosshair,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Target,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ErrorCard } from "@/components/shared/ErrorCard";
import { SkeletonDashboard } from "@/components/shared/SkeletonDashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAnalysisRestore } from "@/hooks/useAnalysisRestore";
import { terraApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ValidationMetrics } from "@/types";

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
  const { restoring, restoreError, retryRestore } = useAnalysisRestore();
  const [data, setData] = useState<ValidationMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const topMetrics = [
    { label: "Overall Accuracy", value: data.accuracy === null ? "Unavailable" : `${data.accuracy}%`, icon: CheckCircle2, color: "text-[#00E5A0]" },
    { label: "Precision", value: data.precision === null ? "Unavailable" : `${data.precision}%`, icon: Crosshair, color: "text-[#00C8FF]" },
    { label: "Recall", value: data.recall === null ? "Unavailable" : `${data.recall}%`, icon: Target, color: "text-[#00E5A0]" },
    { label: "F1-Score", value: data.f1Score === null ? "Unavailable" : `${data.f1Score}%`, icon: Gauge, color: "text-[#00C8FF]" },
    { label: "IoU", value: data.iou === null ? "Unavailable" : `${data.iou}%`, icon: ShieldCheck, color: "text-[#00E5A0]" },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]"
            >
              Reference Validation
            </Badge>
            <Badge
              variant="outline"
              className="border-[#203047] bg-[#0B1220] font-mono text-[11px] text-[#00C8FF]"
            >
              Cohen&apos;s κ = {data.kappa ?? "Unavailable"}
            </Badge>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Model Validation & Ground-Truth Audit
          </h1>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <Cpu className="size-3.5 text-[#00C8FF]" />
            <span>
              {data.modelName} · {data.backbone} · {data.datasetName}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-400">{data.message}</p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadValidation()}
          className="gap-1.5 self-start border-[#203047] bg-[#0B1220] text-xs text-slate-200 md:self-auto"
        >
          <RefreshCw className="size-3.5" />
          <span>Refresh Validation</span>
        </Button>
      </div>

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
                    : "No reference labels evaluated"}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Confusion Matrix + Per-Class Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Reference Confusion Matrix (n = {data.sampleCount.toLocaleString()})
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[460px] space-y-2">
              {data.confusionMatrix.length === 0 && (
                <p className="py-8 text-center text-sm text-slate-400">
                  Confusion matrix is unavailable until reference labels are evaluated.
                </p>
              )}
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
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Per-Class Precision, F1 & IoU (%)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[310px]">
            {data.perClassMetrics.length === 0 ? (
              <div className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-400">
                Per-class metrics are not provided by the binary validation endpoint.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.perClassMetrics}>
                <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                <XAxis
                  dataKey="className"
                  stroke="#94A3B8"
                  fontSize={10}
                  tickLine={false}
                />
                <YAxis
                  domain={[75, 100]}
                  stroke="#94A3B8"
                  fontSize={11}
                  tickLine={false}
                />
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
            )}
          </CardContent>
        </Card>
      </div>

      {/* Training Convergence + Dataset Limitations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Training & Validation IoU Convergence
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[290px]">
            {data.epochCurve.length === 0 ? (
              <div className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-400">
                Training history is not available from this analysis endpoint.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.epochCurve}>
                <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                <XAxis dataKey="epoch" stroke="#94A3B8" fontSize={11} />
                <YAxis domain={[55, 100]} stroke="#94A3B8" fontSize={11} />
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
                <Line
                  type="monotone"
                  dataKey="trainIoU"
                  name="Train IoU (%)"
                  stroke="#00C8FF"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="valIoU"
                  name="Val IoU (%)"
                  stroke="#00E5A0"
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="f1"
                  name="Val F1 (%)"
                  stroke="#F59E0B"
                  strokeWidth={2}
                />
              </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-7">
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
                No validation limitations were returned by the backend.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
