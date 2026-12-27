"use client";

import { formatChangeArea } from "@/lib/utils";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Printer,
  ShieldCheck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/BrandLogo";
import { ErrorCard } from "@/components/shared/ErrorCard";
import { SkeletonDashboard } from "@/components/shared/SkeletonDashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useAnalysisRestore } from "@/hooks/useAnalysisRestore";
import { terraApi } from "@/lib/api";
import { useTerraStore } from "@/store/useTerraStore";
import type { AnalysisResult, ReportPayload } from "@/types";

export function ReportsView() {
  const results = useTerraStore((s) => s.results);
  const { restoring, restoreError, retryRestore } = useAnalysisRestore();
  if (restoring) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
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

  if (!results.analysisId) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center text-slate-300">
        <Link href="/analysis" className="text-[#00E5A0] underline">Run an analysis</Link> to generate a report.
      </div>
    );
  }
  return <ReportPreview key={results.analysisId} results={results} />;
}

function ReportPreview({ results }: { results: AnalysisResult }) {
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!results.analysisId) {
      setLoading(false);
      setError("Run an analysis before generating a report.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = await terraApi.report(results);
      setReport(payload);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to compile report preview."
      );
    } finally {
      setLoading(false);
    }
  }, [results]);

  useEffect(() => {
    if (!results.analysisId) {
      return;
    }
    let active = true;
    terraApi
      .report(results)
      .then((payload) => {
        if (active) {
          setReport(payload);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to compile report preview."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [results]);

  const handlePrintOrPdf = (kind: "pdf" | "print") => {
    if (!results.analysisId) {
      toast.error("No analysis report is available");
      return;
    }
    if (kind === "pdf") {
      void terraApi
        .download(results.analysisId, "pdf")
        .catch(() => toast.error("PDF download failed. Check your session and retry."));
      return;
    }
    window.print();
  };

  const handleDownloadCsv = () => {
    if (!report) return;
    const { analysis } = report;
    const rows: string[] = [
      "Section,Metric,Value,Unit",
      `Summary,Analysis ID,${analysis.analysisId},ID`,
      `Summary,Location,"${analysis.location.name}",Region`,
      `Summary,AOI Type,${analysis.analysisSelection?.mode ?? "unavailable"},Type`,
      `Summary,Selected AOI Area,${analysis.analysisSelection?.areaSqKm ?? analysis.metrics.totalAreaSqKm},sq km`,
      `Summary,AOI Center,"${analysis.analysisSelection?.latitude ?? analysis.location.latitude},${analysis.analysisSelection?.longitude ?? analysis.location.longitude}",Latitude longitude`,
      ...(analysis.analysisSelection?.mode === "radius"
        ? [`Summary,AOI Radius,${analysis.analysisSelection.radiusKm},km`]
        : []),
      `Summary,Window,${analysis.startYear}-${analysis.endYear},Years`,
      `Summary,Total Area,${analysis.metrics.totalAreaSqKm},sq km`,
      `Summary,Changed Area,${analysis.metrics.changedAreaSqKm},sq km`,
      `Summary,Vegetation Loss,-${analysis.metrics.vegetationLossSqKm},sq km`,
      `Summary,Urban Expansion,+${analysis.metrics.urbanExpansionSqKm},sq km`,
      `Summary,Water Loss,-${analysis.metrics.waterLossSqKm},sq km`,
      `Summary,Agriculture Loss,-${analysis.metrics.agricultureLossSqKm},sq km`,
      "",
      "Land Class,Area (sq km),Share (%),Change (%)",
      ...analysis.classDistribution.map(
        (c) => `"${c.label}",${c.areaSqKm},${c.sharePct},${c.changePct}`
      ),
      "",
      "Hotspot Zone,Transition,Area (sq km),Severity,Confidence",
      ...analysis.hotspots.map(
        (h) =>
          `"${h.zoneName}","${h.transitionType}",${h.areaSqKm},${h.severity},${h.confidence === null ? "Unavailable" : `${Math.round(h.confidence * 100)}%`}`
      ),
    ];

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${report.reportId.toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("CSV dataset exported", {
      description: `${report.reportId.toLowerCase()}.csv downloaded.`,
    });
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <SkeletonDashboard />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <ErrorCard
          message={error ?? "Report preview unavailable."}
          onRetry={() => void loadReport()}
        />
      </div>
    );
  }

  const { analysis } = report;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Action Toolbar (Hidden during Print) */}
      <div className="no-print flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <Badge
            variant="outline"
            className="border-[#00E5A0]/40 bg-[#00E5A0]/10 text-[#00E5A0]"
          >
            Audit-Ready Deliverable
          </Badge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Environmental Intelligence Report Preview
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            onClick={() => handlePrintOrPdf("pdf")}
            className="gap-1.5 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00E5A0]/90"
          >
            <FileDown className="size-4" />
            <span>Download PDF</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => handlePrintOrPdf("print")}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200 hover:border-[#00C8FF]/50"
          >
            <Printer className="size-4" />
            <span>Print</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadCsv}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200 hover:border-[#00E5A0]/50"
          >
            <Download className="size-4" />
            <span>Download CSV</span>
          </Button>
        </div>
      </div>

      {/* Printable Report Document Surface */}
      <Card className="print-surface border-[#203047] bg-[#0B1220] shadow-2xl">
        <CardHeader className="border-b border-[#203047] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3">
              <BrandLogo className="no-print" />
              <div>
                <p className="font-mono text-xs font-semibold text-[#00E5A0]">
                  REPORT ID: {report.reportId}
                </p>
                <CardTitle className="mt-1 text-xl font-bold text-white sm:text-2xl">
                  {report.title}
                </CardTitle>
                <p className="mt-1 text-xs text-slate-400">
                  Prepared for: {report.preparedFor}
                </p>
              </div>
            </div>
            <div className="space-y-1 text-left font-mono text-xs text-slate-400 sm:text-right">
              <p>
                AOI: {analysis.location.latitude.toFixed(4)}°N,{" "}
                {analysis.location.longitude.toFixed(4)}°E
              </p>
              <p>
                Window: {analysis.startYear} – {analysis.endYear}
              </p>
              <p>Source: {analysis.satelliteSource}</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-8 p-6 sm:p-8">
          {/* Executive Summary */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-wider text-[#00C8FF] uppercase">
              <FileText className="size-4" />
              Executive Summary
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              {report.executiveSummary}
            </p>
          </section>

          <Separator className="bg-[#203047]" />

          {/* Statistics Grid */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold tracking-wider text-[#00E5A0] uppercase">
              Quantitative Change Statistics
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Total AOI</p>
                <p className="mt-1 font-mono text-base font-bold text-white">
                  {analysis.metrics.totalAreaSqKm} km²
                </p>
              </div>
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Changed Area</p>
                <p className="mt-1 font-mono text-base font-bold text-[#00C8FF]">
                  {formatChangeArea(analysis.metrics.changedAreaSqKm, analysis.metrics.confidentAreaSqKm ?? analysis.metrics.validAreaSqKm)}
                </p>
              </div>
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Vegetation Loss</p>
                <p className="mt-1 font-mono text-base font-bold text-[#00E5A0]">
                  -{analysis.metrics.vegetationLossSqKm} km²
                </p>
              </div>
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Urban Growth</p>
                <p className="mt-1 font-mono text-base font-bold text-red-400">
                  +{analysis.metrics.urbanExpansionSqKm} km²
                </p>
              </div>
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Water Loss</p>
                <p className="mt-1 font-mono text-base font-bold text-[#00C8FF]">
                  -{analysis.metrics.waterLossSqKm} km²
                </p>
              </div>
              <div className="rounded-xl border border-[#203047] bg-[#111C2E]/80 p-3">
                <p className="text-[11px] text-slate-400">Agro Loss</p>
                <p className="mt-1 font-mono text-base font-bold text-amber-400">
                  -{analysis.metrics.agricultureLossSqKm} km²
                </p>
              </div>
            </div>
          </section>

          {/* Satellite Imagery Captures */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold tracking-wider text-[#00C8FF] uppercase">
              Multi-Temporal Satellite Evidence
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="overflow-hidden rounded-xl border border-[#203047] bg-[#060B14]">
                <Image
                  src={analysis.comparisonAssets.beforeImageUrl}
                  alt={`Baseline ${analysis.startYear}`}
                  width={1200}
                  height={750}
                  unoptimized
                  className="aspect-[16/10] w-full object-contain"
                />
                <div className="p-2.5 text-xs font-medium text-slate-300">
                  Baseline Scene ({analysis.startYear})
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-[#203047] bg-[#060B14]">
                <Image
                  src={analysis.comparisonAssets.afterImageUrl}
                  alt={`Target ${analysis.endYear}`}
                  width={1200}
                  height={750}
                  unoptimized
                  className="aspect-[16/10] w-full object-contain"
                />
                <div className="p-2.5 text-xs font-medium text-[#00E5A0]">
                  Target Scene ({analysis.endYear})
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-[#203047] bg-[#060B14]">
                <div className="relative aspect-[16/10]">
                  <Image src={analysis.comparisonAssets.afterImageUrl} alt="" fill unoptimized className="object-contain" />
                  <Image src={analysis.comparisonAssets.changeOverlayUrl} alt="Detected changes" fill unoptimized className="object-contain [image-rendering:pixelated]" />
                </div>
                <div className="p-2.5 text-xs font-medium text-[#00C8FF]">
                  Detected change on the target scene
                </div>
              </div>
            </div>
          </section>

          {/* Embedded Report Charts */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-[#203047] bg-[#111C2E]/60 p-4">
              <h3 className="mb-3 text-xs font-semibold text-white">
                Land Cover Area Breakdown (km²)
              </h3>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.classDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                    <XAxis dataKey="key" stroke="#94A3B8" fontSize={11} />
                    <YAxis stroke="#94A3B8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0B1220",
                        borderColor: "#203047",
                        borderRadius: "8px",
                        fontSize: "11px",
                      }}
                    />
                    <Bar dataKey="areaSqKm" radius={[5, 5, 0, 0]}>
                      {analysis.classDistribution.map((entry) => (
                        <Cell key={entry.category ?? entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-[#203047] bg-[#111C2E]/60 p-4">
              <h3 className="mb-3 text-xs font-semibold text-white">
                Annual NDVI Biomass Trajectory
              </h3>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analysis.annualTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                    <XAxis dataKey="year" stroke="#94A3B8" fontSize={11} />
                    <YAxis stroke="#94A3B8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0B1220",
                        borderColor: "#203047",
                        borderRadius: "8px",
                        fontSize: "11px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="ndviMean"
                      name="Mean NDVI"
                      stroke="#00E5A0"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Detailed Per-Search Land-Cover & Hotspot Tables */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-[#203047] bg-[#111C2E]/60 p-4">
              <h3 className="mb-3 text-xs font-semibold tracking-wider text-[#00E5A0] uppercase">
                Detailed Land-Cover Class Breakdown
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="border-b border-[#203047] text-[10px] tracking-wider text-slate-400 uppercase">
                    <tr>
                      <th className="py-1.5 pr-2">Class</th>
                      <th className="py-1.5 px-2 text-right">Area (km²)</th>
                      <th className="py-1.5 px-2 text-right">Share (%)</th>
                      <th className="py-1.5 pl-2 text-right">Net Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#203047]/60 font-mono text-[11px]">
                    {analysis.classDistribution.map((cls) => (
                      <tr key={cls.key}>
                        <td className="flex items-center gap-2 py-2 pr-2 font-sans text-slate-200">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: cls.color }}
                          />
                          {cls.label}
                        </td>
                        <td className="py-2 px-2 text-right text-white">
                          {cls.areaSqKm.toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {cls.sharePct.toFixed(1)}%
                        </td>
                        <td
                          className={`py-2 pl-2 text-right ${
                            cls.changePct === null
                              ? "text-slate-400"
                              : cls.changePct >= 0
                                ? "text-red-400"
                                : "text-[#00E5A0]"
                          }`}
                        >
                          {cls.changePct === null
                            ? "—"
                            : `${cls.changePct >= 0 ? "+" : ""}${cls.changePct.toFixed(1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#203047] bg-[#111C2E]/60 p-4">
              <h3 className="mb-3 text-xs font-semibold tracking-wider text-[#00C8FF] uppercase">
                Detected Change Hotspots ({analysis.hotspots.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="border-b border-[#203047] text-[10px] tracking-wider text-slate-400 uppercase">
                    <tr>
                      <th className="py-1.5 pr-2">Zone</th>
                      <th className="py-1.5 px-2">Transition</th>
                      <th className="py-1.5 px-2 text-right">Area</th>
                      <th className="py-1.5 pl-2 text-right">Conf.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#203047]/60 text-[11px]">
                    {analysis.hotspots.map((hs) => (
                      <tr key={hs.id}>
                        <td className="py-2 pr-2 font-medium text-slate-200">
                          {hs.zoneName}
                        </td>
                        <td className="py-2 px-2 text-slate-400">
                          {hs.transitionType}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-white">
                          {hs.areaSqKm} km²
                        </td>
                        <td className="py-2 pl-2 text-right font-mono text-[#00E5A0]">
                          {hs.confidence === null
                            ? "—"
                            : `${Math.round(hs.confidence * 100)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Key Findings & Policy Recommendations */}
          <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-[#203047] bg-[#111C2E]/70 p-4">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#00E5A0] uppercase">
                <CheckCircle2 className="size-4" />
                Key Detected Findings
              </h3>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
                {report.keyFindings.map((finding) => (
                  <li key={finding} className="flex gap-2">
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#00E5A0]" />
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-[#203047] bg-[#111C2E]/70 p-4">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#00C8FF] uppercase">
                <ShieldCheck className="size-4" />
                Policy & Mitigation Actions
              </h3>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
                {report.recommendations.map((rec) => (
                  <li key={rec} className="flex gap-2">
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#00C8FF]" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Reference Validation Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#203047] pt-4 font-mono text-[11px] text-slate-400">
            <span>
              Reference validation · Accuracy{" "}
              {report.validationSnapshot.accuracy === null
                ? "Unavailable"
                : `${report.validationSnapshot.accuracy}%`}{" "}
              · F1{" "}
              {report.validationSnapshot.f1Score === null
                ? "Unavailable"
                : `${report.validationSnapshot.f1Score}%`}{" "}
              · IoU{" "}
              {report.validationSnapshot.iou === null
                ? "Unavailable"
                : `${report.validationSnapshot.iou}%`}
            </span>
            <span>Generated {new Date(report.generatedAt).toLocaleDateString()}</span>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
