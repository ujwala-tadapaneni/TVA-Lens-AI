"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileCode2, FileText, Loader2 } from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { Button } from "@/components/ui/button";
import { terraApi, type HistoryPage } from "@/lib/api";

export default function AccountReportsPage() {
  const [items, setItems] = useState<HistoryPage["analyses"]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    terraApi
      .history(0, { status: "completed" })
      .then((page) => {
        if (active) setItems(page.analyses);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load reports.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AccountShell
      title="My Reports"
      subtitle="Download private PDF assessment reports, CSV summaries, and JSON exports for completed analyses."
    >
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading reports...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#203047] bg-[#0B1220] p-10 text-center">
          <p className="text-sm font-medium text-white">No reports available yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Complete an analysis to generate downloadable PDF, CSV, and JSON reports.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <div
              key={item.analysis_id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-[#203047] bg-[#0B1220] p-5"
            >
              <div>
                <p className="text-sm font-semibold text-white">{item.location}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {item.start_year}–{item.end_year} · {item.mode}
                </p>
                <p className="mt-1 font-mono text-[10px] text-slate-500">
                  Generated {new Date(item.finished_at ?? item.created_at).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/reports?analysisId=${encodeURIComponent(item.analysis_id)}`}>
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00cf91]"
                  >
                    <ExternalLink className="size-3.5" /> View
                  </Button>
                </Link>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void terraApi.download(item.analysis_id, "pdf")}
                  className="h-8 gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                >
                  <FileText className="size-3.5" /> PDF
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void terraApi.downloadCsv(item.analysis_id)}
                  className="h-8 gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                >
                  <Download className="size-3.5" /> CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void terraApi.downloadJson(item.analysis_id)}
                  className="h-8 gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                >
                  <FileCode2 className="size-3.5" /> JSON
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </AccountShell>
  );
}
