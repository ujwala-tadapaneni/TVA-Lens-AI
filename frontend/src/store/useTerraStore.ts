import { create } from "zustand";
import type { Feature, Polygon } from "geojson";
import {
  DEFAULT_LOCATION,
  INITIAL_LAYERS,
  SUGGESTED_AI_PROMPTS,
} from "@/lib/constants";
import {
  createPolygonSelection,
  createRadiusSelection,
  sameAnalysisSelection,
} from "@/lib/analysisSelection";
import type {
  AnalysisResult,
  AnalysisSelection,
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
  latestAvailable: boolean;
  analysisSelection: AnalysisSelection | null;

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
  setRadiusCenter: (latitude: number, longitude: number) => void;
  setLatestAvailable: (latestAvailable: boolean) => void;
  setDrawMode: (mode: DrawToolMode) => void;
  setAnalysisSelection: (selection: AnalysisSelection | null) => void;
  setDrawnPolygon: (
    polygon: Feature<Polygon> | null,
    areaSqKm?: number | null
  ) => void;
  toggleLayer: (layerId: LayerKey) => void;
  setLayerOpacity: (layerId: LayerKey, opacity: number) => void;
  hideAllChanges: () => void;
  setAnalysisProgress: (progress: number, stage: string, status?: AnalysisStatus) => void;
  beginAnalysis: () => void;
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
  resetWorkspace: () => void;
}

export const ACTIVE_ANALYSIS_STORAGE_KEY = "terralens.analysisId";
let _storageScopeUserId: string | null = null;

export function setActiveStorageScope(userId: string | null) {
  _storageScopeUserId = userId;
}

function getScopedStorageKey(): string {
  return _storageScopeUserId
    ? `terralens.${_storageScopeUserId}.analysisId`
    : ACTIVE_ANALYSIS_STORAGE_KEY;
}

