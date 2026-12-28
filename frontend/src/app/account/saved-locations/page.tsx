"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, MapPin, Pencil, Trash2 } from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { Button } from "@/components/ui/button";
import { terraApi } from "@/lib/api";
import type { SavedLocation } from "@/types";

export default function SavedLocationsPage() {
  const [locations, setLocations] = useState<SavedLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    terraApi
      .listSavedLocations()
      .then((res) => {
        if (active) setLocations(res.locations);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load saved locations.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleEdit = async (loc: SavedLocation) => {
    const nextName = window.prompt("Custom name for this location:", loc.custom_name || loc.location_name);
    if (nextName === null) return;
    const nextNotes = window.prompt("Notes (optional):", loc.notes || "");
    if (nextNotes === null) return;
    setBusyId(loc.id);
    try {
      const updated = await terraApi.updateSavedLocation(loc.id, {
        custom_name: nextName.trim() || loc.location_name,
        notes: nextNotes.trim(),
      });
      setLocations((prev) => prev.map((row) => (row.id === loc.id ? updated : row)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (loc: SavedLocation) => {
    if (!window.confirm(`Remove saved location "${loc.custom_name || loc.location_name}"?`)) return;
    setBusyId(loc.id);
    try {
      await terraApi.deleteSavedLocation(loc.id);
      setLocations((prev) => prev.filter((row) => row.id !== loc.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AccountShell
      title="Saved Locations"
      subtitle="Quickly reopen and monitor bookmarked radius and polygon study areas."
    >
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading saved locations...
        </div>
      ) : locations.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#203047] bg-[#0B1220] p-10 text-center">
          <p className="text-sm font-medium text-white">No saved locations yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Plot a radius or polygon in the GIS workspace and click Save Location to bookmark it here.
          </p>
          <Link href="/analysis" className="mt-4 inline-block">
            <Button className="bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
              Open GIS Workspace
            </Button>
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {locations.map((loc) => (
            <div
              key={loc.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-[#203047] bg-[#0B1220] p-5"
            >
              <div className="space-y-1.5">
                <p className="flex items-center gap-2 text-sm font-semibold text-white">
                  <MapPin className="size-4 text-[#00E5A0]" />
                  {loc.custom_name || loc.location_name}
                </p>
                <p className="font-mono text-[11px] text-[#00C8FF]">
                  {loc.latitude.toFixed(5)}°, {loc.longitude.toFixed(5)}° · {loc.selection_type}
                  {loc.radius_km ? ` (${loc.radius_km} km)` : ""}
                </p>
                {loc.notes && <p className="text-xs text-slate-300">{loc.notes}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/analysis?lat=${encodeURIComponent(String(loc.latitude))}&lon=${encodeURIComponent(String(loc.longitude))}`}
                  className="flex-1"
                >
                  <Button
                    size="sm"
                    className="h-8 w-full bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00cf91]"
                  >
                    Open on Map
                  </Button>
                </Link>
                <Button
                  size="icon-sm"
                  variant="outline"
                  disabled={busyId === loc.id}
                  onClick={() => void handleEdit(loc)}
                  aria-label="Edit saved location"
                  className="border-[#203047] bg-[#060B14] text-slate-300 hover:text-white"
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="outline"
                  disabled={busyId === loc.id}
                  onClick={() => void handleDelete(loc)}
                  aria-label="Delete saved location"
                  className="border-[#203047] bg-[#060B14] text-slate-300 hover:text-red-400"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </AccountShell>
  );
}
