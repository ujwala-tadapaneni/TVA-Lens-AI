"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  Loader2,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { Button } from "@/components/ui/button";
import { terraApi, type HistoryPage } from "@/lib/api";

export default function AccountHistoryPage() {
  const [items, setItems] = useState<HistoryPage["analyses"]>([]);
  const [count, setCount] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset = 0, append = false) => {
      setLoading(true);
      setError(null);
      try {
        const page = await terraApi.history(offset, { search, status, mode });
        setCount(page.count);
        setNextOffset(page.next_offset);
        setItems((prev) => (append ? [...prev, ...page.analyses] : page.analyses));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load your analyses.");
      } finally {
        setLoading(false);
      }
    },
    [mode, search, status]
  );

  useEffect(() => {
    void load(0, false);
  }, [load]);

  const handleRename = async (item: HistoryPage["analyses"][number]) => {
    const next = window.prompt("Rename analysis location:", item.location);
    if (!next || !next.trim() || next.trim() === item.location) return;
    setBusyId(item.analysis_id);
    try {
      await terraApi.renameHistory(item.analysis_id, next.trim());
      setItems((prev) =>
        prev.map((row) =>
          row.analysis_id === item.analysis_id ? { ...row, location: next.trim() } : row
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: HistoryPage["analyses"][number]) => {
    if (!window.confirm(`Delete analysis "${item.location}" (${item.analysis_id})? This cannot be undone.`)) {
      return;
    }
    setBusyId(item.analysis_id);
    try {
      await terraApi.deleteHistory(item.analysis_id);
      setItems((prev) => prev.filter((row) => row.analysis_id !== item.analysis_id));
      setCount((c) => Math.max(0, c - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AccountShell
      title="My Analyses"
      subtitle={`Browse, search, rename, export, or reopen your ${count} private analysis records.`}
    >
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#203047] bg-[#0B1220] p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by location..."
            className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] pr-3 pl-9 text-xs text-white outline-none focus:border-[#00E5A0]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-slate-200 outline-none"
        >
          <option value="">All statuses</option>
          <option value="completed">Completed</option>
          <option value="processing">Processing</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          className="h-9 rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-slate-200 outline-none"
        >
          <option value="">All sources</option>
          <option value="earthengine">Earth Engine</option>
          <option value="simulated">Simulated</option>
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading analysis history...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#203047] bg-[#0B1220] p-10 text-center">
          <p className="text-sm font-medium text-white">No matching analyses</p>
          <p className="mt-1 text-xs text-slate-400">
            Run a satellite analysis or adjust your search filters.
          </p>
          <Link href="/analysis" className="mt-4 inline-block">
            <Button className="bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
              Start Analysis
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.analysis_id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#203047] bg-[#0B1220] p-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-white">{item.location}</p>
                  <span className="rounded border border-[#203047] bg-[#111C2E] px-1.5 py-0.5 text-[10px] text-slate-300 uppercase">
                    {item.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {item.start_year}–{item.end_year} · {item.mode} ·{" "}
                  {typeof item.changed_area_km2 === "number"
                    ? `${item.changed_area_km2.toFixed(4)} km² changed`
                    : "Pending metrics"}
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  ID: {item.analysis_id} · {new Date(item.created_at).toLocaleString()}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Link href={`/analysis?analysisId=${encodeURIComponent(item.analysis_id)}`}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                  >
                    <ExternalLink className="size-3.5" /> Open
                  </Button>
                </Link>
                {item.status === "completed" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void terraApi.download(item.analysis_id, "pdf")}
                      className="h-8 gap-1 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                    >
                      <FileText className="size-3.5" /> PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void terraApi.downloadCsv(item.analysis_id)}
                      className="h-8 gap-1 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                    >
                      <Download className="size-3.5" /> CSV
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void terraApi.download(item.analysis_id, "zip")}
                      className="h-8 gap-1 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
                    >
                      <FileArchive className="size-3.5" /> ZIP
                    </Button>
                  </>
                )}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={busyId === item.analysis_id}
                  onClick={() => void handleRename(item)}
                  aria-label="Rename analysis"
                  className="text-slate-400 hover:text-white"
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={busyId === item.analysis_id}
                  onClick={() => void handleDelete(item)}
                  aria-label="Delete analysis"
                  className="text-slate-400 hover:text-red-400"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}

          {nextOffset !== null && (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                onClick={() => void load(nextOffset, true)}
                disabled={loading}
                className="border-[#203047] bg-[#0B1220] text-xs text-slate-200 hover:bg-[#111C2E]"
              >
                {loading ? <Loader2 className="mr-2 size-3.5 animate-spin" /> : null}
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </AccountShell>
  );
}
