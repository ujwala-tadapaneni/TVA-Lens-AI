import type { Feature, FeatureCollection, Polygon } from "geojson";

export type LandCoverClass =
  | "vegetation"
  | "urban"
  | "water"
  | "agriculture"
  | "barren";

export type DrawToolMode = "pan" | "rectangle" | "polygon" | "select";

export type LayerKey =
  | "trueColor"
  | "ndviHeatmap"
  | "changeMask"
  | "urbanGrowth"
  | "waterBodies"
  | "hotspots";

export type AnalysisStatus = "idle" | "queued" | "processing" | "completed" | "error";

export interface GeoLocation {
  id: string;
  name: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  zoom: number;
  description: string;
  biome: string;
}

export interface LayerConfig {
  id: LayerKey;
  label: string;
  description: string;
  visible: boolean;
  opacity: number;
  color: string;
  badge: string;
}

export interface LandClassBreakdown {
  key: LandCoverClass;
  label: string;
  areaSqKm: number;
  sharePct: number;
  changePct: number;
  color: string;
}

export interface AnnualTrendPoint {
  year: number;
  vegetation: number;
  urban: number;
  water: number;
  agriculture: number;
  barren: number;
  ndviMean: number;
  ndbiMean: number;
}

export interface TransitionMatrixRow {
  from: LandCoverClass;
  fromLabel: string;
  vegetation: number;
  urban: number;
  water: number;
  agriculture: number;
  barren: number;
}

export interface ChangeHotspot {
  id: string;
  zoneName: string;
  coordinates: [number, number];
  transitionType: string;
  fromClass: LandCoverClass;
  toClass: LandCoverClass;
  areaSqKm: number;
  severity: "Critical" | "High" | "Moderate" | "Low";
  confidence: number;
  ndviDelta: number;
  detectedYear: number;
  summary: string;
}

export interface AnalysisSummaryMetrics {
  totalAreaSqKm: number;
  changedAreaSqKm: number;
  changedAreaPct: number;
  vegetationLossSqKm: number;
  vegetationLossPct: number;
  urbanExpansionSqKm: number;
  urbanExpansionPct: number;
  waterLossSqKm: number;
  waterLossPct: number;
  agricultureLossSqKm: number;
  agricultureLossPct: number;
}

export interface AnalysisResult {
  analysisId: string;
  location: GeoLocation;
  startYear: number;
  endYear: number;
  radiusKm: number;
  polygonAreaSqKm: number | null;
  satelliteSource: string;
  cloudCoverPct: number;
  resolutionMeters: number;
  generatedAt: string;
  metrics: AnalysisSummaryMetrics;
  classDistribution: LandClassBreakdown[];
  annualTrend: AnnualTrendPoint[];
  transitionMatrix: TransitionMatrixRow[];
  hotspots: ChangeHotspot[];
  overlays: {
    changePolygons: FeatureCollection<Polygon>;
    urbanPolygons: FeatureCollection<Polygon>;
    waterPolygons: FeatureCollection<Polygon>;
    ndviGrid: FeatureCollection<Polygon>;
  };
  aiNarrative: string;
  comparisonAssets: {
    beforeImageUrl: string;
    afterImageUrl: string;
    ndviBeforeUrl: string;
    ndviAfterUrl: string;
    changeOverlayUrl: string;
  };
}

export interface AnalyzeRequestPayload {
  locationId: string;
  locationName?: string;
  latitude: number;
  longitude: number;
  startYear: number;
  endYear: number;
  radiusKm: number;
  aoiGeoJson?: Feature<Polygon> | null;
}

export interface AnalysisStatusResponse {
  analysisId: string;
  status: AnalysisStatus;
  progress: number;
  stage: string;
  etaSeconds: number;
}

export interface PixelInspectionResult {
  latitude: number;
  longitude: number;
  classBefore: LandCoverClass;
  classAfter: LandCoverClass;
  ndviBefore: number;
  ndviAfter: number;
  ndwiBefore: number;
  ndwiAfter: number;
  ndbiBefore: number;
  ndbiAfter: number;
  confidence: number;
  elevationMeters: number;
  zoneLabel: string;
}

export interface ValidationMetrics {
  modelName: string;
  backbone: string;
  datasetName: string;
  sampleCount: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  iou: number;
  kappa: number;
  classes: LandCoverClass[];
  classLabels: string[];
  confusionMatrix: number[][];
  perClassMetrics: {
    className: string;
    precision: number;
    recall: number;
    f1: number;
    iou: number;
    support: number;
  }[];
  epochCurve: {
    epoch: number;
    trainIoU: number;
    valIoU: number;
    f1: number;
  }[];
  limitations: {
    title: string;
    severity: "High" | "Medium" | "Low";
    description: string;
    mitigation: string;
  }[];
}

export interface ReportPayload {
  reportId: string;
  title: string;
  preparedFor: string;
  generatedAt: string;
  executiveSummary: string;
  keyFindings: string[];
  recommendations: string[];
  analysis: AnalysisResult;
  validationSnapshot: {
    accuracy: number;
    f1Score: number;
    iou: number;
  };
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  suggestedFollowUps?: string[];
}

export interface MapViewportState {
  latitude: number;
  longitude: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface HealthResponse {
  status: "healthy" | "degraded";
  version: string;
  modelLoaded: boolean;
  gpuAvailable: boolean;
  mode: "mock" | "live";
}
