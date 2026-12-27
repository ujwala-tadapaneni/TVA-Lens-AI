"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as turf from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import {
  AttributionControl,
  LngLat,
  Map as MapLibreMap,
  Marker,
  Popup,
  ScaleControl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
  type ImageSourceSpecification,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl("/maplibre-gl-worker.mjs");
import {
  Crosshair,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawRenderMode,
  TerraDrawSelectMode,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { Button } from "@/components/ui/button";
import { terraApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

interface GisMapProps {
  pixelInspectActive: boolean;
  clearTrigger: number;
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

const BASEMAP_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    esriSatellite: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 23,
      attribution:
        '© <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri World Imagery</a> | Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    },
  },
  layers: [
    {
      id: "black-background",
      type: "background",
      paint: { "background-color": "#000000" },
    },
    {
      id: "satellite-basemap",
      type: "raster",
      source: "esriSatellite",
      paint: { "raster-opacity": 1 },
    },
  ],
};

const RASTERS = [
  ["beforeImageUrl", "trueColor", "Historical baseline (Sentinel-2, 10–20m)", "#E2E8F0"],
  ["afterImageUrl", "trueColor", "Historical recent (Sentinel-2, 10–20m)", "#E2E8F0"],
  ["ndviDifferenceUrl", "ndviHeatmap", "NDVI loss / gain", "#16A34A"],
  ["changeOverlayUrl", "changeMask", "Detected change", "#EF4444"],
  ["urbanExpansionUrl", "urbanGrowth", "Urban expansion", "#F97316"],
  ["vegetationLossUrl", "vegetationLoss", "Vegetation loss", "#DC2626"],
  ["vegetationGainUrl", "vegetationGain", "Vegetation gain", "#22C55E"],
  ["agriculturalLossUrl", "agriculturalChanges", "Agricultural loss", "#A855F7"],
  ["agriculturalGainUrl", "agriculturalChanges", "Agricultural gain", "#84CC16"],
  ["waterLossUrl", "waterBodies", "Water loss", "#EAB308"],
  ["waterGainUrl", "waterBodies", "Water gain", "#0EA5E9"],
  ["uncertainUrl", "uncertainAreas", "Uncertain areas", "#94A3B8"],
] as const;

function hotspotMarkerClass(isSelected: boolean): string {
  return cn(
    "flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-bold shadow-lg transition-colors",
    isSelected
      ? "border-white bg-[#00E5A0] text-[#060B14] shadow-[0_0_20px_#00E5A0] hover:bg-[#00E5A0]/85"
      : "border-[#00E5A0] bg-[#0B1220]/95 text-[#00E5A0] hover:bg-[#00E5A0]/15"
  );
}

export function GisMap({ pixelInspectActive, clearTrigger }: GisMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const hotspotElementsRef = useRef(new Map<string, HTMLButtonElement>());
  const inspectRef = useRef(pixelInspectActive);
  const didMountLocationRef = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);

  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const analysisSelection = useTerraStore((s) => s.analysisSelection);
  const drawMode = useTerraStore((s) => s.drawMode);
  const layers = useTerraStore((s) => s.layers);
  const results = useTerraStore((s) => s.results);
  const analysisId = useTerraStore((s) => s.analysisId);
  const selectedHotspotId = useTerraStore((s) => s.selectedHotspotId);
  const timelineYear = useTerraStore((s) => s.activeTimelineYear);
  const showBefore = timelineYear === results.startYear;
  const visibleRasters = RASTERS.filter(([key, layer]) => {
    const setting = layers.find((item) => item.id === layer);
    if (!setting?.visible || !setting.opacity || !results.comparisonAssets[key]) return false;
    return layer !== "trueColor" || (key === "beforeImageUrl") === showBefore;
  });
  const mapState = useTerraStore((s) => s.mapState);

  const setDrawnPolygon = useTerraStore((s) => s.setDrawnPolygon);
  const setMapState = useTerraStore((s) => s.setMapState);
  const setSelectedHotspotId = useTerraStore((s) => s.setSelectedHotspotId);
  const setInspectedPixel = useTerraStore((s) => s.setInspectedPixel);
  const hideAllChanges = useTerraStore((s) => s.hideAllChanges);

  useEffect(() => {
    inspectRef.current = pixelInspectActive;
  }, [pixelInspectActive]);

  const syncSnapshotToStore = useCallback(
    (draw: TerraDraw) => {
      const snapshot = draw.getSnapshot();
      const rawPolygons = snapshot.filter(
        (f) => f.geometry.type === "Polygon"
      );

      if (rawPolygons.length === 0) {
        setDrawnPolygon(null, null);
        return;
      }

      const rawLatest = rawPolygons[rawPolygons.length - 1];
      const latest: Feature<Polygon> = {
        type: "Feature",
        properties: rawLatest.properties ?? {},
        geometry: rawLatest.geometry as Polygon,
      };
      const sqKm = Number((turf.area(latest) / 1_000_000).toFixed(2));
      setDrawnPolygon(latest, sqKm);
    },
    [setDrawnPolygon]
  );

  // Initialize MapLibre + GeoJSON layers + Terra Draw
  useEffect(() => {
    if (!mapHostRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: mapHostRef.current,
      style: BASEMAP_STYLE,
      center: [selectedLocation.longitude, selectedLocation.latitude],
      zoom: selectedLocation.zoom,
      maxZoom: 23,
      attributionControl: false,
    });

    map.on("error", (event) => {
      console.error("MapLibre error", event.error);
    });

    map.addControl(new AttributionControl({ compact: false }), "bottom-left");
    map.addControl(
      new ScaleControl({ maxWidth: 110, unit: "metric" }),
      "bottom-left"
    );

    map.on("mousemove", (e: MapMouseEvent) => {
      setCursorCoords({
        lat: Number(e.lngLat.lat.toFixed(5)),
        lng: Number(e.lngLat.lng.toFixed(5)),
      });
    });

    map.on("mouseout", () => setCursorCoords(null));
    map.on("moveend", () => {
      setCursorCoords(null);
      const center = map.getCenter();
      setMapState({
        latitude: Number(center.lat.toFixed(5)),
        longitude: Number(center.lng.toFixed(5)),
        zoom: Number(map.getZoom().toFixed(2)),
        bearing: Number(map.getBearing().toFixed(1)),
        pitch: Number(map.getPitch().toFixed(1)),
      });
    });

    map.on("click", async (e: MapMouseEvent) => {
      if ((e.originalEvent.target as Element)?.closest(".maplibregl-marker")) return;
      const state = useTerraStore.getState();
      if (inspectRef.current) {
        if (!state.analysisId) {
          toast.error("Run an analysis before inspecting pixels.");
          return;
        }
        try {
          const pixel = await terraApi.pixel(
            state.analysisId,
            e.lngLat.lat,
            e.lngLat.lng
          );
          if (useTerraStore.getState().analysisId === state.analysisId) setInspectedPixel(pixel);
        } catch (err) {
          toast.error(
            "Pixel spectral inspection failed",
            { description: err instanceof Error ? err.message : "The backend could not inspect this coordinate." }
          );
        }
        return;
      }
      if (state.drawMode === "radius") {
        state.setRadiusCenter(e.lngLat.lat, e.lngLat.lng);
        toast.success("Radius AOI plotted", {
          description: `${state.radiusKm} km radius centered at the map click.`,
        });
      }
    });

    map.on("load", () => {
      // AOI Radius Circle
      map.addSource("aoi-radius", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "aoi-radius-fill",
        type: "fill",
        source: "aoi-radius",
        paint: {
          "fill-color": "#00C8FF",
          "fill-opacity": 0,
        },
      });
      map.addLayer({
        id: "aoi-radius-line",
        type: "line",
        source: "aoi-radius",
        paint: {
          "line-color": "#00C8FF",
          "line-width": 2,
          "line-dasharray": [4, 3],
          "line-opacity": 0.9,
        },
      });

      // Initialize TerraDraw
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawRenderMode({
            modeName: "render",
            styles: {
              polygonFillColor: "#00E5A0",
              polygonFillOpacity: 0.14,
              polygonOutlineColor: "#00E5A0",
              polygonOutlineWidth: 2,
            },
          }),
          new TerraDrawPolygonMode({
            styles: {
              fillColor: "#00E5A0",
              fillOpacity: 0.18,
              outlineColor: "#00E5A0",
              outlineWidth: 2,
              closingPointColor: "#00C8FF",
              closingPointWidth: 5,
            },
          }),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: {
                    draggable: true,
                    midpoints: true,
                    deletable: true,
                  },
                },
              },
            },
            styles: {
              selectedPolygonColor: "#00C8FF",
              selectedPolygonFillOpacity: 0.22,
              selectedPolygonOutlineColor: "#00C8FF",
              selectedPolygonOutlineWidth: 2.5,
            },
          }),
        ],
      });

      draw.start();
      draw.setMode("render");

      draw.on("finish", () => {
        syncSnapshotToStore(draw);
        toast.success("Custom AOI polygon captured", {
          description: "Click Analyze Region to run inference inside this boundary.",
        });
      });

      draw.on("change", () => {
        syncSnapshotToStore(draw);
      });

      drawRef.current = draw;
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (drawRef.current) {
        drawRef.current.stop();
        drawRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const container = map?.getContainer();
    if (!map || !container || !mapReady) return;

    const resizeMap = () => map.resize();
    const observer = new ResizeObserver(resizeMap);
    observer.observe(container);
    window.addEventListener("resize", resizeMap);
    resizeMap();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resizeMap);
    };
  }, [mapReady]);

  // Smoothly zoom IN to selectedLocation changes without parabolic zoom-out
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!didMountLocationRef.current) {
      didMountLocationRef.current = true;
      return;
    }
    const targetBbox = turf.bbox(
      turf.circle([selectedLocation.longitude, selectedLocation.latitude], 0.15, {
        steps: 16,
        units: "kilometers",
      })
    );
    map.stop();
    map.fitBounds(
      [
        [targetBbox[0], targetBbox[1]],
        [targetBbox[2], targetBbox[3]],
      ],
      { padding: 24, maxZoom: 18, duration: 850, essential: true }
    );
  }, [selectedLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const bounds = results.imageBounds;
    if (!map || !mapReady || !analysisId || !bounds) return;
    map.fitBounds(
      [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ],
      { padding: 48, duration: 700, maxZoom: 17 }
    );
  }, [analysisId, mapReady, results.imageBounds]);

  // Sync Terra Draw mode
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw || !mapReady) return;
    if (drawMode === "radius" && draw.getSnapshot().length > 0) {
      draw.clear();
      setDrawnPolygon(null, null);
    }
    const modeName =
      drawMode === "pan" || drawMode === "radius" ? "render" : drawMode;
    try {
      draw.setMode(modeName);
    } catch {
      // Ignore transient mode transition
    }
  }, [drawMode, mapReady, setDrawnPolygon]);

  // Clear drawings when requested
  useEffect(() => {
    if (clearTrigger === 0) return;
    const draw = drawRef.current;
    if (draw) {
      draw.clear();
    }
    setDrawnPolygon(null, null);
  }, [clearTrigger, setDrawnPolygon]);

  useEffect(() => {
    const source = mapRef.current?.getSource("aoi-radius") as GeoJSONSource | undefined;
    if (mapReady) source?.setData(analysisSelection?.geometry ?? EMPTY_FC);
  }, [analysisSelection, mapReady]);

  // Imagery is georeferenced to the processing grid, never a hotspot box.
  // Keep source lifetimes independent of opacity, playback and camera movement.
  useEffect(() => {
    const map = mapRef.current;
    const bounds = results.imageBounds;
    if (!map || !mapReady || !bounds || !results.analysisId) return;
    const { west, south, east, north } = bounds;
    const coordinates: ImageSourceSpecification["coordinates"] = [
      [west, north], [east, north], [east, south], [west, south],
    ];
    const ids: string[] = [];
    for (const [key, layer] of RASTERS) {
      const url = results.comparisonAssets[key];
      if (!url) continue;
      const id = "tva-" + key;
      map.addSource(id, { type: "image", url, coordinates });
      map.addLayer({
        id, type: "raster", source: id,
        layout: { visibility: "none" },
        paint: {
          "raster-fade-duration": 0,
          "raster-resampling": layer === "trueColor" ? "linear" : "nearest",
        },
      }, "aoi-radius-fill");
      ids.push(id);
    }
    return () => {
      if (mapRef.current !== map) return;
      for (const id of ids) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    };
  }, [mapReady, results]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const [key, layer] of RASTERS) {
      const id = "tva-" + key;
      if (!map.getLayer(id)) continue;
      const setting = layers.find((item) => item.id === layer);
      const current = layer !== "trueColor" || (key === "beforeImageUrl") === showBefore;
      map.setLayoutProperty(id, "visibility", setting?.visible && current ? "visible" : "none");
      map.setPaintProperty(id, "raster-opacity", (setting?.opacity ?? 0) / 100);
    }
  }, [layers, mapReady, results, showBefore]);

  const markerSettings = layers.find((l) => l.id === "hotspots");
  // Hotspot markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    hotspotElementsRef.current.clear();

    if (!markerSettings?.visible || !markerSettings.opacity) return;

    results.hotspots.forEach((hs, index) => {
      const el = document.createElement("button");
      el.type = "button";
      // MapLibre owns the wrapper's positioning classes and transform.
      const wrapper = document.createElement("div");
      wrapper.style.opacity = String(markerSettings.opacity / 100);
      wrapper.append(el);
      el.setAttribute("aria-label", "Hotspot " + (index + 1) + ": " + hs.zoneName);
      el.className = hotspotMarkerClass(false);
      el.textContent = String(index + 1);
      hotspotElementsRef.current.set(hs.id, el);

      el.addEventListener("click", () => {
        setSelectedHotspotId(hs.id);
        map.easeTo({
          center: hs.coordinates,
          zoom: Math.max(13, map.getZoom()),
          duration: 650,
          essential: true,
        });
      });

      const popupContent = document.createElement("div");
      popupContent.className = "space-y-1 min-w-[200px]";
      const title = document.createElement("div");
      title.className = "text-xs font-semibold text-white";
      title.textContent = hs.zoneName;
      const transition = document.createElement("div");
      transition.className = "text-[11px] text-[#00E5A0]";
      transition.textContent = hs.transitionType;
      const details = document.createElement("div");
      details.className = "text-[11px] text-slate-300";
      details.textContent = `Area: ${hs.areaSqKm} km² · Confidence: ${
        hs.confidence === null ? "Unavailable" : `${Math.round(hs.confidence * 100)}%`
      }`;
      popupContent.append(title, transition, details);
      const popup = new Popup({ offset: 16, closeButton: false }).setDOMContent(
        popupContent
      );

      const marker = new Marker({ element: wrapper })
        .setLngLat(hs.coordinates)
        .setPopup(popup)
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [markerSettings, mapReady, results.hotspots, setSelectedHotspotId]);

  useEffect(() => {
    hotspotElementsRef.current.forEach((element, hotspotId) => {
      element.className = hotspotMarkerClass(hotspotId === selectedHotspotId);
    });
  }, [selectedHotspotId, markerSettings, mapReady, results.hotspots]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    // Sidebar actions request a camera move. A moveend event just records it.
    return useTerraStore.subscribe((state, previous) => {
      if (state.mapState === previous.mapState || !state.selectedHotspotId) return;
      const { latitude, longitude, zoom } = state.mapState;
      const target = state.results.hotspots.find((h) => h.id === state.selectedHotspotId);
      if (target && target.coordinates[0] === longitude && target.coordinates[1] === latitude &&
          map.getCenter().distanceTo(new LngLat(longitude, latitude)) > 1) {
        map.easeTo({ center: [longitude, latitude], zoom: Math.max(map.getZoom(), zoom), duration: 550 });
      }
    });
  }, [mapReady]);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      requestAnimationFrame(() => mapRef.current?.resize());
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative h-full w-full overflow-hidden bg-black",
        (pixelInspectActive || drawMode === "radius") && "cursor-crosshair"
      )}
    >
      <div ref={mapHostRef} className="h-full w-full bg-black" />

      {!pixelInspectActive && drawMode === "radius" && (
        <div className="glass-panel pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-full border-[#00C8FF]/45 px-3.5 py-1.5 text-xs text-[#00C8FF]">
          Click the map to set the radius center
        </div>
      )}

      {/* Top-Right Custom Map Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col gap-2">
        <div className="glass-panel flex flex-col overflow-hidden rounded-xl shadow-xl">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => mapRef.current?.zoomIn()}
            title="Zoom in"
            className="rounded-none border-b border-[#203047] text-slate-200 hover:bg-[#00E5A0]/15 hover:text-[#00E5A0]"
          >
            <Plus className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => mapRef.current?.zoomOut()}
            title="Zoom out"
            className="rounded-none border-b border-[#203047] text-slate-200 hover:bg-[#00E5A0]/15 hover:text-[#00E5A0]"
          >
            <Minus className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              const map = mapRef.current;
              if (!map) return;
              if (analysisSelection) {
                const [west, south, east, north] = turf.bbox(
                  analysisSelection.geometry
                );
                map.fitBounds(
                  [
                    [west, south],
                    [east, north],
                  ],
                  { padding: 48, duration: 700, maxZoom: 17 }
                );
                return;
              }
              const targetBbox = turf.bbox(
                turf.circle([selectedLocation.longitude, selectedLocation.latitude], 0.15, {
                  steps: 16,
                  units: "kilometers",
                })
              );
              map.fitBounds(
                [
                  [targetBbox[0], targetBbox[1]],
                  [targetBbox[2], targetBbox[3]],
                ],
                { padding: 24, maxZoom: 18, duration: 700, essential: true }
              );
            }}
            title="Re-center AOI"
            className="rounded-none border-b border-[#203047] text-slate-200 hover:bg-[#00C8FF]/15 hover:text-[#00C8FF]"
          >
            <RotateCcw className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void toggleFullscreen()}
            title="Toggle fullscreen"
            className="rounded-none text-slate-200 hover:bg-[#00E5A0]/15 hover:text-[#00E5A0]"
          >
            {isFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      {/* Pixel Inspect Banner */}
      {pixelInspectActive && (
        <div className="glass-panel pointer-events-none absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border-[#00E5A0]/45 px-3.5 py-1.5 text-xs text-[#00E5A0]">
          <Crosshair className="size-3.5 animate-pulse" />
          <span>Click anywhere on the map to inspect pixel spectral values</span>
        </div>
      )}

      {analysisId && visibleRasters.length > 0 && (
        <details open className="glass-panel absolute right-3 bottom-12 z-10 max-w-[60%] rounded-xl px-3 py-2 text-[11px] text-slate-200">
          <summary className="cursor-pointer font-semibold">Map layers</summary>
          <div className="mt-2 space-y-1">
            {visibleRasters.map(([key, layer, label, color]) => (
              <div key={key} className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: layer === "ndviHeatmap" ? "linear-gradient(90deg,#dc2626,white,#16a34a)" : color }} />
                <span>{label}{layer === "trueColor" ? " · " + (showBefore ? results.startYear : results.endYear) : ""}</span>
              </div>
            ))}
            <div className="flex items-center gap-2"><span className="w-3 border-t-2 border-dashed border-[#00C8FF]" />Selected AOI boundary</div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={hideAllChanges}
              className="mt-2 w-full border-[#203047] bg-[#0B1220] text-[10px] text-slate-200 hover:border-[#00C8FF]/50"
            >
              Hide All Changes
            </Button>
          </div>
        </details>
      )}

      {/* Live Coordinate & Zoom Telemetry Bar */}
      <div className="glass-panel absolute right-3 bottom-3 z-10 flex items-center gap-3 rounded-lg px-3 py-1.5 font-mono text-[11px] text-slate-300">
        <span>
          LAT <strong className="text-white">{(cursorCoords?.lat ?? mapState.latitude).toFixed(4)}°</strong>
        </span>
        <span className="text-slate-600">|</span>
        <span>
          LNG <strong className="text-white">{(cursorCoords?.lng ?? mapState.longitude).toFixed(4)}°</strong>
        </span>
        <span className="hidden text-slate-600 sm:inline">|</span>
        <span className="hidden sm:inline">
          Z <strong className="text-[#00C8FF]">{mapState.zoom.toFixed(1)}</strong>
        </span>
      </div>
    </div>
  );
}
