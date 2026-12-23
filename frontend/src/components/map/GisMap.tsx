"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as turf from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  Popup,
  ScaleControl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
  type ImageSource,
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
  const [cursorCoords, setCursorCoords] = useState({
    lat: 17.6868,
    lng: 83.2185,
  });

  const selectedLocation = useTerraStore((s) => s.selectedLocation);
  const analysisSelection = useTerraStore((s) => s.analysisSelection);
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
          setInspectedPixel(pixel);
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

  // Update GeoJSON data sources & layer visibility/opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const aoiSource = map.getSource("aoi-radius") as GeoJSONSource | undefined;
    aoiSource?.setData(
      analysisSelection?.geometry ?? EMPTY_FC
    );

    let imageBounds: [number, number, number, number] | null = null;
    if (results.imageBounds) {
      imageBounds = [
        results.imageBounds.west,
        results.imageBounds.south,
        results.imageBounds.east,
        results.imageBounds.north,
      ];
    } else if (analysisSelection) {
      imageBounds = turf.bbox(analysisSelection.geometry) as [
        number,
        number,
        number,
        number,
      ];
    }
    const imageCoordinates = imageBounds
      ? ([
          [imageBounds[0], imageBounds[3]],
          [imageBounds[2], imageBounds[3]],
          [imageBounds[2], imageBounds[1]],
          [imageBounds[0], imageBounds[1]],
        ] as [[number, number], [number, number], [number, number], [number, number]])
      : null;

    if (
      map.isStyleLoaded() &&
      imageCoordinates &&
      /^(https?:|blob:)/.test(results.comparisonAssets.afterImageUrl) &&
      /^(https?:|blob:)/.test(results.comparisonAssets.changeOverlayUrl)
    ) {
      const afterSource = map.getSource("terralens-after");
      if (afterSource) {
        (afterSource as ImageSource).updateImage({
          url: results.comparisonAssets.afterImageUrl,
          coordinates: imageCoordinates,
        });
      } else {
        map.addSource("terralens-after", {
          type: "image",
          url: results.comparisonAssets.afterImageUrl,
          coordinates: imageCoordinates,
        });
      }
      if (!map.getLayer("terralens-after-layer")) {
        map.addLayer({
          id: "terralens-after-layer",
          type: "raster",
          source: "terralens-after",
          paint: { "raster-opacity": 0.0, "raster-fade-duration": 0 },
        }, "aoi-radius-fill");
      }

      const changeSourceImage = map.getSource("terralens-change");
      if (changeSourceImage) {
        (changeSourceImage as ImageSource).updateImage({
          url: results.comparisonAssets.changeOverlayUrl,
          coordinates: imageCoordinates,
        });
      } else {
        map.addSource("terralens-change", {
          type: "image",
          url: results.comparisonAssets.changeOverlayUrl,
          coordinates: imageCoordinates,
        });
      }
      if (!map.getLayer("terralens-change-layer")) {
        map.addLayer({
          id: "terralens-change-layer",
          type: "raster",
          source: "terralens-change",
          paint: { "raster-opacity": 0.0, "raster-fade-duration": 0 },
        }, "aoi-radius-fill");
      }
    }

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
    if (map.getLayer("terralens-after-layer") && trueColor) {
      map.setLayoutProperty(
        "terralens-after-layer",
        "visibility",
        trueColor.visible ? "visible" : "none"
      );
      map.setPaintProperty(
        "terralens-after-layer",
        "raster-opacity",
        (trueColor.opacity / 100) * 0.72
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
    if (map.getLayer("terralens-change-layer") && changeLayer) {
      map.setLayoutProperty(
        "terralens-change-layer",
        "visibility",
        changeLayer.visible ? "visible" : "none"
      );
      map.setPaintProperty(
        "terralens-change-layer",
        "raster-opacity",
        (changeLayer.opacity / 100) * 0.72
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
  }, [analysisSelection, layers, mapReady, results]);

  // Hotspot markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    hotspotElementsRef.current.clear();

    const hotspotLayer = layers.find((l) => l.id === "hotspots");
    if (!hotspotLayer?.visible) return;

    results.hotspots.forEach((hs, index) => {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", hs.zoneName);
      el.className = hotspotMarkerClass(false);
      el.textContent = String(index + 1);
      hotspotElementsRef.current.set(hs.id, el);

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

      const marker = new Marker({ element: el })
        .setLngLat(hs.coordinates)
        .setPopup(popup)
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [layers, mapReady, results.hotspots, setSelectedHotspotId]);

  useEffect(() => {
    hotspotElementsRef.current.forEach((element, hotspotId) => {
      element.className = hotspotMarkerClass(hotspotId === selectedHotspotId);
    });
  }, [selectedHotspotId]);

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
