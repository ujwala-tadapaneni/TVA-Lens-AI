import { create } from "zustand";
import type { Feature, Polygon } from "geojson";
import {
  DEFAULT_LOCATION,
  INITIAL_LAYERS,
  SUGGESTED_AI_PROMPTS,
} from "@/lib/constants";
import { DEFAULT_ANALYSIS_RESULT } from "@/lib/mockData";
import type {
  AnalysisResult,
  AnalysisStatus,
  ChatMessage,
  DrawToolMode,
  GeoLocation,
  LayerConfig,
  LayerKey,
  MapViewportState,
  PixelInspectionResult,
} from "@/types";

interface TerraState {
  // Location & temporal query
  selectedLocation: GeoLocation;
  startYear: number;
  endYear: number;
  activeTimelineYear: number;
  radiusKm: number;

  // Drawing & AOI
  drawMode: DrawToolMode;
  drawnPolygon: Feature<Polygon> | null;
  drawnAreaSqKm: number | null;

  // Layers
  layers: LayerConfig[];

  // Analysis lifecycle
  analysisId: string;
  analysisStatus: AnalysisStatus;
  progress: number;
  progressStage: string;
  errorMessage: string | null;
  results: AnalysisResult;
  selectedHotspotId: string | null;
  inspectedPixel: PixelInspectionResult | null;

  // Map state
  mapState: MapViewportState;

  // UI & AI assistant
  leftSidebarOpen: boolean;
  rightPanelOpen: boolean;
  chatOpen: boolean;
  chatMessages: ChatMessage[];

  // Actions
  setSelectedLocation: (location: GeoLocation) => void;
  setYears: (startYear: number, endYear: number) => void;
  setActiveTimelineYear: (year: number) => void;
  setRadiusKm: (radiusKm: number) => void;
  setDrawMode: (mode: DrawToolMode) => void;
  setDrawnPolygon: (polygon: Feature<Polygon> | null, areaSqKm: number | null) => void;
  toggleLayer: (layerId: LayerKey) => void;
  setLayerOpacity: (layerId: LayerKey, opacity: number) => void;
  setAnalysisProgress: (progress: number, stage: string, status?: AnalysisStatus) => void;
  setAnalysisId: (analysisId: string) => void;
  setAnalysisResults: (results: AnalysisResult) => void;
  setAnalysisError: (message: string | null) => void;
  setSelectedHotspotId: (hotspotId: string | null) => void;
  setInspectedPixel: (pixel: PixelInspectionResult | null) => void;
  setMapState: (partial: Partial<MapViewportState>) => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setChatOpen: (open: boolean) => void;
  addChatMessage: (message: ChatMessage) => void;
  resetChat: () => void;
}

const INITIAL_CHAT_MESSAGE: ChatMessage = {
  id: "welcome-msg",
  role: "assistant",
  content:
    "Welcome to **TerraLens AI Assistant**. I have full context on your active **Visakhapatnam (2018–2025)** satellite analysis. Ask me about NDVI anomalies, urban hotspots, model IoU metrics, or environmental mitigation strategies.",
  timestamp: new Date().toISOString(),
  suggestedFollowUps: SUGGESTED_AI_PROMPTS,
};

export const useTerraStore = create<TerraState>((set) => ({
  selectedLocation: DEFAULT_LOCATION,
  startYear: 2018,
  endYear: 2025,
  activeTimelineYear: 2025,
  radiusKm: 15,

  drawMode: "pan",
  drawnPolygon: null,
  drawnAreaSqKm: null,

  layers: INITIAL_LAYERS,

  analysisId: DEFAULT_ANALYSIS_RESULT.analysisId,
  analysisStatus: "completed",
  progress: 100,
  progressStage: "Analysis synchronized",
  errorMessage: null,
  results: DEFAULT_ANALYSIS_RESULT,
  selectedHotspotId: DEFAULT_ANALYSIS_RESULT.hotspots[0]?.id ?? null,
  inspectedPixel: null,

  mapState: {
    latitude: DEFAULT_LOCATION.latitude,
    longitude: DEFAULT_LOCATION.longitude,
    zoom: DEFAULT_LOCATION.zoom,
    bearing: 0,
    pitch: 0,
  },

  leftSidebarOpen: true,
  rightPanelOpen: true,
  chatOpen: false,
  chatMessages: [INITIAL_CHAT_MESSAGE],

  setSelectedLocation: (location) =>
    set({
      selectedLocation: location,
      mapState: {
        latitude: location.latitude,
        longitude: location.longitude,
        zoom: location.zoom,
        bearing: 0,
        pitch: 0,
      },
      inspectedPixel: null,
    }),

  setYears: (startYear, endYear) =>
    set({
      startYear,
      endYear,
      activeTimelineYear: endYear,
    }),

  setActiveTimelineYear: (year) => set({ activeTimelineYear: year }),

  setRadiusKm: (radiusKm) => set({ radiusKm }),

  setDrawMode: (drawMode) => set({ drawMode }),

  setDrawnPolygon: (drawnPolygon, drawnAreaSqKm) =>
    set({ drawnPolygon, drawnAreaSqKm }),

  toggleLayer: (layerId) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === layerId ? { ...layer, visible: !layer.visible } : layer
      ),
    })),

  setLayerOpacity: (layerId, opacity) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === layerId ? { ...layer, opacity } : layer
      ),
    })),

  setAnalysisProgress: (progress, progressStage, status) =>
    set((state) => ({
      progress,
      progressStage,
      analysisStatus: status ?? state.analysisStatus,
    })),

  setAnalysisId: (analysisId) => set({ analysisId }),

  setAnalysisResults: (results) =>
    set({
      results,
      analysisId: results.analysisId,
      analysisStatus: "completed",
      progress: 100,
      progressStage: "Analysis synchronized",
      errorMessage: null,
      selectedHotspotId: results.hotspots[0]?.id ?? null,
    }),

  setAnalysisError: (errorMessage) =>
    set({
      errorMessage,
      analysisStatus: errorMessage ? "error" : "idle",
    }),

  setSelectedHotspotId: (selectedHotspotId) => set({ selectedHotspotId }),

  setInspectedPixel: (inspectedPixel) => set({ inspectedPixel }),

  setMapState: (partial) =>
    set((state) => ({
      mapState: { ...state.mapState, ...partial },
    })),

  setLeftSidebarOpen: (leftSidebarOpen) => set({ leftSidebarOpen }),

  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),

  setChatOpen: (chatOpen) => set({ chatOpen }),

  addChatMessage: (message) =>
    set((state) => ({
      chatMessages: [...state.chatMessages, message],
    })),

  resetChat: () => set({ chatMessages: [INITIAL_CHAT_MESSAGE] }),
}));
