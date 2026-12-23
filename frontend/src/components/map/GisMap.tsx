"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as turf from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import {
  Map as MapLibreMap,
  Marker,
  Popup,
  ScaleControl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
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
  TerraDrawRectangleMode,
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
    cartoDark: {
      type: "raster",
      tiles: [
        "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
        "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
      ],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors © CARTO",
    },
    esriSatellite: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      attribution: "Esri World Imagery",
    },
  },
  layers: [
    {
      id: "background-base",
      type: "background",
      paint: { "background-color": "#060b14" },
    },
    {
      id: "carto-dark-layer",
      type: "raster",
      source: "cartoDark",
      paint: { "raster-opacity": 0.9 },
    },
    {
      id: "satellite-layer",
      type: "raster",
      source: "esriSatellite",
      paint: { "raster-opacity": 0.72 },
    },
  ],
};

export function GisMap({ pixelInspectActive, clearTrigger }: GisMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const inspectRef = useRef(pixelInspectActive);
  const didMountLocationRef = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cursorCoords, setCursorCoords] = useState({
    lat: 17.6868,
    lng: 83.2185,
  });

  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const radiusKm = useTerraStore((s) => s.radiusKm);
  const drawMode = useTerraStore((s) => s.drawMode);
  const layers = useTerraStore((s) => s.layers);
  const results = useTerraStore((s) => s.results);
  const analysisId = useTerraStore((s) => s.analysisId);
  const selectedHotspotId = useTerraStore((s) => s.selectedHotspotId);
  const mapState = useTerraStore((s) => s.mapState);

  const setDrawnPolygon = useTerraStore((s) => s.setDrawnPolygon);
  const setMapState = useTerraStore((s) => s.setMapState);
  const setSelectedHotspotId = useTerraStore((s) => s.setSelectedHotspotId);
  const setInspectedPixel = useTerraStore((s) => s.setInspectedPixel);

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
      attributionControl: false,
    });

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

    map.on("moveend", () => {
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
      if (!inspectRef.current) return;
      try {
        const pixel = await terraApi.pixel(
          useTerraStore.getState().analysisId,
          e.lngLat.lat,
          e.lngLat.lng
        );
        setInspectedPixel(pixel);
      } catch {
        toast.error("Pixel spectral inspection failed");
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
          "fill-opacity": 0.05,
        },
      });
      map.addLayer({
        id: "aoi-radius-line",
        type: "line",
        source: "aoi-radius",
        paint: {
          "line-color": "#00C8FF",
          "line-width": 1.75,
          "line-dasharray": [4, 3],
          "line-opacity": 0.85,
        },
      });

      // NDVI Heatmap Grid
      map.addSource("ndvi-grid", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "ndvi-grid-fill",
        type: "fill",
        source: "ndvi-grid",
        paint: {
          "fill-color": [
            "case",
            ["<", ["get", "ndviDelta"], -0.15],
            "#EF4444",
            ["<", ["get", "ndviDelta"], 0],
            "#F59E0B",
            "#00E5A0",
          ],
          "fill-opacity": 0.45,
        },
      });

      // Urban Growth Polygons
      map.addSource("urban-growth", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "urban-growth-fill",
        type: "fill",
        source: "urban-growth",
        paint: {
          "fill-color": "#EF4444",
          "fill-opacity": 0.35,
        },
      });
      map.addLayer({
        id: "urban-growth-outline",
        type: "line",
        source: "urban-growth",
        paint: {
          "line-color": "#FCA5A5",
          "line-width": 1.5,
          "line-opacity": 0.85,
        },
      });

      // Water Bodies
      map.addSource("water-bodies", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "water-bodies-fill",
        type: "fill",
        source: "water-bodies",
        paint: {
          "fill-color": "#00C8FF",
          "fill-opacity": 0.34,
        },
      });
      map.addLayer({
        id: "water-bodies-outline",
        type: "line",
        source: "water-bodies",
        paint: {
          "line-color": "#7DD3FC",
          "line-width": 1.5,
          "line-opacity": 0.85,
        },
      });

      // Change Detection Polygons
      map.addSource("change-mask", { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: "change-mask-fill",
        type: "fill",
        source: "change-mask",
        paint: {
          "fill-color": "#F59E0B",
          "fill-opacity": 0.4,
        },
      });
      map.addLayer({
        id: "change-mask-outline",
        type: "line",
        source: "change-mask",
        paint: {
          "line-color": "#FBBF24",
          "line-width": 2,
          "line-opacity": 0.95,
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
          new TerraDrawRectangleMode({
            styles: {
              fillColor: "#00E5A0",
              fillOpacity: 0.18,
              outlineColor: "#00E5A0",
              outlineWidth: 2,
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
              rectangle: {
                feature: {
                  draggable: true,
                  coordinates: {
                    resizable: "opposite",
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

  // Smoothly zoom IN to selectedLocation changes without parabolic zoom-out
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!didMountLocationRef.current) {
      didMountLocationRef.current = true;
      return;
    }
    const targetZoom = Math.max(selectedLocation.zoom, 12.5);
    map.stop();
    map.easeTo({
      center: [selectedLocation.longitude, selectedLocation.latitude],
      zoom: targetZoom,
      duration: 850,
      essential: true,
    });
  }, [selectedLocation]);

  // Sync Terra Draw mode
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw || !mapReady) return;
    const modeName = drawMode === "pan" ? "render" : drawMode;
    try {
      draw.setMode(modeName);
    } catch {
      // Ignore transient mode transition
    }
  }, [drawMode, mapReady]);

  // Clear drawings when requested
  useEffect(() => {
    if (clearTrigger === 0) return;
    const draw = drawRef.current;
    if (draw) {
      draw.clear();
    }
    setDrawnPolygon(null, null);
  }, [clearTrigger, setDrawnPolygon]);

  // Update GeoJSON data sources & layer visibility/opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const aoiCircle = turf.circle(
      [selectedLocation.longitude, selectedLocation.latitude],
      radiusKm,
      { steps: 64, units: "kilometers" }
    );

    const aoiSource = map.getSource("aoi-radius") as GeoJSONSource | undefined;
    aoiSource?.setData(aoiCircle);

    const changeSource = map.getSource("change-mask") as GeoJSONSource | undefined;
    changeSource?.setData(results.overlays.changePolygons);

    const ndviSource = map.getSource("ndvi-grid") as GeoJSONSource | undefined;
    ndviSource?.setData(results.overlays.ndviGrid);

    const urbanSource = map.getSource("urban-growth") as GeoJSONSource | undefined;
    urbanSource?.setData(results.overlays.urbanPolygons);

    const waterSource = map.getSource("water-bodies") as GeoJSONSource | undefined;
    waterSource?.setData(results.overlays.waterPolygons);

    const layerMap = new Map(layers.map((l) => [l.id, l]));

    const trueColor = layerMap.get("trueColor");
    if (map.getLayer("satellite-layer") && trueColor) {
      map.setLayoutProperty(
        "satellite-layer",
        "visibility",
        trueColor.visible ? "visible" : "none"
      );
      map.setPaintProperty(
        "satellite-layer",
        "raster-opacity",
        (trueColor.opacity / 100) * 0.85
      );
    }

    const changeLayer = layerMap.get("changeMask");
    if (map.getLayer("change-mask-fill") && changeLayer) {
      const vis = changeLayer.visible ? "visible" : "none";
      map.setLayoutProperty("change-mask-fill", "visibility", vis);
      map.setLayoutProperty("change-mask-outline", "visibility", vis);
      map.setPaintProperty(
        "change-mask-fill",
        "fill-opacity",
        (changeLayer.opacity / 100) * 0.55
      );
    }

    const ndviLayer = layerMap.get("ndviHeatmap");
    if (map.getLayer("ndvi-grid-fill") && ndviLayer) {
      map.setLayoutProperty(
        "ndvi-grid-fill",
        "visibility",
        ndviLayer.visible ? "visible" : "none"
      );
      map.setPaintProperty(
        "ndvi-grid-fill",
        "fill-opacity",
        (ndviLayer.opacity / 100) * 0.65
      );
    }

    const urbanLayer = layerMap.get("urbanGrowth");
    if (map.getLayer("urban-growth-fill") && urbanLayer) {
      const vis = urbanLayer.visible ? "visible" : "none";
      map.setLayoutProperty("urban-growth-fill", "visibility", vis);
      map.setLayoutProperty("urban-growth-outline", "visibility", vis);
      map.setPaintProperty(
        "urban-growth-fill",
        "fill-opacity",
        (urbanLayer.opacity / 100) * 0.5
      );
    }

    const waterLayer = layerMap.get("waterBodies");
    if (map.getLayer("water-bodies-fill") && waterLayer) {
      const vis = waterLayer.visible ? "visible" : "none";
      map.setLayoutProperty("water-bodies-fill", "visibility", vis);
      map.setLayoutProperty("water-bodies-outline", "visibility", vis);
      map.setPaintProperty(
        "water-bodies-fill",
        "fill-opacity",
        (waterLayer.opacity / 100) * 0.5
      );
    }
  }, [layers, mapReady, radiusKm, results, selectedLocation]);

  // Hotspot markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const hotspotLayer = layers.find((l) => l.id === "hotspots");
    if (!hotspotLayer?.visible) return;

    results.hotspots.forEach((hs, index) => {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", hs.zoneName);
      const isSelected = hs.id === selectedHotspotId;
      el.className = cn(
        "flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-bold shadow-lg transition-transform hover:scale-110",
        isSelected
          ? "border-white bg-[#00E5A0] text-[#060B14] shadow-[0_0_20px_#00E5A0]"
          : "border-[#00E5A0] bg-[#0B1220]/95 text-[#00E5A0]"
      );
      el.textContent = String(index + 1);

      el.addEventListener("click", (evt) => {
        evt.stopPropagation();
        setSelectedHotspotId(hs.id);
        map.easeTo({
          center: hs.coordinates,
          zoom: Math.max(13, map.getZoom()),
          duration: 650,
          essential: true,
        });
      });

      const popup = new Popup({ offset: 16, closeButton: false }).setHTML(
        `<div class="space-y-1 min-w-[200px]">
          <div class="text-xs font-semibold text-white">${hs.zoneName}</div>
          <div class="text-[11px] text-[#00E5A0]">${hs.transitionType}</div>
          <div class="text-[11px] text-slate-300">Area: <strong>${hs.areaSqKm} km²</strong> · Conf: <strong>${Math.round(hs.confidence * 100)}%</strong></div>
        </div>`
      );

      const marker = new Marker({ element: el })
        .setLngLat(hs.coordinates)
        .setPopup(popup)
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [layers, mapReady, results.hotspots, selectedHotspotId, setSelectedHotspotId]);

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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative h-full w-full overflow-hidden bg-[#060B14]",
        pixelInspectActive && "cursor-crosshair"
      )}
    >
      <div ref={mapHostRef} className="h-full w-full" />

      {/* Top-Right Custom Map Controls */}
      <div className="absolute top-3 right-3 z-10 flex flex-col gap-2">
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
            onClick={() =>
              mapRef.current?.easeTo({
                center: [selectedLocation.longitude, selectedLocation.latitude],
                zoom: Math.max(selectedLocation.zoom, 12.5),
                bearing: 0,
                pitch: 0,
                duration: 700,
                essential: true,
              })
            }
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

      {/* Legend Card (Bottom Right of Map) */}
      <div className="glass-panel absolute right-3 bottom-12 z-10 hidden w-52 rounded-xl p-3 text-[11px] sm:block">
        <div className="mb-2 flex items-center justify-between font-semibold text-slate-200">
          <span>Overlay Legend</span>
          <span className="font-mono text-[10px] text-slate-400">{analysisId}</span>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-slate-300">
            <span className="size-2.5 rounded-sm bg-[#F59E0B]" />
            <span>Detected Change Mask</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <span className="size-2.5 rounded-sm bg-red-500" />
            <span>Urban Expansion</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <span className="size-2.5 rounded-sm bg-[#00C8FF]" />
            <span>Surface Water / Estuary</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <span className="size-2.5 rounded-sm bg-[#00E5A0]" />
            <span>Drawn AOI / Canopy Gain</span>
          </div>
        </div>
      </div>

      {/* Live Coordinate & Zoom Telemetry Bar */}
      <div className="glass-panel absolute right-3 bottom-3 z-10 flex items-center gap-3 rounded-lg px-3 py-1.5 font-mono text-[11px] text-slate-300">
        <span>
          LAT <strong className="text-white">{cursorCoords.lat.toFixed(4)}°</strong>
        </span>
        <span className="text-slate-600">|</span>
        <span>
          LNG <strong className="text-white">{cursorCoords.lng.toFixed(4)}°</strong>
        </span>
        <span className="hidden text-slate-600 sm:inline">|</span>
        <span className="hidden sm:inline">
          Z <strong className="text-[#00C8FF]">{mapState.zoom.toFixed(1)}</strong>
        </span>
      </div>
    </div>
  );
}
