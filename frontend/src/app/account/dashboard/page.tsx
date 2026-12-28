"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  FileText,
  Globe2,
  History,
  Loader2,
  MapPin,
  Plus,
} from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { terraApi, type HistoryPage } from "@/lib/api";
import type { SavedLocation } from "@/types";

interface SummaryData {
  total_analyses: number;
  total_reports: number;
  saved_locations_count: number;
  completed_validations: number;
  cumulative_area_analyzed_km2: number;
  area_note: string;
  most_recent_analysis: HistoryPage["analyses"][number] | null;
  recent_analyses: HistoryPage["analyses"];
  saved_locations: SavedLocation[];
}

export default function AccountDashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [displayName, setDisplayName] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([terraApi.getAccountSummary(), terraApi.getProfile()])
      .then(([s, p]) => {
        if (!active) return;
        setSummary(s);
        const fallback =
          (user?.user_metadata?.full_name as string | undefined) ??
          user?.email?.split("@")[0] ??
          "Researcher";
        setDisplayName((p.full_name || fallback).trim().split(" ")[0]);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load your dashboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const firstName = displayName || "Researcher";

  return (
    <AccountShell
      title={`Welcome back, ${firstName}`}
      subtitle="Your private overview of satellite analyses, saved regions, reports, and validations."
      actions={
        <Link href="/analysis">
          <Button className="gap-2 bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
            <Plus className="size-4" />
            New Analysis
          </Button>
        </Link>
      }
    >
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading your workspace...
        </div>
      ) : summary ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[
              { label: "Total Analyses", value: summary.total_analyses, icon: History, accent: "text-[#00C8FF]" },
              { label: "Saved Locations", value: summary.saved_locations_count, icon: Bookmark, accent: "text-[#00E5A0]" },
              { label: "Generated Reports", value: summary.total_reports, icon: FileText, accent: "text-[#00C8FF]" },
              { label: "Completed Validations", value: summary.completed_validations, icon: CheckCircle2, accent: "text-[#00E5A0]" },
              {
                label: "Cumulative Area Analyzed",
                value: `${summary.cumulative_area_analyzed_km2.toFixed(2)} km²`,
                icon: Globe2,
                accent: "text-[#00C8FF]",
                note: summary.area_note,
              },
              {
                label: "Most Recent Run",
                value: summary.most_recent_analysis
                  ? summary.most_recent_analysis.location
                  : "None yet",
                icon: Clock,
                accent: "text-[#00E5A0]",
                note: summary.most_recent_analysis
                  ? `${summary.most_recent_analysis.start_year}–${summary.most_recent_analysis.end_year}`
                  : "Start your first analysis",
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="rounded-xl border border-[#203047] bg-[#0B1220] p-4"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-400">{card.label}</p>
                    <Icon className={`size-4 ${card.accent}`} />
                  </div>
                  <p className="mt-2 truncate text-2xl font-bold text-white">{card.value}</p>
                  {card.note && <p className="mt-1 truncate text-[11px] text-slate-500">{card.note}</p>}
                </div>
              );
            })}
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <div className="rounded-xl border border-[#203047] bg-[#0B1220] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Recent Analyses</h2>
                <Link
                  href="/account/history"
                  className="inline-flex items-center gap-1 text-xs text-[#00C8FF] hover:underline"
                >
                  View all <ArrowRight className="size-3" />
                </Link>
              </div>
              {summary.recent_analyses.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#203047] p-6 text-center">
                  <p className="text-sm text-slate-300">No analyses yet</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Run your first Sentinel-2 land transformation analysis to see it here.
                  </p>
                  <Link href="/analysis" className="mt-3 inline-block">
                    <Button size="sm" className="bg-[#00E5A0] text-[#060B14] hover:bg-[#00cf91]">
                      Launch GIS Workspace
                    </Button>
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-[#203047]">
                  {summary.recent_analyses.map((item) => (
                    <li key={item.analysis_id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-white">{item.location}</p>
                        <p className="text-xs text-slate-400">
                          {item.start_year}–{item.end_year} · {item.status} · {item.mode}
                        </p>
                      </div>
                      <Link href={`/analysis?analysisId=${encodeURIComponent(item.analysis_id)}`}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                        >
                          Open
                        </Button>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[#203047] bg-[#0B1220] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Saved Locations</h2>
                <Link
                  href="/account/saved-locations"
                  className="inline-flex items-center gap-1 text-xs text-[#00C8FF] hover:underline"
                >
                  Manage <ArrowRight className="size-3" />
                </Link>
              </div>
              {summary.saved_locations.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#203047] p-6 text-center">
                  <p className="text-sm text-slate-300">No saved locations yet</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Bookmark a radius or polygon AOI from the GIS workspace for quick repeat monitoring.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#203047]">
                  {summary.saved_locations.map((loc) => (
                    <li key={loc.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium text-white">
                          <MapPin className="size-3.5 text-[#00E5A0]" />
                          {loc.custom_name || loc.location_name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)} · {loc.selection_type}
                        </p>
                      </div>
                      <Link
                        href={`/analysis?lat=${encodeURIComponent(String(loc.latitude))}&lon=${encodeURIComponent(String(loc.longitude))}`}
                      >
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                        >
                          Monitor
                        </Button>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </AccountShell>
  );
}
