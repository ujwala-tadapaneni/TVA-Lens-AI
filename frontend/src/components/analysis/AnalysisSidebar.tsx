"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  Calendar,
  Compass,
  Layers,
  Loader2,
  MapPin,
  Pentagon,
  Play,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useAnalysisRunner } from "@/hooks/useAnalysisRunner";
import {
  AVAILABLE_YEARS,
  PRESET_LOCATIONS,
  RADIUS_OPTIONS_KM,
} from "@/lib/constants";
import { cn } from "@/lib/utils";
import { terraApi } from "@/lib/api";
import { useTerraStore } from "@/store/useTerraStore";

export function AnalysisSidebar() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [backendLocations, setBackendLocations] = useState(PRESET_LOCATIONS);
  const [geocodedLocations, setGeocodedLocations] = useState<typeof PRESET_LOCATIONS>([]);
  const { runAnalysis } = useAnalysisRunner();

  useEffect(() => {
    let active = true;
    terraApi.regions()
      .then((locations) => {
        if (active) setBackendLocations(locations);
      })
      .catch(() => {
        if (active) setBackendLocations(PRESET_LOCATIONS);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      queueMicrotask(() => setGeocodedLocations([]));
      return;
    }
    const timer = window.setTimeout(() => {
      void terraApi.geocode(query)
        .then(setGeocodedLocations)
        .catch(() => setGeocodedLocations([]));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const startYear = useTerraStore((s) => s.startYear);
  const endYear = useTerraStore((s) => s.endYear);
  const radiusKm = useTerraStore((s) => s.radiusKm);
  const drawMode = useTerraStore((s) => s.drawMode);
  const drawnAreaSqKm = useTerraStore((s) => s.drawnAreaSqKm);
  const analysisSelection = useTerraStore((s) => s.analysisSelection);
  const latestAvailable = useTerraStore((s) => s.latestAvailable);
  const layers = useTerraStore((s) => s.layers);
  const analysisStatus = useTerraStore((s) => s.analysisStatus);
  const progress = useTerraStore((s) => s.progress);
  const progressStage = useTerraStore((s) => s.progressStage);

  const setSelectedLocation = useTerraStore((s) => s.setSelectedLocation);
  const setYears = useTerraStore((s) => s.setYears);
  const setRadiusKm = useTerraStore((s) => s.setRadiusKm);
  const setLatestAvailable = useTerraStore((s) => s.setLatestAvailable);
  const setDrawMode = useTerraStore((s) => s.setDrawMode);
  const toggleLayer = useTerraStore((s) => s.toggleLayer);
  const setLayerOpacity = useTerraStore((s) => s.setLayerOpacity);
  const hideAllChanges = useTerraStore((s) => s.hideAllChanges);

  const filteredLocations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return backendLocations;
    if (geocodedLocations.length > 0) return geocodedLocations;
    return backendLocations.filter(
      (loc) =>
        loc.name.toLowerCase().includes(q) ||
        loc.region.toLowerCase().includes(q) ||
        loc.biome.toLowerCase().includes(q)
    );
  }, [backendLocations, geocodedLocations, searchQuery]);

  const handlePlaceSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    if (filteredLocations.length > 0 && filteredLocations[0].name.toLowerCase() === q.toLowerCase()) {
      setSelectedLocation({ ...filteredLocations[0], zoom: 18 });
      return;
    }
    setSearchingPlace(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } }
      );
      if (!resp.ok) throw new Error("Geocoding failed");
      const matches = (await resp.json()) as Array<{
        place_id: number;
        display_name: string;
        lat: string;
        lon: string;
        type?: string;
      }>;
      if (!matches.length) {
        if (filteredLocations.length > 0) {
          setSelectedLocation({ ...filteredLocations[0], zoom: 18 });
        }
        return;
      }
      const m = matches[0];
      const parts = m.display_name.split(",").map((p) => p.trim());
      setSelectedLocation({
        id: `search-${m.place_id}`,
        name: parts[0] || q,
        region: parts[1] || "Custom Region",
        country: parts[parts.length - 1] || "",
        latitude: Number(m.lat),
        longitude: Number(m.lon),
        zoom: 18,
        description: m.display_name,
        biome: m.type ? `Geocoded (${m.type})` : "Searched Location",
      });
    } catch {
      if (filteredLocations.length > 0) {
        setSelectedLocation({ ...filteredLocations[0], zoom: 18 });
      }
    } finally {
      setSearchingPlace(false);
    }
  };

  const isRunning = analysisStatus === "processing";

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 text-slate-100">
      {/* Location Search */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <MapPin className="size-3.5 text-[#00E5A0]" />
            Location Search
          </span>
          <Badge
            variant="outline"
            className="border-[#203047] bg-[#060B14] font-mono text-[10px] text-[#00C8FF]"
          >
            {selectedLocation.latitude.toFixed(2)}°, {selectedLocation.longitude.toFixed(2)}°
          </Badge>
        </div>

        <div className="relative flex gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-slate-500" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handlePlaceSearch();
                }
              }}
              placeholder="Search place (e.g. Madhurawada)..."
              className="h-8 border-[#203047] bg-[#060B14] pl-8 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={searchingPlace || !searchQuery.trim()}
            onClick={() => void handlePlaceSearch()}
            className="h-8 border-[#203047] bg-[#111C2E] px-2.5 text-xs text-[#00E5A0] hover:border-[#00E5A0]/50"
          >
            {searchingPlace ? <Loader2 className="size-3.5 animate-spin" /> : "Go"}
          </Button>
        </div>

        <div className="space-y-1">
          {filteredLocations.map((loc) => {
            const active = loc.id === selectedLocation.id;
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => setSelectedLocation(loc)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors",
                  active
                    ? "border-[#00E5A0]/45 bg-[#00E5A0]/10 text-white"
                    : "border-[#203047]/70 bg-[#111C2E]/60 text-slate-300 hover:border-[#203047] hover:bg-[#111C2E]"
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{loc.name}</p>
                  <p className="truncate text-[10px] text-slate-400">
                    {loc.region} · {loc.biome}
                  </p>
                </div>
                {active && (
                  <span className="ml-2 size-2 shrink-0 rounded-full bg-[#00E5A0]" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      <Separator className="bg-[#203047]" />

      {/* Temporal Window */}
      <section className="space-y-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
          <Calendar className="size-3.5 text-[#00C8FF]" />
          Temporal Range
        </span>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">Start Year</label>
            <Select
              value={String(startYear)}
              onValueChange={(val) => {
                const yr = Number(val);
                if (!Number.isNaN(yr)) {
                  setYears(yr, Math.max(yr + 1, endYear));
                }
              }}
            >
              <SelectTrigger className="h-8 w-full border-[#203047] bg-[#060B14] text-xs text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-[#203047] bg-[#0B1220] text-slate-100">
                {AVAILABLE_YEARS.slice(0, -1).map((yr) => (
                  <SelectItem key={yr} value={String(yr)}>
                    {yr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">End Year</label>
            <Select
              value={String(endYear)}
              onValueChange={(val) => {
                const yr = Number(val);
                if (!Number.isNaN(yr)) {
                  setYears(Math.min(startYear, yr - 1), yr);
                }
              }}
            >
              <SelectTrigger className="h-8 w-full border-[#203047] bg-[#060B14] text-xs text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-[#203047] bg-[#0B1220] text-slate-100">
                {AVAILABLE_YEARS.slice(1).map((yr) => (
                  <SelectItem key={yr} value={String(yr)}>
                    {yr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <section className="flex items-center justify-between rounded-lg border border-[#203047] bg-[#111C2E]/60 px-3 py-2.5">
        <div>
          <p className="text-xs font-medium text-slate-200">Latest usable observation</p>
          <p className="mt-0.5 text-[10px] text-slate-500">Compare against the most recent clear Sentinel-2 composite</p>
        </div>
        <Switch
          checked={latestAvailable}
          onCheckedChange={setLatestAvailable}
          aria-label="Use latest usable satellite observation"
        />
      </section>

      {/* Radius & Draw Polygon */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Compass className="size-3.5 text-[#00E5A0]" />
            Radius & AOI
          </span>
          <span className="font-mono text-[11px] text-[#00C8FF]">{radiusKm} km</span>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {RADIUS_OPTIONS_KM.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRadiusKm(r);
                setDrawMode("radius");
              }}
              className={cn(
                "rounded-md border py-1 font-mono text-[11px] transition-colors",
                radiusKm === r
                  ? "border-[#00C8FF] bg-[#00C8FF]/15 text-[#00C8FF]"
                  : "border-[#203047] bg-[#060B14] text-slate-400 hover:text-white"
              )}
            >
              {r}k
            </button>
          ))}
        </div>
        <p className="text-[10px] leading-relaxed text-slate-500">
          Search only moves the map. Choose a radius and click the map to set its
          center, or draw a polygon; analysis uses only that plotted area.
        </p>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setDrawMode(drawMode === "polygon" ? "pan" : "polygon")
          }
          className={cn(
            "w-full justify-between border-[#203047] bg-[#111C2E] text-xs",
            drawMode === "polygon"
              ? "border-[#00E5A0] bg-[#00E5A0]/15 text-[#00E5A0]"
              : "text-slate-200 hover:border-[#00E5A0]/50"
          )}
        >
          <span className="flex items-center gap-1.5">
            <Pentagon className="size-3.5" />
            {drawMode === "polygon" ? "Drawing Polygon..." : "Draw Polygon AOI"}
          </span>
          {drawnAreaSqKm !== null && (
            <span className="font-mono text-[10px] text-[#00C8FF]">
              {drawnAreaSqKm} km²
            </span>
          )}
        </Button>

        {/* Analyze Action */}
        <Button
          type="button"
          onClick={() => void runAnalysis()}
          disabled={isRunning || !analysisSelection}
          className="h-10 w-full gap-2 rounded-xl bg-[#00E5A0] text-xs font-semibold text-[#060B14] shadow-[0_0_20px_rgba(0,229,160,0.25)] hover:bg-[#00E5A0]/90"
        >
          {isRunning ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>Analyzing {progress}%</span>
            </>
          ) : (
            <>
              <Play className="size-3.5 fill-current" />
              <span>Analyze Satellite Imagery</span>
            </>
          )}
        </Button>

        {analysisSelection && (
          <div className="space-y-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingLocation}
              onClick={async () => {
                setSavingLocation(true);
                setSaveFeedback(null);
                try {
                  await terraApi.createSavedLocation({
                    location_name: selectedLocation.name,
                    custom_name: `${selectedLocation.name} (${analysisSelection.mode})`,
                    latitude: analysisSelection.latitude,
                    longitude: analysisSelection.longitude,
                    selection_type: analysisSelection.mode,
                    radius_km: analysisSelection.mode === "radius" ? analysisSelection.radiusKm : null,
                    polygon_geometry:
                      analysisSelection.mode === "polygon" ? analysisSelection.geometry.geometry : null,
                    notes: "",
                  });
                  setSaveFeedback("Saved to your account.");
                } catch (err) {
                  setSaveFeedback(err instanceof Error ? err.message : "Could not save location.");
                } finally {
                  setSavingLocation(false);
                }
              }}
              className="h-8 w-full gap-1.5 border-[#203047] bg-[#060B14] text-xs text-slate-200 hover:bg-[#111C2E]"
            >
              {savingLocation ? <Loader2 className="size-3.5 animate-spin" /> : <Bookmark className="size-3.5 text-[#00C8FF]" />}
              <span>Save Location</span>
            </Button>
            {saveFeedback && (
              <p className="text-center text-[10px] text-[#00E5A0]">{saveFeedback}</p>
            )}
          </div>
        )}

        {!analysisSelection && !isRunning && (
          <p className="text-[10px] text-amber-300/80">
            Plot a radius or finish a polygon on the map to enable analysis.
          </p>
        )}

        {isRunning && (
          <div className="space-y-1.5 rounded-lg border border-[#203047] bg-[#060B14] p-2.5">
            <Progress value={progress} className="h-1.5" />
            <p className="text-[11px] leading-tight text-slate-400">
              {progressStage}
            </p>
          </div>
        )}
      </section>

      <Separator className="bg-[#203047]" />

      {/* Layer Controls */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Layers className="size-3.5 text-[#00C8FF]" />
            Layer Controls
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={hideAllChanges}
            className="h-6 px-2 text-[10px] text-slate-300 hover:bg-[#111C2E] hover:text-[#00C8FF]"
          >
            Hide All Changes
          </Button>
        </div>

        <div className="space-y-2.5">
          {layers.map((layer) => (
            <div
              key={layer.id}
              className="space-y-2 rounded-xl border border-[#203047]/80 bg-[#111C2E]/70 p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="size-2.5 shrink-0 rounded-sm border border-white/10"
                      style={{ backgroundColor: layer.color }}
                    />
                    <span className="truncate text-xs font-medium text-slate-100">
                      {layer.label}
                    </span>
                    <span className="rounded bg-[#060B14] px-1.5 py-0.5 font-mono text-[9px] text-[#00C8FF]">
                      {layer.badge}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-slate-400">
                    {layer.description}
                  </p>
                </div>
                <Switch
                  checked={layer.visible}
                  onCheckedChange={() => toggleLayer(layer.id)}
                  aria-label={`Toggle ${layer.label}`}
                />
              </div>

              {layer.visible && (
                <div className="flex items-center gap-2.5 pt-0.5">
                  <span className="text-[10px] text-slate-400">Opacity</span>
                  <Slider
                    min={10}
                    max={100}
                    step={5}
                    value={[layer.opacity]}
                    onValueChange={(val) => {
                      const next = Array.isArray(val) ? val[0] : val;
                      if (typeof next === "number") {
                        setLayerOpacity(layer.id, next);
                      }
                    }}
                    className="flex-1"
                  />
                  <span className="w-8 text-right font-mono text-[10px] text-slate-300">
                    {layer.opacity}%
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