function persistAnalysisId(analysisId: string | null) {
  if (typeof window === "undefined") return;
  try {
    const key = getScopedStorageKey();
    if (analysisId) {
      window.localStorage.setItem(key, analysisId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch (error) {
    console.error("Unable to persist the active analysis ID.", error);
  }
}

function releaseComparisonAssets(result: AnalysisResult) {
  if (typeof URL === "undefined") return;
  for (const url of Object.values(result.comparisonAssets)) {
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
  }
}

function clearResults(state: TerraState): Partial<TerraState> {
  releaseComparisonAssets(state.results);
  persistAnalysisId(null);
  return {
    analysisId: "",
    analysisStatus: "idle",
    progress: 0,
    progressStage: "Ready",
    errorMessage: null,
    results: EMPTY_ANALYSIS_RESULT,
    selectedHotspotId: null,
    inspectedPixel: null,
  };
}

function selectionStateUpdate(
  state: TerraState,
  selection: AnalysisSelection | null
): Partial<TerraState> {
  if (sameAnalysisSelection(state.analysisSelection, selection)) return {};
  return {
    ...clearResults(state),
    analysisSelection: selection,
    drawnPolygon: selection?.mode === "polygon" ? selection.geometry : null,
    drawnAreaSqKm:
      selection?.mode === "polygon"
        ? Number(selection.areaSqKm.toFixed(2))
        : null,
  };
}

const INITIAL_CHAT_MESSAGE: ChatMessage = {
  id: "welcome-msg",
  role: "assistant",
  content:
    "Welcome to **TVA Lens AI Assistant**. Run an analysis to load measured satellite statistics, hotspots, and environmental observations.",
  timestamp: new Date().toISOString(),
  suggestedFollowUps: SUGGESTED_AI_PROMPTS,
};

const EMPTY_ANALYSIS_RESULT: AnalysisResult = {
  analysisId: "",
  location: DEFAULT_LOCATION,
  startYear: 2019,
  endYear: 2026,
  radiusKm: 1,
  analysisSelection: null,
  polygonAreaSqKm: null,
  satelliteSource: "No live analysis has been run",
  cloudCoverPct: null,
  resolutionMeters: 10,
  generatedAt: "",
  metrics: {
    totalAreaSqKm: 0,
    changedAreaSqKm: 0,
    changedAreaPct: 0,
    vegetationLossSqKm: 0,
    vegetationLossPct: 0,
    urbanExpansionSqKm: 0,
    urbanExpansionPct: 0,
    waterLossSqKm: 0,
    waterLossPct: 0,
    agricultureLossSqKm: 0,
    agricultureLossPct: 0,
  },
  classDistribution: [],
  annualTrend: [],
  transitionMatrix: [],
  hotspots: [],
  overlays: {
    changePolygons: { type: "FeatureCollection", features: [] },
    urbanPolygons: { type: "FeatureCollection", features: [] },
    waterPolygons: { type: "FeatureCollection", features: [] },
    ndviGrid: { type: "FeatureCollection", features: [] },
  },
  aiNarrative: "No analysis results are available. Run a satellite transformation analysis.",
  comparisonAssets: {
    beforeImageUrl: "",
    afterImageUrl: "",
    ndviBeforeUrl: "",
    ndviAfterUrl: "",
    changeOverlayUrl: "",
  },
};

export const useTerraStore = create<TerraState>((set, get) => ({
  selectedLocation: DEFAULT_LOCATION,
  startYear: 2019,
  endYear: 2026,
  activeTimelineYear: 2026,
  radiusKm: 1,
  latestAvailable: false,
  analysisSelection: null,

  drawMode: "pan",
  drawnPolygon: null,
  drawnAreaSqKm: null,

  layers: INITIAL_LAYERS,

  analysisId: "",
  analysisStatus: "idle",
  progress: 0,
  progressStage: "Ready",
  errorMessage: null,
  results: EMPTY_ANALYSIS_RESULT,
  selectedHotspotId: null,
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
    set((state) => ({
      ...(startYear !== state.startYear || endYear !== state.endYear ? clearResults(state) : {}),
      startYear,
      endYear,
      activeTimelineYear: endYear,
    })),

  setActiveTimelineYear: (year) => set({ activeTimelineYear: year }),

  setRadiusKm: (radiusKm) =>
    set((state) => {
      const selection =
        state.analysisSelection?.mode === "radius"
          ? createRadiusSelection(
              state.analysisSelection.latitude,
              state.analysisSelection.longitude,
              radiusKm
            )
          : null;
      return {
        radiusKm,
        ...selectionStateUpdate(state, selection),
      };
    }),
  setRadiusCenter: (latitude, longitude) =>
    set((state) => {
      const selection = createRadiusSelection(latitude, longitude, state.radiusKm);
      return {
        ...selectionStateUpdate(state, selection),
      };
    }),
  setLatestAvailable: (latestAvailable) => set((state) => ({
    ...(latestAvailable !== state.latestAvailable ? clearResults(state) : {}),
    latestAvailable,
  })),

  setDrawMode: (drawMode) =>
    set((state) => {
      const selectionMode = state.analysisSelection?.mode;
      const shouldClearSelection =
        (drawMode === "radius" && selectionMode === "polygon") ||
        (drawMode === "polygon" && selectionMode === "radius");
      return {
        drawMode,
        ...(shouldClearSelection ? selectionStateUpdate(state, null) : {}),
      };
    }),

  setAnalysisSelection: (selection) =>
    set((state) => selectionStateUpdate(state, selection)),

  setDrawnPolygon: (drawnPolygon) =>
    set((state) =>
      selectionStateUpdate(
        state,
        drawnPolygon ? createPolygonSelection(drawnPolygon) : null
      )
    ),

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

  hideAllChanges: () =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === "hotspots" ? layer : { ...layer, visible: false }
      ),
    })),

  setAnalysisProgress: (progress, progressStage, status) =>
    set((state) => ({
      progress,
      progressStage,
      analysisStatus: status ?? state.analysisStatus,
    })),

  beginAnalysis: () => {
    releaseComparisonAssets(get().results);
    persistAnalysisId(null);
    set({
      analysisId: "",
      analysisStatus: "processing",
      progress: 0,
      progressStage: "Queued",
      errorMessage: null,
      results: EMPTY_ANALYSIS_RESULT,
      selectedHotspotId: null,
      inspectedPixel: null,
    });
  },

  setAnalysisId: (analysisId) => {
    persistAnalysisId(analysisId || null);
    set({ analysisId });
  },

  setAnalysisResults: (results) => {
    if (get().results !== results) releaseComparisonAssets(get().results);
    persistAnalysisId(results.analysisId);
    set((state) => ({
      results,
      analysisId: results.analysisId,
      activeTimelineYear: results.endYear,
      latestAvailable: results.latestAvailable ?? false,
      selectedLocation: results.location,
      inspectedPixel: null,
      drawMode: "pan",
      analysisSelection: results.analysisSelection,
      drawnPolygon:
        results.analysisSelection?.mode === "polygon"
          ? results.analysisSelection.geometry
          : null,
      drawnAreaSqKm:
        results.analysisSelection?.mode === "polygon"
          ? Number(results.analysisSelection.areaSqKm.toFixed(2))
          : null,
      startYear: results.startYear,
      endYear: results.endYear,
      radiusKm: results.radiusKm ?? state.radiusKm,
      mapState: {
        ...state.mapState,
        latitude: results.location.latitude,
        longitude: results.location.longitude,
      },
      analysisStatus: "completed",
      progress: 100,
      progressStage: "Analysis synchronized",
      errorMessage: null,
      selectedHotspotId: results.hotspots[0]?.id ?? null,
    }));
  },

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

  resetWorkspace: () => {
    releaseComparisonAssets(get().results);
    persistAnalysisId(null);
    set({
      selectedLocation: DEFAULT_LOCATION,
      startYear: 2019,
      endYear: 2026,
      activeTimelineYear: 2026,
      radiusKm: 1,
      latestAvailable: false,
      analysisSelection: null,
      drawMode: "pan",
      drawnPolygon: null,
      drawnAreaSqKm: null,
      layers: INITIAL_LAYERS,
      analysisId: "",
      analysisStatus: "idle",
      progress: 0,
      progressStage: "Ready",
      errorMessage: null,
      results: EMPTY_ANALYSIS_RESULT,
      selectedHotspotId: null,
      inspectedPixel: null,
      chatMessages: [INITIAL_CHAT_MESSAGE],
    });
  },
}));
