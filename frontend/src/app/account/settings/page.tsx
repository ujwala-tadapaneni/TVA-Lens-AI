"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Save } from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { Button } from "@/components/ui/button";
import { terraApi } from "@/lib/api";

export default function AccountSettingsPage() {
  const [defaultLocation, setDefaultLocation] = useState("Visakhapatnam");
  const [defaultRadius, setDefaultRadius] = useState(1.0);
  const [unit, setUnit] = useState("km2");
  const [startYear, setStartYear] = useState(2019);
  const [endYear, setEndYear] = useState(2026);
  const [overlayOpacity, setOverlayOpacity] = useState(45);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    terraApi
      .getPreferences()
      .then((prefs) => {
        if (!active) return;
        setDefaultLocation(prefs.default_location || "Visakhapatnam");
        setDefaultRadius(prefs.default_radius ?? 1.0);
        setUnit(prefs.preferred_measurement_unit || "km2");
        setStartYear(prefs.default_start_year ?? 2019);
        setEndYear(prefs.default_end_year ?? 2026);
        setOverlayOpacity(prefs.overlay_opacity ?? 45);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load preferences.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await terraApi.updatePreferences({
        default_location: defaultLocation.trim(),
        default_radius: Number(defaultRadius),
        preferred_measurement_unit: unit,
        default_start_year: Number(startYear),
        default_end_year: Number(endYear),
        overlay_opacity: Number(overlayOpacity),
      });
      setNotice("Preferences saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AccountShell
      title="Settings"
      subtitle="Configure your default map location, radius, measurement units, and overlay opacity."
    >
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#00E5A0]/35 bg-[#00E5A0]/10 p-3 text-xs text-[#00E5A0]">
          <CheckCircle2 className="size-4" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading preferences...
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="max-w-2xl space-y-5 rounded-xl border border-[#203047] bg-[#0B1220] p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="pref-loc" className="text-xs text-slate-300">Default location</label>
              <input
                id="pref-loc"
                value={defaultLocation}
                onChange={(e) => setDefaultLocation(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pref-unit" className="text-xs text-slate-300">Measurement unit</label>
              <select
                id="pref-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none"
              >
                <option value="km2">Square kilometers (km²)</option>
                <option value="ha">Hectares (ha)</option>
                <option value="m2">Square meters (m²)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="pref-radius" className="text-xs text-slate-300">
                Default radius ({defaultRadius.toFixed(1)} km)
              </label>
              <input
                id="pref-radius"
                type="range"
                min={0.1}
                max={2.5}
                step={0.1}
                value={defaultRadius}
                onChange={(e) => setDefaultRadius(Number(e.target.value))}
                className="w-full accent-[#00E5A0]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pref-opacity" className="text-xs text-slate-300">
                Default overlay opacity ({overlayOpacity}%)
              </label>
              <input
                id="pref-opacity"
                type="range"
                min={10}
                max={100}
                step={5}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="w-full accent-[#00C8FF]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pref-start" className="text-xs text-slate-300">Default start year</label>
              <input
                id="pref-start"
                type="number"
                min={2019}
                max={2025}
                value={startYear}
                onChange={(e) => setStartYear(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pref-end" className="text-xs text-slate-300">Default end year</label>
              <input
                id="pref-end"
                type="number"
                min={2020}
                max={2026}
                value={endYear}
                onChange={(e) => setEndYear(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={saving}
            className="gap-2 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00cf91]"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save Preferences
          </Button>
        </form>
      )}
    </AccountShell>
  );
}
