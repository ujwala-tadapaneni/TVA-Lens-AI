"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  FileText,
  History,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cloud, supabase } from "@/lib/supabase";
import { terraApi, type HistoryPage } from "@/lib/api";
import {
  createPolygonSelection,
  createRadiusSelection,
} from "@/lib/analysisSelection";
import { ACTIVE_ANALYSIS_STORAGE_KEY, useTerraStore } from "@/store/useTerraStore";
import type { AnalysisSelection, AnalyzeRequestPayload } from "@/types";

type HistoryFilters = {
  search: string;
  status: string;
  year: string;
  mode: string;
  selection_type: string;
};

const EMPTY_FILTERS: HistoryFilters = {
  search: "",
  status: "",
  year: "",
  mode: "",
  selection_type: "",
};

function clearAccount() {
  try {
    localStorage.removeItem(ACTIVE_ANALYSIS_STORAGE_KEY);
  } finally {
    window.location.replace("/analysis");
  }
}

function useHistoryAuth() {
  const path = usePathname();
  const [user, setUser] = useState<string | null | undefined>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let previous: string | null = null;
    const { data } = supabase.auth.onAuthStateChange((_, session) => {
      const next = session?.user.id ?? null;
      if (previous && previous !== next) {
        setUser(null);
        clearAccount();
        return;
      }
      previous = next;
      setUser(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: String(form.get("email")).trim(),
        password: String(form.get("password")),
      });
      if (error) setMessage(error.message);
    } catch {
      setMessage("Could not reach Supabase. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  };

  if (!cloud || path === "/") return { children: true as const, signIn };
  if (terraApi.isMockMode()) {
    return { children: false as const, view: <p className="p-8">Set NEXT_PUBLIC_USE_MOCK=false to enable saved analyses.</p> };
  }
  if (user === undefined) {
    const configured =
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return {
      children: false as const,
      view: <p className="p-8">{configured ? "Checking your session…" : "Check the Supabase frontend environment."}</p>,
    };
  }
  if (user) return { children: true as const, signIn };

  return {
    children: false as const,
    signIn,
    view: (
      <main className="grid min-h-screen place-items-center p-5">
        <form
          className="w-full max-w-sm space-y-5 rounded-2xl border border-[#203047] bg-[#0B1220] p-7 shadow-xl"
          onSubmit={signIn}
        >
          <p className="text-xs font-semibold tracking-widest text-[#00E5A0]">TVA LENS AI</p>
          <h1 className="text-2xl font-semibold">Sign in to your workspace</h1>
          <p className="text-sm text-slate-400">Save each analysis and reopen your maps and reports on any device.</p>
          {(["email", "password"] as const).map((name) => (
            <label className="block text-sm" key={name}>
              {name === "email" ? "Email" : "Password"}
              <input
                required
                type={name}
                name={name}
                autoComplete={name === "email" ? "email" : "current-password"}
                className="mt-2 block w-full rounded-lg border border-slate-700 bg-[#060B14] px-3 py-2 text-white focus:border-[#00E5A0]"
              />
            </label>
          ))}
          {message && <p role="alert" className="text-sm text-rose-300">{message}</p>}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-[#00E5A0] p-2.5 font-semibold text-slate-950 disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </main>
    ),
  };
}

export function HistoryAccess({ children }: { children: React.ReactNode }) {
  const auth = useHistoryAuth();
  return auth.children ? children : auth.view ?? null;
}

export function HistoryButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const beginAnalysis = useTerraStore((state) => state.beginAnalysis);
  const setAnalysisProgress = useTerraStore((state) => state.setAnalysisProgress);
  const setAnalysisResults = useTerraStore((state) => state.setAnalysisResults);
  const setAnalysisError = useTerraStore((state) => state.setAnalysisError);
  const setAnalysisSelection = useTerraStore((state) => state.setAnalysisSelection);
  const setYears = useTerraStore((state) => state.setYears);
  const setLatestAvailable = useTerraStore((state) => state.setLatestAvailable);
  const setMapState = useTerraStore((state) => state.setMapState);

  const load = useCallback(async (start: number, currentFilters = filters) => {
    setLoading(true);
    setError("");
    try {
      const year = currentFilters.year ? Number(currentFilters.year) : undefined;
      const next = await terraApi.history(start, {
        search: currentFilters.search.trim() || undefined,
        status: currentFilters.status || undefined,
        year,
        mode: currentFilters.mode || undefined,
        selection_type: currentFilters.selection_type || undefined,
      });
      setPage(next);
      setOffset(start);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load saved analyses.");
      setPage(null);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const refresh = () => {
      if (dialog.current?.open) void load(0);
    };
    window.addEventListener("terralens:analysis-finished", refresh);
    return () => window.removeEventListener("terralens:analysis-finished", refresh);
  }, [load]);

  if (!cloud) return null;

  async function download(id: string, kind: "pdf" | "zip" | "csv") {
    try {
      if (kind === "csv") await terraApi.downloadCsv(id);
      else await terraApi.download(id, kind);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : `${kind.toUpperCase()} download failed.`);
    }
  }

  function openRoute(path: string) {
    dialog.current?.close();
    router.push(path);
  }

  async function rerun(item: HistoryPage["analyses"][number]) {
    if (busyId) return;
    const geometry = item.request_data.geometry;
    const radiusKm = item.request_data.radius_km;
    let submittedRadius: number | null;
    let selection: AnalysisSelection;
    if (geometry) {
      submittedRadius = null;
      selection = createPolygonSelection({
        type: "Feature",
        properties: {},
        geometry,
      });
    } else {
      if (typeof radiusKm !== "number" || !Number.isFinite(radiusKm)) {
        toast.error("This saved request has no valid radius or polygon; it cannot be rerun.");
        return;
      }
      submittedRadius = radiusKm;
      selection = createRadiusSelection(
        item.request_data.latitude,
        item.request_data.longitude,
        radiusKm
      );
    }
    setBusyId(item.analysis_id);
    const payload: AnalyzeRequestPayload = {
      locationId: `history-${item.analysis_id}`,
      locationName: item.location,
      latitude: item.request_data.latitude,
      longitude: item.request_data.longitude,
      startYear: item.start_year,
      endYear: item.end_year,
      radiusKm: submittedRadius,
      aoiGeoJson: geometry
        ? { type: "Feature", properties: {}, geometry }
        : null,
      latestAvailable: item.request_data.latest_available ?? false,
    };
    setAnalysisSelection(selection);
    setYears(item.start_year, item.end_year);
    setLatestAvailable(item.request_data.latest_available ?? false);
    setMapState({
      latitude: item.request_data.latitude,
      longitude: item.request_data.longitude,
    });
    beginAnalysis();
    dialog.current?.close();
    router.push("/analysis");
    try {
      const { result } = await terraApi.analyze(payload, (status) => {
        setAnalysisProgress(status.progress, status.stage, status.status);
      });
      setAnalysisResults(result);
      window.dispatchEvent(new Event("terralens:analysis-finished"));
      toast.success("Analysis rerun completed.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to rerun this analysis.";
      setAnalysisError(message);
      toast.error("Analysis rerun failed", { description: message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="History"
        onClick={() => {
          dialog.current?.showModal();
          void load(0);
        }}
        className="flex items-center gap-1.5 rounded-lg border border-[#203047] bg-[#0B1220] p-2 text-xs font-medium text-[#00E5A0] hover:border-[#00E5A0]"
      >
        <History size={16} />
        <span className="hidden lg:inline">History</span>
      </button>
      <dialog
        ref={dialog}
        aria-label="My analyses"
        className="m-auto max-h-[88vh] w-[min(96vw,58rem)] overflow-auto rounded-2xl border border-[#203047] bg-[#0B1220] p-4 text-slate-100 shadow-2xl backdrop:bg-black/70 sm:p-6"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">My Analyses</h2>
            <p className="mt-1 text-xs text-slate-400">Private history saved to your account.</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="text-xs text-slate-300 hover:text-[#00E5A0]"
              onClick={async () => {
                try {
                  const { error: signOutError } = await supabase!.auth.signOut({ scope: "local" });
                  if (signOutError) toast.error(signOutError.message);
                } catch {
                  toast.error("Could not sign out. Retry after checking your connection.");
                }
              }}
            >
              Sign out
            </button>
            <button type="button" aria-label="Close history" onClick={() => dialog.current?.close()}>
              <X size={20} />
            </button>
          </div>
        </div>

        <form
          className="my-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault();
            void load(0);
          }}
        >
          <label className="relative sm:col-span-2 lg:col-span-1">
            <span className="sr-only">Search location</span>
            <Search className="absolute left-2.5 top-2.5 size-4 text-slate-500" />
            <input
              value={filters.search}
              onChange={(event) => setFilters({ ...filters, search: event.target.value })}
              placeholder="Search location"
              className="w-full rounded-lg border border-[#203047] bg-[#060B14] py-2 pl-8 pr-2 text-sm"
            />
          </label>
          {([
            ["status", "All statuses", ["processing", "completed", "failed"]],
            ["year", "Any start year", ["2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"]],
            ["mode", "All sources", ["simulated", "earthengine"]],
            ["selection_type", "All areas", ["radius", "polygon"]],
          ] as const).map(([key, label, options]) => (
            <label key={key}>
              <span className="sr-only">{label}</span>
              <select
                value={filters[key]}
                onChange={(event) => setFilters({ ...filters, [key]: event.target.value })}
                className="w-full rounded-lg border border-[#203047] bg-[#060B14] p-2 text-sm"
              >
                <option value="">{label}</option>
                {options.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
          ))}
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#00E5A0]/50 px-3 py-2 text-sm text-[#00E5A0] hover:bg-[#00E5A0]/10"
          >
            <Search size={15} /> Apply filters
          </button>
        </form>

        <div className="mb-3 flex justify-end">
          <button
            type="button"
            disabled={loading}
            onClick={() => void load(0)}
            className="inline-flex items-center gap-2 text-xs text-slate-300 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>

        {error ? (
          <div className="rounded-lg border border-rose-500/30 p-4 text-sm text-rose-300" role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => void load(offset)} className="mt-3 underline">Retry</button>
          </div>
        ) : loading && !page ? (
          <div className="space-y-3" aria-label="Loading history">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-24 animate-pulse rounded-xl border border-[#203047] bg-[#111C2E]" />
            ))}
          </div>
        ) : !page?.analyses.length ? (
          <div className="rounded-xl border border-dashed border-[#203047] p-8 text-center text-sm text-slate-400">
            No saved analyses match these filters. Run an analysis to create history.
          </div>
        ) : (
          <div className="space-y-3">
            {page.analyses.map((item) => {
              const selection = item.request_data.geometry ? "Polygon AOI" : `${item.request_data.radius_km ?? "—"} km radius`;
              const badge =
                item.status === "completed"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : item.status === "failed"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-300";
              return (
                <article key={item.analysis_id} className="rounded-xl border border-[#203047] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words font-semibold">{item.location}</h3>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${badge}`}>{item.status}</span>
                      </div>
                      <p className="mt-1 break-all font-mono text-[10px] text-slate-500">{item.analysis_id}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {new Date(item.created_at).toLocaleString()} · {item.start_year}–{item.end_year} · {selection} · {item.mode}
                      </p>
                      <p className="mt-1 text-xs text-slate-300">
                        {item.total_area_km2 != null ? `${item.total_area_km2.toFixed(3)} km² selected` : ""}
                        {item.changed_area_km2 != null ? ` · ${item.changed_area_km2.toFixed(3)} km² changed` : ""}
                        {item.report_available ? " · Report ready" : " · Report unavailable"}
                      </p>
                      {item.error_message && <p className="mt-2 text-xs text-rose-300">{item.error_message}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs text-[#00E5A0]">
                      {item.status === "completed" && <>
                        <button type="button" onClick={() => openRoute(`/analysis?analysisId=${encodeURIComponent(item.analysis_id)}`)}>Open Analysis</button>
                        <button type="button" onClick={() => openRoute(`/dashboard?analysisId=${encodeURIComponent(item.analysis_id)}`)}>Analytics</button>
                        <button type="button" onClick={() => openRoute(`/comparison?analysisId=${encodeURIComponent(item.analysis_id)}`)}>Compare</button>
                        <button type="button" aria-label="Download PDF" onClick={() => void download(item.analysis_id, "pdf")}><FileText size={15} /></button>
                        <button type="button" aria-label="Download ZIP" onClick={() => void download(item.analysis_id, "zip")}><FileArchive size={15} /></button>
                        <button type="button" aria-label="Download CSV" onClick={() => void download(item.analysis_id, "csv")}><Download size={15} /></button>
                      </>}
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void rerun(item)}
                        className="disabled:opacity-40"
                      >
                        {busyId === item.analysis_id ? "Rerunning…" : "Re-run"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex justify-between text-sm text-[#00E5A0]">
          <button className="disabled:opacity-40" disabled={!offset || loading} onClick={() => void load(Math.max(0, offset - 20))}>Previous</button>
          <button className="disabled:opacity-40" disabled={!page?.next_offset || loading} onClick={() => void load(page?.next_offset ?? 0)}>Next</button>
        </div>
      </dialog>
    </>
  );
}
