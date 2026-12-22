"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowUpRight,
  Building2,
  Droplets,
  Globe2,
  RefreshCw,
  Sprout,
  Trees,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { terraApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

function heatCellClass(value: number, isDiagonal: boolean): string {
  if (isDiagonal) return "bg-[#00C8FF]/25 text-[#00C8FF] border-[#00C8FF]/40";
  if (value >= 15) return "bg-red-500/30 text-red-200 border-red-500/40";
  if (value >= 5) return "bg-amber-500/25 text-amber-200 border-amber-500/35";
  if (value >= 2) return "bg-[#00E5A0]/15 text-[#00E5A0] border-[#00E5A0]/25";
  return "bg-[#060B14]/80 text-slate-400 border-[#203047]";
}

export function DashboardView() {
  const results = useTerraStore((s) => s.results);
  const analysisId = useTerraStore((s) => s.analysisId);
  const setAnalysisResults = useTerraStore((s) => s.setAnalysisResults);
  const setSelectedHotspotId = useTerraStore((s) => s.setSelectedHotspotId);
  const setMapState = useTerraStore((s) => s.setMapState);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const syncResults = async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await terraApi.results(analysisId);
      setAnalysisResults(fresh);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch analytics telemetry."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <SkeletonDashboard />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <ErrorCard message={error} onRetry={() => void syncResults()} />
      </div>
    );
  }

  const { metrics, classDistribution, annualTrend, transitionMatrix, hotspots } =
    results;

  const kpiCards = [
    {
      label: "Total Area",
      value: `${metrics.totalAreaSqKm} km²`,
      sub: `${results.location.name} AOI`,
      icon: Globe2,
      color: "text-white",
    },
    {
      label: "Changed Area",
      value: `${metrics.changedAreaSqKm} km²`,
      sub: `${metrics.changedAreaPct}% transformed`,
      icon: Activity,
      color: "text-[#00C8FF]",
    },
    {
      label: "Vegetation Loss",
      value: `-${metrics.vegetationLossSqKm} km²`,
      sub: `-${metrics.vegetationLossPct}% canopy delta`,
      icon: Trees,
      color: "text-[#00E5A0]",
    },
    {
      label: "Urban Expansion",
      value: `+${metrics.urbanExpansionSqKm} km²`,
      sub: `+${metrics.urbanExpansionPct}% built-up`,
      icon: Building2,
      color: "text-red-400",
    },
    {
      label: "Water Loss",
      value: `-${metrics.waterLossSqKm} km²`,
      sub: `-${metrics.waterLossPct}% surface water`,
      icon: Droplets,
      color: "text-[#00C8FF]",
    },
    {
      label: "Agriculture Loss",
      value: `-${metrics.agricultureLossSqKm} km²`,
      sub: `-${metrics.agricultureLossPct}% cropland`,
      icon: Sprout,
      color: "text-amber-400",
    },
  ];

  const barChartData = classDistribution.map((c) => ({
    name: c.label.split(" ")[0],
    area: c.areaSqKm,
    changePct: c.changePct,
    color: c.color,
  }));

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
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="border-[#00C8FF]/40 bg-[#00C8FF]/10 text-[#00C8FF]"
            >
              Environmental Analytics
            </Badge>
            <span className="font-mono text-xs text-slate-400">
              {results.analysisId}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {results.location.name} Transformation Dashboard ({results.startYear}–
            {results.endYear})
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void syncResults()}
            className="gap-1.5 border-[#203047] bg-[#0B1220] text-xs text-slate-200"
          >
            <RefreshCw className="size-3.5" />
            <span>Refresh Data</span>
          </Button>
          <Link href="/reports">
            <Button
              size="sm"
              className="gap-1.5 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00E5A0]/90"
            >
              <span>Generate Report</span>
              <ArrowUpRight className="size-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      {/* 6 Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              className="border-[#203047] bg-[#111C2E]/85 transition-colors hover:border-[#00E5A0]/40"
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{kpi.label}</span>
                  <Icon className={cn("size-4", kpi.color)} />
                </div>
                <p className={cn("mt-2 font-mono text-xl font-bold", kpi.color)}>
                  {kpi.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">{kpi.sub}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Charts Row 1: Donut + Bar */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Land Cover Share ({results.endYear})
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={classDistribution}
                  dataKey="areaSqKm"
                  nameKey="label"
                  innerRadius={62}
                  outerRadius={98}
                  paddingAngle={3}
                  stroke="#060B14"
                  strokeWidth={2}
                >
                  {classDistribution.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1220",
                    borderColor: "#203047",
                    borderRadius: "10px",
                    color: "#F8FAFC",
                    fontSize: "12px",
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: "11px", color: "#94A3B8" }}
                />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Class Area (km²) & Net Change (%)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                <XAxis
                  dataKey="name"
                  stroke="#94A3B8"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1220",
                    borderColor: "#203047",
                    borderRadius: "10px",
                    color: "#F8FAFC",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="area" name="Area (km²)" radius={[6, 6, 0, 0]}>
                  {barChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row 2: Line Chart + Transition Matrix Heatmap */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Multi-Year Land Cover Trajectory (km²)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[310px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={annualTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#203047" />
                <XAxis
                  dataKey="year"
                  stroke="#94A3B8"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} />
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
                  dataKey="vegetation"
                  name="Vegetation"
                  stroke="#00E5A0"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="urban"
                  name="Urban"
                  stroke="#EF4444"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="agriculture"
                  name="Agriculture"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="water"
                  name="Water"
                  stroke="#00C8FF"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Heatmap-style Transition Matrix */}
        <Card className="border-[#203047] bg-[#111C2E]/85 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-white">
              Class-to-Class Transition Matrix (% Retention & Shift)
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <div className="min-w-[460px] space-y-2">
              <div className="grid grid-cols-6 gap-1.5 text-center text-[11px] font-semibold text-slate-400">
                <div className="text-left">From \ To</div>
                <div>Veg</div>
                <div>Urban</div>
                <div>Water</div>
                <div>Agro</div>
                <div>Barren</div>
              </div>
              {transitionMatrix.map((row) => {
                const cols: { key: keyof typeof row; val: number }[] = [
                  { key: "vegetation", val: row.vegetation },
                  { key: "urban", val: row.urban },
                  { key: "water", val: row.water },
                  { key: "agriculture", val: row.agriculture },
                  { key: "barren", val: row.barren },
                ];
                return (
                  <div
                    key={row.from}
                    className="grid grid-cols-6 items-center gap-1.5 text-xs"
                  >
                    <div className="font-medium text-slate-200">
                      {row.fromLabel}
                    </div>
                    {cols.map((col) => {
                      const isDiag = row.from === col.key;
                      return (
                        <div
                          key={col.key}
                          className={cn(
                            "rounded-lg border py-2.5 text-center font-mono text-[11px] font-semibold",
                            heatCellClass(col.val, isDiag)
                          )}
                        >
                          {col.val.toFixed(1)}%
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Hotspot Table */}
      <Card className="border-[#203047] bg-[#111C2E]/85">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold text-white">
            Prioritized Environmental Change Hotspots
          </CardTitle>
          <span className="text-xs text-slate-400">
            Click inspect to focus on map
          </span>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className="border-[#203047] hover:bg-transparent">
                <TableHead className="text-slate-400">Zone</TableHead>
                <TableHead className="text-slate-400">Transition</TableHead>
                <TableHead className="text-slate-400">Area</TableHead>
                <TableHead className="text-slate-400">NDVI Δ</TableHead>
                <TableHead className="text-slate-400">Confidence</TableHead>
                <TableHead className="text-slate-400">Severity</TableHead>
                <TableHead className="text-right text-slate-400">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hotspots.map((hs) => (
                <TableRow
                  key={hs.id}
                  className="border-[#203047]/80 hover:bg-[#0B1220]/70"
                >
                  <TableCell className="font-medium text-white">
                    {hs.zoneName}
                  </TableCell>
                  <TableCell className="text-xs text-[#00E5A0]">
                    {hs.transitionType}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-200">
                    {hs.areaSqKm} km²
                  </TableCell>
                  <TableCell className="font-mono text-xs text-amber-400">
                    {hs.ndviDelta}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[#00C8FF]">
                    {Math.round(hs.confidence * 100)}%
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        hs.severity === "Critical"
                          ? "border-red-500/40 bg-red-500/15 text-red-400"
                          : hs.severity === "High"
                            ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                            : "border-[#00C8FF]/40 bg-[#00C8FF]/15 text-[#00C8FF]"
                      )}
                    >
                      {hs.severity}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href="/analysis"
                      onClick={() => {
                        setSelectedHotspotId(hs.id);
                        setMapState({
                          longitude: hs.coordinates[0],
                          latitude: hs.coordinates[1],
                          zoom: 13,
                        });
                      }}
                    >
                      <Button
                        variant="outline"
                        size="xs"
                        className="border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:border-[#00E5A0]/50 hover:text-[#00E5A0]"
                      >
                        Inspect
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </motion.div>
  );
}
