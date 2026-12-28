import type {
  Feature,
  FeatureCollection,
  MultiPolygon,
  Polygon,
} from "geojson";

export type LandCoverClass =
  | "vegetation"
  | "urban"
  | "water"
  | "agriculture"
  | "barren";

export type LandCoverCategory =
  | "water"
  | "trees"
  | "grass"
  | "flooded_vegetation"
  | "crops"
  | "shrub_and_scrub"
  | "built"
  | "bare"
  | "snow_and_ice";

export type DrawToolMode = "pan" | "radius" | "polygon" | "select";

export type LayerKey =
  | "trueColor"
  | "ndviHeatmap"
  | "changeMask"
  | "urbanGrowth"
  | "vegetationLoss"
  | "vegetationGain"
  | "waterBodies"
  | "agriculturalChanges"
  | "uncertainAreas"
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
  category?: LandCoverCategory;
  label: string;
  areaSqKm: number;
  beforeAreaSqKm?: number;
  sharePct: number;
  changePct: number | null;
  color: string;
}

export interface AnnualTrendPoint {
  year: number;
  vegetation: number;
  urban: number;
  water: number;
  agriculture: number;
  barren: number;
  ndviMean: number | null;
  ndbiMean: number | null;
}

export interface TransitionMatrixRow {
  from: LandCoverClass;
  fromCategory?: LandCoverCategory;
  fromLabel: string;
  vegetation: number;
  urban: number;
  water: number;
  agriculture: number;
  barren: number;
  toValues?: Partial<Record<LandCoverCategory, number>>;
}

export interface ChangeHotspot {
  id: string;
  zoneName: string;
  coordinates: [number, number];
  transitionType: string;
  fromClass: LandCoverClass | null;
  toClass: LandCoverClass | null;
  areaSqKm: number;
  severity: "Critical" | "High" | "Moderate" | "Low";
  confidence: number | null;
  ndviDelta: number | null;
  detectedYear: number;
  summary: string;
}

export interface AnalysisSummaryMetrics {
  totalAreaSqKm: number;
  validAreaSqKm?: number | null;
  confidentAreaSqKm?: number | null;
  validCoveragePct?: number | null;
  unchangedAreaSqKm?: number | null;
  changedAreaSqKm: number;
  changedAreaPct: number | null;
  vegetationLossSqKm: number;
  vegetationGainSqKm?: number | null;
  vegetationLossPct: number | null;
  urbanExpansionSqKm: number;
  urbanExpansionPct: number | null;
  waterLossSqKm: number;
  waterGainSqKm?: number | null;
  waterLossPct: number | null;
  agricultureLossSqKm: number;
  agricultureGainSqKm?: number | null;
  agricultureLossPct: number | null;
  bareChangeSqKm?: number | null;
  uncertainAreaSqKm?: number | null;
}

export interface AnalysisSelection {
  mode: "radius" | "polygon";
  geometry: Feature<Polygon>;
  latitude: number;
  longitude: number;
  radiusKm: number | null;
  areaSqKm: number;
}

export interface AnalysisResult {
  analysisId: string;
  location: GeoLocation;
  startYear: number;
  endYear: number;
  radiusKm: number | null;
  polygonAreaSqKm: number | null;
  analysisSelection: AnalysisSelection | null;
  satelliteSource: string;
  cloudCoverPct: number | null;
  resolutionMeters: number;
  generatedAt: string;
  metrics: AnalysisSummaryMetrics;
  classDistribution: LandClassBreakdown[];
  transitionCategories?: LandCoverCategory[];
  annualTrend: AnnualTrendPoint[];
  transitionMatrix: TransitionMatrixRow[];
  hotspots: ChangeHotspot[];
  overlays?: {
    changePolygons: FeatureCollection<Polygon | MultiPolygon>;
    urbanPolygons: FeatureCollection<Polygon | MultiPolygon>;
    waterPolygons: FeatureCollection<Polygon | MultiPolygon>;
    ndviGrid: FeatureCollection<Polygon>;
  };
  aiNarrative: string;
  dataMode?: string;
  latestAvailable?: boolean;
  limitations?: string[];
  observationDates?: {
    before: string | null;
    after: string | null;
  };
  imageBounds?: {
    west: number;
    south: number;
    east: number;
    north: number;
  } | null;
  comparisonAssets: {
    beforeImageUrl: string;
    afterImageUrl: string;
    ndviBeforeUrl: string;
    ndviAfterUrl: string;
    ndwiBeforeUrl?: string;
    ndwiAfterUrl?: string;
    ndbiBeforeUrl?: string;
    ndbiAfterUrl?: string;
    classesBeforeUrl?: string;
    classesAfterUrl?: string;
    changeOverlayUrl: string;
    urbanExpansionUrl?: string;
    vegetationLossUrl?: string;
    vegetationGainUrl?: string;
    agriculturalLossUrl?: string;
    agriculturalGainUrl?: string;
    waterLossUrl?: string;
    waterGainUrl?: string;
    uncertainUrl?: string;
    ndviDifferenceUrl?: string;
  };
}

export interface AnalyzeRequestPayload {
  locationId: string;
  locationName?: string;
  latitude: number;
  longitude: number;
  startYear: number;
  endYear: number;
  radiusKm: number | null;
  aoiGeoJson?: Feature<Polygon> | null;
  latestAvailable?: boolean;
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
  classBefore: LandCoverClass | null;
  classAfter: LandCoverClass | null;
  ndviBefore: number | null;
  ndviAfter: number | null;
  ndwiBefore: number | null;
  ndwiAfter: number | null;
  ndbiBefore: number | null;
  ndbiAfter: number | null;
  confidence: number | null;
  elevationMeters: number | null;
  zoneLabel: string;
}

export interface DataQualityChecks {
  status: "good" | "limited" | "insufficient_data" | string;
  valid_coverage_pct?: number | null;
  uncertain_pct?: number | null;
  mean_confidence_before?: number | null;
  mean_confidence_after?: number | null;
  mean_s2_obs_before?: number | null;
  mean_s2_obs_after?: number | null;
  mean_dw_obs_before?: number | null;
  mean_dw_obs_after?: number | null;
  alignment_ok?: boolean;
  area_invariants_ok?: boolean;
  matrix_consistent?: boolean;
  spectral_only_change_pixels?: number;
  spectral_only_change_area_m2?: number;
  note?: string;
}

export interface BlindValidationSample {
  sample_id: string;
  row: number | null;
  column: number | null;
  longitude: number;
  latitude: number;
  reference_changed: string;
  review_notes: string;
}

export interface ValidationMetrics {
  status?: string;
  message?: string;
  skippedCount?: number;
  referenceCoveragePct?: number | null;
  dataQuality?: DataQualityChecks | null;
  modelName: string;
  backbone: string;
  datasetName: string;
  sampleCount: number;
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
  iou: number | null;
  kappa: number | null;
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
    accuracy: number | null;
    f1Score: number | null;
    iou: number | null;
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

export interface UserProfile {
  id: string;
  full_name: string;
  avatar_url?: string | null;
  organization: string;
  occupation: string;
  country: string;
  created_at: string;
  updated_at: string;
}

export interface UserPreferences {
  user_id: string;
  default_location: string;
  default_radius: number;
  preferred_map_layer: string;
  preferred_measurement_unit: "km2" | "ha" | "m2" | string;
  default_start_year: number;
  default_end_year: number;
  overlay_opacity: number;
  notification_preferences: {
    analysis_complete?: boolean;
    validation_reminder?: boolean;
    [key: string]: unknown;
  };
  created_at: string;
  updated_at: string;
}

export interface SavedLocation {
  id: string;
  user_id: string;
  location_name: string;
  custom_name: string;
  latitude: number;
  longitude: number;
  selection_type: "radius" | "polygon";
  radius_km: number | null;
  polygon_geometry: GeoJSON.Polygon | null;
  notes: string;
  created_at: string;
  updated_at: string;
}
