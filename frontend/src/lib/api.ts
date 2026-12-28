import axios from "axios";
import { formatChangeArea } from "@/lib/utils";
import { cloud, supabase } from "./supabase";
import { PRESET_LOCATIONS } from "@/lib/constants";
import {
  createPolygonSelection,
  createRadiusSelection,
} from "@/lib/analysisSelection";
import {
  DEFAULT_ANALYSIS_RESULT,
  generateMockAnalysis,
  generateMockChatReply,
  generateMockReport,
  getMockPixelInspection,
  MOCK_HEALTH,
  MOCK_VALIDATION_METRICS,
} from "@/lib/mockData";
import type {
  AnalysisResult,
  AnalysisSelection,
  AnalysisStatus,
  AnalysisStatusResponse,
  AnalyzeRequestPayload,
  GeoLocation,
  HealthResponse,
  LayerConfig,
  LandCoverCategory,
  LandCoverClass,
  PixelInspectionResult,
  ReportPayload,
  SavedLocation,
  UserPreferences,
  UserProfile,
  ValidationMetrics,
} from "@/types";

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

function resolveApiBaseUrl(): string {
  if (process.env.TVA_PROXY_ENABLED === "1" && typeof window !== "undefined") {
    return window.location.origin;
  }
  const configured = (process.env.NEXT_PUBLIC_API_URL || "").trim().replace(/\/$/, "");
  const fallback = "http://localhost:8000";
  const url = configured || fallback;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("NEXT_PUBLIC_API_URL is not a valid URL.");
  }
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (process.env.NODE_ENV === "production" && !isLocal && parsed.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_API_URL must use HTTPS in production.");
  }
  return url;
}

const API_BASE_URL = resolveApiBaseUrl();

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use(async (config) => {
  if (!cloud) return config;
  const baseUrl = config.baseURL ?? API_BASE_URL;
  const targetUrl = new URL(config.url ?? "", baseUrl);
  if (targetUrl.origin !== new URL(baseUrl).origin) {
    throw new Error("Refusing to send an authenticated request to another origin.");
  }
  if (targetUrl.pathname.startsWith("/api/") || targetUrl.pathname.startsWith("/outputs/")) {
    if (!supabase) {
      throw new Error("Supabase frontend settings are incomplete. Check the public URL and key.");
    }
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("Unable to verify your sign-in session.");
    if (data.session) {
      config.headers.set("Authorization", `Bearer ${data.session.access_token}`);
    } else if (targetUrl.pathname === "/api/analyze") {
      throw new Error("Sign in before starting an analysis.");
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const request = error.config;
      const transient = status === 502 || status === 504 ||
        (status === 503 && !error.response?.data?.detail) ||
        (!error.response && ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(error.code ?? ""));
      // Only replay reads. A lost POST response may already have created a job.
      if (transient && request?.method === "get") {
        const retry = request as typeof request & { readRetries?: number };
        const attempts = retry.readRetries ?? 0;
        if (attempts < 2 && !retry.signal?.aborted) {
          retry.readRetries = attempts + 1;
          await delay(1000 * 2 ** attempts);
          return apiClient.request(retry);
        }
      }
      if (transient) {
        const message = request?.url === "/api/analyze"
          ? "The connection dropped while submitting. Check History before retrying to avoid a duplicate search."
          : "The analysis server is taking too long to respond. Check your connection and try again.";
        throw new Error(message);
      }
      if (status === 401) {
        return Promise.reject(new Error("Your sign-in session expired. Sign in again."));
      }
      if (status === 503 && cloud) {
        return Promise.reject(
          new Error("Saved analysis storage is unavailable. Check the backend Supabase configuration and retry.")
        );
      }
      if (status === 422) {
        const detail = error.response?.data?.detail;
        if (Array.isArray(detail)) {
          const messages = detail.map((item: { loc?: unknown[]; msg?: string }) => {
            const loc = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
            const field = typeof loc === "string" ? loc : "request";
            return `${field}: ${item.msg ?? "invalid value"}`;
          });
          return Promise.reject(new Error(messages.join("; ")));
        }
        if (typeof detail === "string") return Promise.reject(new Error(detail));
      }
      if (status === 429) return Promise.reject(new Error("Analysis capacity is full. Please retry shortly."));
      if (status === 409) return Promise.reject(new Error("Analysis is still processing or could not be completed."));
    }
    if (error instanceof Error) return Promise.reject(error);
    return Promise.reject(new Error("Unable to reach the TVA Lens AI backend."));
  }
);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type RawClassStat = {
  area_km2?: number;
  percentage?: number;
  share_pct?: number;
};

type RawBackendResult = {
  analysis_id: string;
  location: string;
  latitude: number;
  longitude: number;
  start_year: number;
  end_year: number;
  radius_km: number | null;
  analysis_selection?: {
    mode: "radius" | "polygon";
    geometry: GeoJSON.Polygon;
    latitude: number;
    longitude: number;
    radius_km: number | null;
    area_km2: number;
  };
  generated_at: string;
  source: string;
  spectral_summary?: { ndvi?: { before?: { mean?: number | null }; after?: { mean?: number | null } } };
  changed_area_km2?: number;
  valid_area_km2?: number;
  vegetation_loss_km2?: number;
  vegetation_gain_km2?: number;
  urban_expansion_km2?: number;
  water_loss_km2?: number;
  water_gain_km2?: number;
  agricultural_loss_km2?: number;
  total_area_km2?: number;
  valid_percent?: number;
  metrics?: Record<string, number | null>;
  land_cover_distribution?: {
    before?: Record<string, RawClassStat>;
    after?: Record<string, RawClassStat>;
  };
  land_cover_before?: Record<string, RawClassStat>;
  land_cover_after?: Record<string, RawClassStat>;
  transformation_matrix?: Record<string, Record<string, number>>;
  transition_matrix_km2?: Record<string, Record<string, number>>;
  specific_transitions_km2?: Record<string, number>;
  net_change?: Record<string, { percent_change?: number | null }>;
  summary: string;
  mode?: string;
  dataset_limitations?: string[];
  limitations?: string[];
  latest_available?: boolean;
  before_period?: { start_date: string; end_date_exclusive: string };
  after_period?: { start_date: string; end_date_exclusive: string; s2_scene_count?: number };
};

type RawBackendLayers = {
  bounds?: {
    west: number;
    south: number;
    east: number;
    north: number;
  };
  layers?: Record<string, { url?: string }>;
};

type RawBackendMetadata = {
  resolution_approx_m?: number;
  before_period?: { start_date?: string };
  after_period?: { start_date?: string };
};

type RawBackendHotspots = {
  hotspots?: Array<{
    hotspot_id: string;
    center_lat: number;
    center_lon: number;
    dominant_change: string;
    changed_area_km2: number;
    rank: number;
    severity: string;
    bounds?: { west: number; south: number; east: number; north: number };
    geometry?: GeoJSON.Polygon | GeoJSON.MultiPolygon;
    changed_percent?: number;
    confidence?: number;
    ndvi_delta?: number;
    vegetation_loss_km2?: number;
    urban_expansion_km2?: number;
    water_loss_km2?: number;
    agricultural_loss_km2?: number;
    total_area_km2?: number;
  }>;
};

const CLASS_INFO: Record<
  LandCoverCategory,
  { label: string; logicalClass: LandCoverClass; color: string }
> = {
  water: { label: "Water", logicalClass: "water", color: "#00C8FF" },
  trees: { label: "Trees", logicalClass: "vegetation", color: "#00E5A0" },
  grass: { label: "Grass", logicalClass: "vegetation", color: "#22C55E" },
  flooded_vegetation: {
    label: "Flooded vegetation",
    logicalClass: "vegetation",
    color: "#14B8A6",
  },
  crops: { label: "Crops", logicalClass: "agriculture", color: "#F59E0B" },
  shrub_and_scrub: {
    label: "Shrub & scrub",
    logicalClass: "vegetation",
    color: "#84CC16",
  },
  built: { label: "Built-up", logicalClass: "urban", color: "#EF4444" },
  bare: { label: "Bare ground", logicalClass: "barren", color: "#94A3B8" },
  snow_and_ice: {
    label: "Snow & ice",
    logicalClass: "barren",
    color: "#E2E8F0",
  },
};

const LAND_COVER_CATEGORIES = Object.keys(CLASS_INFO) as LandCoverCategory[];

function isLandCoverCategory(value: string): value is LandCoverCategory {
  return Object.prototype.hasOwnProperty.call(CLASS_INFO, value);
}

function hotspotClasses(change: string): {
  fromClass: LandCoverClass | null;
  toClass: LandCoverClass | null;
} {
  const normalize = (value: string): LandCoverClass | null => {
    if (value.includes("vegetation") || value === "trees" || value === "grass") {
      return "vegetation";
    }
    if (value.includes("urban") || value === "built") return "urban";
    if (value.includes("water")) return "water";
    if (value.includes("agricultur") || value === "crops") return "agriculture";
    if (value.includes("bare") || value.includes("barren")) return "barren";
    return null;
  };
  const [from, to] = change.toLowerCase().split("_to_");
  if (to) return { fromClass: normalize(from), toClass: normalize(to) };
  if (change.toLowerCase().endsWith("_loss")) {
    return { fromClass: normalize(change), toClass: null };
  }
  if (change.toLowerCase().endsWith("_gain")) {
    return { fromClass: null, toClass: normalize(change) };
  }
  return { fromClass: null, toClass: null };
}

function mapLiveResult(
  raw: RawBackendResult,
  hotspots: RawBackendHotspots,
  layers: RawBackendLayers,
  metadata: RawBackendMetadata,
  payload?: AnalyzeRequestPayload
): AnalysisResult {
  const location: GeoLocation = {
    id: payload?.locationId ?? raw.location.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: raw.location,
    region: "Custom AOI",
    country: "India",
    latitude: raw.latitude,
    longitude: raw.longitude,
    zoom: 11,
    description: "Custom satellite analysis area",
    biome: "Selected area",
  };
  let analysisSelection: AnalysisSelection | null = null;
  if (raw.analysis_selection) {
    const selection = raw.analysis_selection;
    analysisSelection = {
      mode: selection.mode,
      geometry: {
        type: "Feature",
        properties: {},
        geometry: selection.geometry,
      },
      latitude: selection.latitude,
      longitude: selection.longitude,
      radiusKm: selection.radius_km,
      areaSqKm: selection.area_km2,
    };
  } else if (payload?.aoiGeoJson) {
    analysisSelection = createPolygonSelection(payload.aoiGeoJson);
  } else if (payload && payload.radiusKm !== null) {
    analysisSelection = createRadiusSelection(
      payload.latitude,
      payload.longitude,
      payload.radiusKm
    );
  } else if (raw.radius_km !== null) {
    analysisSelection = createRadiusSelection(
      raw.latitude,
      raw.longitude,
      raw.radius_km
    );
  }
  const before = raw.land_cover_before ?? raw.land_cover_distribution?.before ?? {};
  const after = raw.land_cover_after ?? raw.land_cover_distribution?.after ?? {};
  const metric = (key: string, fallback?: number): number | null => {
    const value = raw.metrics?.[key] ?? fallback;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const areaFor = (distribution: Record<string, RawClassStat>, category: string) =>
    distribution[category]?.area_km2 ?? 0;
  const sumArea = (distribution: Record<string, RawClassStat>, categories: string[]) =>
    categories.reduce((sum, category) => sum + areaFor(distribution, category), 0);
  const baselineArea = (category: string) => areaFor(before, category);
  const percentOfBaseline = (change: number | null, base: number) =>
    change === null || base <= 0 ? null : (change / base) * 100;
  const totalArea = metric("total_area_km2", raw.total_area_km2);
  const validArea = metric(
    "valid_analyzed_area_km2",
    metric("valid_area_km2", raw.valid_area_km2) ?? undefined
  );
  const changedM2 = metric("changed_area_m2");
  const changedArea = changedM2 === null ? metric("changed_area_km2", raw.changed_area_km2) : changedM2 / 1_000_000;
  const vegetationLoss = metric("vegetation_loss_km2", raw.vegetation_loss_km2);
  const vegetationGain = metric("vegetation_gain_km2", raw.vegetation_gain_km2);
  const urbanExpansion = metric("urban_expansion_km2", raw.urban_expansion_km2);
  const waterLoss = metric("water_loss_km2", raw.water_loss_km2);
  const waterGain = metric("water_gain_km2", raw.water_gain_km2);
  const agricultureLoss = metric("agricultural_loss_km2", raw.agricultural_loss_km2);
  const agricultureGain = metric("agricultural_gain_km2");
  // New runs use confident pixels. Older archives only record valid coverage.
  const confidentM2 = metric("confident_area_m2");
  const confidentArea = confidentM2 === null ? metric("confident_area_km2") : confidentM2 / 1_000_000;
  const denominator = confidentArea ?? (metric("valid_area_m2") ?? (validArea ?? 0) * 1_000_000) / 1_000_000;
  const changedPct = changedArea !== null && denominator > 0
    ? metric("changed_area_pct") ?? Number(((changedArea / denominator) * 100).toFixed(2))
    : null;
  const layerUrl = (name: string) => {
    const url = layers.layers?.[name]?.url;
    return url ? new URL(url, API_BASE_URL).toString() : "";
  };
  const mapDistribution = (distribution: Record<string, RawClassStat>) =>
    LAND_COVER_CATEGORIES.map((category) => {
      const info = CLASS_INFO[category];
      const stat = distribution[category];
      const area = stat?.area_km2 ?? 0;
      const beforeArea = before[category]?.area_km2 ?? 0;
      const delta = raw.net_change?.[category]?.percent_change;
      const pctChange =
        typeof delta === "number"
          ? delta
          : beforeArea > 0
            ? ((area - beforeArea) / beforeArea) * 100
            : null;
      const share =
        stat?.percentage ??
        stat?.share_pct ??
        (validArea && validArea > 0 ? (area / validArea) * 100 : 0);
      return {
        key: info.logicalClass,
        category,
        label: info.label,
        areaSqKm: area,
        beforeAreaSqKm: beforeArea,
        sharePct: share,
        changePct: pctChange,
        color: info.color,
      };
    });

  const changeHotspots = (hotspots.hotspots ?? []).map((hotspot) => ({
    id: hotspot.hotspot_id,
    zoneName: hotspot.dominant_change.replaceAll("_", " "),
    coordinates: [hotspot.center_lon, hotspot.center_lat] as [number, number],
    transitionType: hotspot.dominant_change.replaceAll("_", " "),
    ...hotspotClasses(hotspot.dominant_change),
    areaSqKm: hotspot.changed_area_km2,
    severity:
      hotspot.severity.toLowerCase() === "critical"
        ? ("Critical" as const)
        : hotspot.severity.toLowerCase() === "high"
          ? ("High" as const)
          : hotspot.severity.toLowerCase() === "medium" ||
              hotspot.severity.toLowerCase() === "moderate"
            ? ("Moderate" as const)
            : ("Low" as const),
    confidence:
      typeof hotspot.confidence === "number" ? hotspot.confidence : null,
    ndviDelta:
      typeof hotspot.ndvi_delta === "number" ? hotspot.ndvi_delta : null,
    detectedYear: raw.end_year,
    summary: `${hotspot.dominant_change.replaceAll("_", " ")} detected across ${hotspot.changed_area_km2.toFixed(4)} km².`,
  }));

  const toAnnualPoint = (year: number, distribution: Record<string, RawClassStat>) => {
    return {
      year,
      vegetation: sumArea(distribution, [
        "trees",
        "grass",
        "flooded_vegetation",
        "shrub_and_scrub",
      ]),
      urban: areaFor(distribution, "built"),
      water: areaFor(distribution, "water"),
      agriculture: areaFor(distribution, "crops"),
      barren: areaFor(distribution, "bare") + areaFor(distribution, "snow_and_ice"),
      ndviMean: raw.spectral_summary?.ndvi?.[year === raw.start_year ? "before" : "after"]?.mean ?? null,
      ndbiMean: null,
    };
  };

  const transitionMatrix: AnalysisResult["transitionMatrix"] = [];
  const rawMatrix = raw.transition_matrix_km2 ?? raw.transformation_matrix ?? {};
  for (const [fromCategory, destinations] of Object.entries(rawMatrix)) {
    if (!isLandCoverCategory(fromCategory)) continue;
    const grouped = {
      vegetation:
        (destinations.trees ?? 0) +
        (destinations.grass ?? 0) +
        (destinations.flooded_vegetation ?? 0) +
        (destinations.shrub_and_scrub ?? 0),
      urban: destinations.built ?? 0,
      water: destinations.water ?? 0,
      agriculture: destinations.crops ?? 0,
      barren: (destinations.bare ?? 0) + (destinations.snow_and_ice ?? 0),
    };
    transitionMatrix.push({
      from: CLASS_INFO[fromCategory].logicalClass,
      fromCategory,
      fromLabel: CLASS_INFO[fromCategory].label,
      ...grouped,
      toValues: Object.fromEntries(
        Object.entries(destinations).filter(([category]) =>
          isLandCoverCategory(category)
        )
      ) as Partial<Record<LandCoverCategory, number>>,
    });
  }

  // Hotspot footprints summarize ranked zones. Only the per-pixel PNGs
  // represent the complete change mask, including changes outside the top eight.
  const beforeDate =
    metadata.before_period?.start_date ?? raw.before_period?.start_date ?? null;
  const afterDate =
    metadata.after_period?.start_date ?? raw.after_period?.start_date ?? null;
  const validCoverage =
    metric("valid_coverage_pct", raw.valid_percent) ??
    (totalArea && validArea !== null && totalArea > 0
      ? (validArea / totalArea) * 100
      : null);

  return {
    analysisId: raw.analysis_id,
    location,
    startYear: raw.start_year,
    endYear: raw.end_year,
    radiusKm: raw.radius_km,
    analysisSelection,
    polygonAreaSqKm:
      analysisSelection?.mode === "polygon"
        ? analysisSelection.areaSqKm
        : null,
    satelliteSource: raw.latest_available
      ? `${raw.source || "Google Earth Engine"} — latest window ${afterDate ?? ""} to ${raw.after_period?.end_date_exclusive ?? ""}`
      : raw.source || "Google Earth Engine",
    cloudCoverPct: null,
    resolutionMeters: metadata.resolution_approx_m ?? 10,
    generatedAt: raw.generated_at,
    metrics: {
      totalAreaSqKm: totalArea ?? 0,
      validAreaSqKm: validArea,
      confidentAreaSqKm: confidentArea,
      validCoveragePct: validCoverage,
      unchangedAreaSqKm: metric("unchanged_area_km2"),
      changedAreaSqKm: changedArea ?? 0,
      changedAreaPct: changedPct,
      vegetationLossSqKm: vegetationLoss ?? 0,
      vegetationGainSqKm: vegetationGain,
      vegetationLossPct: percentOfBaseline(
        vegetationLoss,
        sumArea(before, ["trees", "grass", "flooded_vegetation", "shrub_and_scrub"])
      ),
      urbanExpansionSqKm: urbanExpansion ?? 0,
      urbanExpansionPct: percentOfBaseline(urbanExpansion, baselineArea("built")),
      waterLossSqKm: waterLoss ?? 0,
      waterGainSqKm: waterGain,
      waterLossPct: percentOfBaseline(waterLoss, baselineArea("water")),
      agricultureLossSqKm: agricultureLoss ?? 0,
      agricultureGainSqKm: agricultureGain,
      agricultureLossPct: percentOfBaseline(agricultureLoss, baselineArea("crops")),
      bareChangeSqKm: metric("bare_change_km2", metric("bare_ground_changes_km2") ?? undefined),
      uncertainAreaSqKm: metric("uncertain_area_km2"),
    },
    classDistribution: mapDistribution(after),
    transitionCategories: LAND_COVER_CATEGORIES,
    annualTrend: [
      toAnnualPoint(raw.start_year, before),
      toAnnualPoint(raw.end_year, after),
    ],
    transitionMatrix,
    hotspots: changeHotspots,
    latestAvailable: Boolean(raw.latest_available),
    aiNarrative: raw.summary,
    dataMode: raw.mode,
    limitations: raw.dataset_limitations ?? raw.limitations ?? [],
    observationDates: { before: beforeDate, after: afterDate },
    imageBounds: layers.bounds ?? null,
    comparisonAssets: {
      beforeImageUrl: layerUrl("before"),
      afterImageUrl: layerUrl("after"),
      ndviBeforeUrl: layerUrl("before_ndvi"),
      ndviAfterUrl: layerUrl("after_ndvi"),
      changeOverlayUrl: layerUrl("changed"),
      urbanExpansionUrl: layerUrl("urban_expansion"),
      vegetationLossUrl: layerUrl("vegetation_loss"),
      vegetationGainUrl: layerUrl("vegetation_gain"),
      agriculturalLossUrl: layerUrl("agricultural_loss"),
      agriculturalGainUrl: layerUrl("agricultural_gain"),
      waterGainUrl: layerUrl("water_gain"),
      waterLossUrl: layerUrl("water_loss"),
      uncertainUrl: layerUrl("uncertain"),
      ndviDifferenceUrl: layerUrl("ndvi_difference"),
    },
  };
}

async function loadLiveAnalysis(
  analysisId: string,
  payload?: AnalyzeRequestPayload
): Promise<AnalysisResult> {
  const [resultsResponse, hotspotsResponse, layersResponse, metadataResponse] =
    await Promise.all([
      apiClient.get<RawBackendResult>(`/api/results/${analysisId}`),
      apiClient.get<RawBackendHotspots>(`/api/hotspots/${analysisId}`),
      apiClient.get<RawBackendLayers>(`/api/layers/${analysisId}`),
      apiClient.get<RawBackendMetadata>(`/api/metadata/${analysisId}`),
    ]);

  const result = mapLiveResult(
    resultsResponse.data,
    hotspotsResponse.data,
    layersResponse.data,
    metadataResponse.data,
    payload
  );
  if (!result.comparisonAssets.changeOverlayUrl) {
    throw new Error("The change mask is missing for this analysis. Run the search again.");
  }
  if (!result.comparisonAssets.beforeImageUrl || !result.comparisonAssets.afterImageUrl) {
    throw new Error("This analysis does not contain both historical and recent satellite imagery.");
  }
  if (
    !result.imageBounds ||
    !Number.isFinite(result.imageBounds.west) ||
    !Number.isFinite(result.imageBounds.south) ||
    !Number.isFinite(result.imageBounds.east) ||
    !Number.isFinite(result.imageBounds.north) ||
    result.imageBounds.west >= result.imageBounds.east ||
    result.imageBounds.south >= result.imageBounds.north
  ) {
    throw new Error("Geographic bounds are missing for this analysis's image layers.");
  }
  if (cloud) {
    const apiOrigin = new URL(API_BASE_URL).origin;
    const imageEntries = Object.entries(result.comparisonAssets).filter(
      (entry): entry is [string, string] => Boolean(entry[1])
    );
    const images = await Promise.all(
      imageEntries.map(async ([key, src]) => {
        const url = new URL(src, API_BASE_URL);
        if (
          url.origin !== apiOrigin ||
          !url.pathname.startsWith(`/outputs/${analysisId}/`)
        ) {
          throw new Error("The analysis contains an unexpected image URL.");
        }
        const response = await apiClient.get<Blob>(url.pathname, {
          responseType: "blob",
          timeout: 60000,
        });
        return [key, response.data] as const;
      })
    );
    Object.assign(
      result.comparisonAssets,
      Object.fromEntries(
        images.map(([key, blob]) => [key, URL.createObjectURL(blob)])
      )
    );
  }
  return result;
}

export interface HistoryPage {
  count: number;
  next_offset: number | null;
  analyses: Array<{
    analysis_id: string;
    created_at: string;
    finished_at?: string | null;
    location: string;
    status: "processing" | "completed" | "failed";
    mode: "simulated" | "earthengine";
    error_message?: string | null;
    start_year: number;
    end_year: number;
    request_data: {
      latitude: number;
      longitude: number;
      geometry?: GeoJSON.Polygon | null;
      radius_km?: number | null;
      selection_type?: "radius" | "polygon";
      latest_available?: boolean;
    };
    total_area_km2?: number | null;
    changed_area_km2?: number | null;
    report_available: boolean;
  }>;
}

const mockAnalysisCache = new Map<string, AnalysisResult>();
mockAnalysisCache.set(DEFAULT_ANALYSIS_RESULT.analysisId, DEFAULT_ANALYSIS_RESULT);

export const terraApi = {
  async history(
    offset: number,
    filters: {
      search?: string;
      status?: string;
      year?: number;
      mode?: string;
      selection_type?: string;
    } = {}
  ): Promise<HistoryPage> {
    const params = Object.fromEntries(
      Object.entries({ limit: 20, offset, ...filters }).filter(
        ([, value]) => value !== "" && value !== undefined
      )
    );
    return (await apiClient.get<HistoryPage>("/api/history", { params })).data;
  },

  async download(id: string, kind: "pdf" | "zip") {
    const route =
      kind === "pdf"
        ? `/api/report/${encodeURIComponent(id)}`
        : `/api/history/${encodeURIComponent(id)}/archive`;
    const { data } = await apiClient.get<Blob>(route, {
      responseType: "blob",
      timeout: 120000,
    });
    const link = document.createElement("a");
    link.download = `terralens-${id}.${kind}`;
    link.href = URL.createObjectURL(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },

  async downloadValidationTemplate(id: string) {
    const { data } = await apiClient.get<Blob>(
      `/api/validation/${encodeURIComponent(id)}/template`,
      { responseType: "blob" }
    );
    const link = document.createElement("a");
    link.download = `terralens-labels-${id}.csv`;
    link.href = URL.createObjectURL(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },

  async downloadBlindReviewSheet(id: string) {
    const { data } = await apiClient.get<Blob>(
      `/api/validation/${encodeURIComponent(id)}/sheet`,
      { responseType: "blob", timeout: 120000 }
    );
    const link = document.createElement("a");
    link.download = `terralens-blind-review-${id}.pdf`;
    link.href = URL.createObjectURL(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },

  async uploadValidationCsv(id: string, file: File) {
    const formData = new FormData();
    formData.append("file", file);
    // Let the browser/Axios set multipart/form-data with its boundary automatically.
    const { data } = await apiClient.post(
      `/api/validation/${encodeURIComponent(id)}/import`,
      formData,
      { headers: { "Content-Type": undefined }, timeout: 120000 }
    );
    return data;
  },

  async validationSamples(id: string): Promise<{
    analysis_id: string;
    count: number;
    observation_dates: {
      before_start?: string | null;
      before_end?: string | null;
      after_start?: string | null;
      after_end?: string | null;
    };
    samples: Array<{
      sample_id: string;
      row: number | null;
      column: number | null;
      longitude: number;
      latitude: number;
      reference_changed: string;
      review_notes: string;
    }>;
  }> {
    const { data } = await apiClient.get(`/api/validation/${encodeURIComponent(id)}/samples`);
    return data;
  },

  async submitValidationReviews(
    id: string,
    reviews: Array<{ sample_id: string; reference_changed: string; review_notes: string }>
  ) {
    const { data } = await apiClient.post(
      `/api/validation/${encodeURIComponent(id)}/submit`,
      { reviews },
      { timeout: 120000 }
    );
    return data;
  },

  async downloadCsv(id: string) {
    const { data } = await apiClient.get<Blob>(
      `/api/export/${encodeURIComponent(id)}/csv`,
      { responseType: "blob" }
    );
    const link = document.createElement("a");
    link.download = `terralens-${id}.csv`;
    link.href = URL.createObjectURL(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },

  async downloadJson(id: string) {
    const { data } = await apiClient.get<Blob>(
      `/api/export/${encodeURIComponent(id)}/json`,
      { responseType: "blob" }
    );
    const link = document.createElement("a");
    link.download = `terralens-${id}.json`;
    link.href = URL.createObjectURL(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  },

  async renameHistory(id: string, location: string) {
    return (await apiClient.patch(`/api/history/${encodeURIComponent(id)}`, { location })).data;
  },

  async deleteHistory(id: string) {
    return (await apiClient.delete(`/api/history/${encodeURIComponent(id)}`)).data;
  },

  async getAccountSummary(): Promise<{
    total_analyses: number;
    total_reports: number;
    saved_locations_count: number;
    completed_validations: number;
    cumulative_area_analyzed_km2: number;
    area_note: string;
    most_recent_analysis: HistoryPage["analyses"][number] | null;
    recent_analyses: HistoryPage["analyses"];
    saved_locations: SavedLocation[];
  }> {
    return (await apiClient.get("/api/account/summary")).data;
  },

  async getProfile(): Promise<UserProfile> {
    return (await apiClient.get("/api/account/profile")).data;
  },

  async updateProfile(payload: Partial<UserProfile>): Promise<UserProfile> {
    return (await apiClient.put("/api/account/profile", payload)).data;
  },

  async getPreferences(): Promise<UserPreferences> {
    return (await apiClient.get("/api/account/preferences")).data;
  },

  async updatePreferences(payload: Partial<UserPreferences>): Promise<UserPreferences> {
    return (await apiClient.put("/api/account/preferences", payload)).data;
  },

  async listSavedLocations(): Promise<{ count: number; locations: SavedLocation[] }> {
    return (await apiClient.get("/api/account/saved-locations")).data;
  },

  async createSavedLocation(payload: {
    location_name: string;
    custom_name: string;
    latitude: number;
    longitude: number;
    selection_type: "radius" | "polygon";
    radius_km?: number | null;
    polygon_geometry?: GeoJSON.Polygon | null;
    notes?: string;
  }): Promise<SavedLocation> {
    return (await apiClient.post("/api/account/saved-locations", payload)).data;
  },

  async updateSavedLocation(id: string, payload: { custom_name?: string; notes?: string }): Promise<SavedLocation> {
    return (await apiClient.patch(`/api/account/saved-locations/${encodeURIComponent(id)}`, payload)).data;
  },

  async deleteSavedLocation(id: string) {
    return (await apiClient.delete(`/api/account/saved-locations/${encodeURIComponent(id)}`)).data;
  },

  isMockMode(): boolean {
    return USE_MOCK;
  },

  async health(): Promise<HealthResponse> {
    if (USE_MOCK) {
      await delay(180);
      return MOCK_HEALTH;
    }
    const { data } = await apiClient.get<{
      status: string;
      pipeline_version: string;
      mode: string;
    }>("/api/health");
    return {
      status: data.status === "ok" ? "healthy" : "degraded",
      version: data.pipeline_version,
      modelLoaded: true,
      gpuAvailable: false,
      mode: data.mode === "earthengine" ? "live" : "mock",
    };
  },

  async regions(): Promise<GeoLocation[]> {
    if (USE_MOCK) {
      await delay(150);
      return PRESET_LOCATIONS;
    }
    const { data } = await apiClient.get<{ regions: Array<{ name: string; latitude: number; longitude: number; default_radius_km: number; description: string }> }>("/api/regions");
    return data.regions.map((region) => ({
      id: region.name.toLowerCase().replace(/[^a-zA-Z0-9]+/g, "-"),
      name: region.name,
      region: "India",
      country: "India",
      latitude: region.latitude,
      longitude: region.longitude,
      zoom: 11,
      description: region.description,
      biome: "Regional analysis area",
    }));
  },

  async geocode(query: string): Promise<GeoLocation[]> {
    const { data } = await apiClient.get<{
      results: Array<{ name: string; display_name: string; latitude: number; longitude: number }>;
    }>("/api/geocode", { params: { q: query } });
    return data.results.map((item, index) => ({
      id: `geocode-${index}-${item.latitude.toFixed(4)}-${item.longitude.toFixed(4)}`,
      name: item.name,
      region: item.display_name,
      country: "Selected via OpenStreetMap",
      latitude: item.latitude,
      longitude: item.longitude,
      zoom: 11,
      description: item.display_name,
      biome: "Geocoded location",
    }));
  },

  async analyze(
    payload: AnalyzeRequestPayload,
    onStatus?: (status: AnalysisStatusResponse) => void
  ): Promise<{ analysisId: string; result: AnalysisResult }> {
    if (USE_MOCK) {
      await delay(280);
      const result = generateMockAnalysis(payload);
      mockAnalysisCache.set(result.analysisId, result);
      return { analysisId: result.analysisId, result };
    }
    // Wake the service using a safe read before sending the one-time POST.
    if (process.env.TVA_PROXY_ENABLED === "1") {
      onStatus?.({ analysisId: "", status: "processing", progress: 0,
        stage: "Connecting to the analysis server", etaSeconds: 60 });
      const ready = await apiClient.get<{ status: string }>("/healthz", {
        timeout: 65000,
        params: { t: Date.now() },
      });
      if (ready.data?.status !== "running") {
        throw new Error("The analysis server is still starting. Try again shortly.");
      }
    }
    const geometry = payload.aoiGeoJson?.geometry ?? null;
    const { data: accepted } = await apiClient.post<{ analysis_id: string; status: string }>(
      "/api/analyze",
      {
        location:
          payload.locationName?.trim() ||
          (payload.aoiGeoJson ? "Polygon AOI" : "Radius AOI"),
        latitude: payload.latitude,
        longitude: payload.longitude,
        start_year: payload.startYear,
        end_year: payload.endYear,
        radius_km: payload.aoiGeoJson ? null : payload.radiusKm,
        geometry,
        latest_available: payload.latestAvailable ?? false,
      }
    );
    const analysisId = accepted.analysis_id;
    let completed = false;
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const { data: status } = await apiClient.get<{ analysis_id: string; status: string; progress: number; stage: string; error?: string }>(`/api/status/${analysisId}`);
      onStatus?.({
        analysisId: status.analysis_id,
        status: status.status as AnalysisStatusResponse["status"],
        progress: status.progress,
        stage: status.stage,
        etaSeconds: Math.max(0, (240 - attempt) * 3),
      });
      if (status.status === "completed") {
        completed = true;
        break;
      }
      if (status.status === "failed") throw new Error(status.error || "Satellite analysis failed");
      await delay(3000);
    }
    if (!completed) throw new Error("Satellite analysis timed out before completion");
    const result = await loadLiveAnalysis(analysisId, payload);
    return { analysisId, result };
  },

  async status(analysisId: string, progress = 100): Promise<AnalysisStatusResponse> {
    if (USE_MOCK) {
      await delay(120);
      return {
        analysisId,
        status: progress >= 100 ? "completed" : "processing",
        progress,
        stage: progress >= 100 ? "Completed" : "Running Siamese U-Net inference",
        etaSeconds: Math.max(0, Math.round((100 - progress) / 15)),
      };
    }
    const { data } = await apiClient.get<{
      analysis_id: string;
      status: AnalysisStatus;
      progress: number;
      stage: string;
      error?: string;
    }>(`/api/status/${analysisId}`);
    return {
      analysisId: data.analysis_id,
      status: data.status,
      progress: data.progress,
      stage: data.stage,
      etaSeconds: Math.max(0, Math.round((100 - data.progress) / 10)),
    };
  },

  async results(analysisId: string): Promise<AnalysisResult> {
    if (USE_MOCK) {
      await delay(200);
      const result = mockAnalysisCache.get(analysisId);
      if (!result) throw new Error(`Analysis ${analysisId} is not available in mock mode.`);
      return result;
    }
    return loadLiveAnalysis(analysisId);
  },

  async layers(analysisId: string): Promise<Partial<LayerConfig>[]> {
    if (USE_MOCK) {
      await delay(140);
      return [
        { id: "trueColor", visible: true, opacity: 100 },
        { id: "changeMask", visible: true, opacity: 75 },
        { id: "ndviHeatmap", visible: false, opacity: 65 },
        { id: "urbanGrowth", visible: true, opacity: 70 },
        { id: "waterBodies", visible: true, opacity: 72 },
        { id: "hotspots", visible: true, opacity: 100 },
      ];
    }
    const { data } = await apiClient.get<Partial<LayerConfig>[]>(`/api/layers/${analysisId}`);
    return data;
  },

  async pixel(
    analysisId: string,
    latitude: number,
    longitude: number
  ): Promise<PixelInspectionResult> {
    if (USE_MOCK) {
      await delay(160);
      return getMockPixelInspection(latitude, longitude);
    }
    const { data } = await apiClient.get<{
      latitude: number;
      longitude: number;
      before_class: string;
      after_class: string;
      spectral_indices: {
        ndvi_before: number | null;
        ndvi_after: number | null;
        ndwi_before: number | null;
        ndwi_after: number | null;
        ndbi_before: number | null;
        ndbi_after: number | null;
      };
      class_probabilities: { before_top_prob: number | null; after_top_prob: number | null };
      explanation: string;
    }>(`/api/pixel/${analysisId}`, {
      params: { lat: latitude, lon: longitude },
    });
    const mapClass = (value: string): PixelInspectionResult["classBefore"] => {
      if (value === "built") return "urban";
      if (value === "water") return "water";
      if (value === "crops") return "agriculture";
      if (value === "bare" || value === "snow_and_ice") return "barren";
      if (
        value === "trees" ||
        value === "grass" ||
        value === "flooded_vegetation" ||
        value === "shrub_and_scrub"
      ) {
        return "vegetation";
      }
      return null;
    };
    const probabilities = [
      data.class_probabilities.before_top_prob,
      data.class_probabilities.after_top_prob,
    ].filter((value): value is number => typeof value === "number");
    return {
      latitude: data.latitude,
      longitude: data.longitude,
      classBefore: mapClass(data.before_class),
      classAfter: mapClass(data.after_class),
      ndviBefore: data.spectral_indices.ndvi_before,
      ndviAfter: data.spectral_indices.ndvi_after,
      ndwiBefore: data.spectral_indices.ndwi_before,
      ndwiAfter: data.spectral_indices.ndwi_after,
      ndbiBefore: data.spectral_indices.ndbi_before,
      ndbiAfter: data.spectral_indices.ndbi_after,
      confidence: probabilities.length ? Math.max(...probabilities) : null,
      elevationMeters: null,
      zoneLabel: data.explanation,
    };
  },

  async validation(analysisId?: string): Promise<ValidationMetrics> {
    if (USE_MOCK) {
      await delay(260);
      return MOCK_VALIDATION_METRICS;
    }
    if (!analysisId) {
      return {
        status: "pending",
        message: "Run an analysis and submit reference labels to validate it.",
        modelName: "Not evaluated",
        backbone: "Unavailable",
        datasetName: "No reference data selected",
        sampleCount: 0,
        accuracy: null,
        precision: null,
        recall: null,
        f1Score: null,
        iou: null,
        kappa: null,
        classes: [],
        classLabels: [],
        confusionMatrix: [],
        perClassMetrics: [],
        epochCurve: [],
        limitations: [],
      };
    }
    const { data } = await apiClient.get<{
      status?: string;
      validation_status?: string;
      mode?: string;
      message?: string;
      evaluated_samples?: number;
      skipped_samples?: number;
      reference_coverage_pct?: number | null;
      data_quality?: ValidationMetrics["dataQuality"];
      accuracy?: number | null;
      precision?: number | null;
      recall?: number | null;
      f1_score?: number | null;
      iou?: number | null;
      confusion_matrix?: {
        ref_unchanged?: {
          pred_unchanged?: number;
          pred_changed?: number;
        };
        ref_changed?: {
          pred_unchanged?: number;
          pred_changed?: number;
        };
      };
      limitations?: string[];
    }>(`/api/validation/${analysisId}`);
    const completed =
      data.status === "completed" || data.validation_status === "completed";
    const toPercent = (value: number | null | undefined) =>
      completed && typeof value === "number"
        ? Number((value * 100).toFixed(2))
        : null;
    const limits = data.limitations ?? [];
    return {
      status: data.validation_status ?? data.status ?? "pending",
      message:
        data.message ??
        (completed
          ? "Reference validation completed."
          : "Validation has not been performed for this analysis."),
      modelName: "Binary change validation",
      backbone: data.mode ?? "Reference labels",
      datasetName: completed
        ? "Uploaded reference labels"
        : "No reference labels submitted",
      sampleCount: data.evaluated_samples ?? 0,
      skippedCount: data.skipped_samples ?? 0,
      referenceCoveragePct: data.reference_coverage_pct ?? null,
      dataQuality: data.data_quality ?? null,
      accuracy: toPercent(data.accuracy),
      precision: toPercent(data.precision),
      recall: toPercent(data.recall),
      f1Score: toPercent(data.f1_score),
      iou: toPercent(data.iou),
      kappa: null,
      classes: [],
      classLabels: completed ? ["Unchanged", "Changed"] : [],
      confusionMatrix: completed && data.confusion_matrix
        ? [
            [
              data.confusion_matrix.ref_unchanged?.pred_unchanged ?? 0,
              data.confusion_matrix.ref_unchanged?.pred_changed ?? 0,
            ],
            [
              data.confusion_matrix.ref_changed?.pred_unchanged ?? 0,
              data.confusion_matrix.ref_changed?.pred_changed ?? 0,
            ],
          ]
        : [],
      perClassMetrics: [],
      epochCurve: [],
      limitations: limits.map((description) => ({
        title: "Reference validation limitation",
        severity: "Low" as const,
        description,
        mitigation: "Interpret metrics only with independent reference labels.",
      })),
    };
  },

  async chat(
    prompt: string,
    analysis: AnalysisResult
  ): Promise<{ reply: string; followUps: string[] }> {
    if (USE_MOCK) {
      await delay(650);
      return generateMockChatReply(prompt, analysis);
    }
    const { data } = await apiClient.post<{ answer: string; follow_ups?: string[] }>("/api/chat", {
      message: prompt,
      analysis_id: analysis.analysisId,
    });
    return {
      reply: data.answer,
      followUps: data.follow_ups ?? [
        "What areas changed most?",
        "How reliable is this result?",
        "What mitigation actions should I prioritize?",
      ],
    };
  },

  async report(analysis: AnalysisResult): Promise<ReportPayload> {
    if (USE_MOCK) {
      await delay(220);
      return generateMockReport(analysis);
    }
    // Generate a PDF only when Download PDF is clicked.
    const validation = await terraApi.validation(analysis.analysisId);
    const validationAvailable = validation.sampleCount > 0;
    return {
      reportId: `TL-${analysis.analysisId}`,
      title: `Land Transformation Assessment - ${analysis.location.name}`,
      preparedFor: "IGNITE 2026",
      generatedAt: new Date().toISOString(),
      executiveSummary: analysis.aiNarrative,
      keyFindings: [
        (analysis.metrics.confidentAreaSqKm ?? analysis.metrics.validAreaSqKm) === 0
          ? "Insufficient reliable observations for change detection"
          : `${formatChangeArea(analysis.metrics.changedAreaSqKm)} of land changed`,
        `${analysis.metrics.urbanExpansionSqKm.toFixed(4)} km² of urban expansion`,
        `${analysis.metrics.vegetationLossSqKm.toFixed(4)} km² of vegetation loss`,
      ],
      recommendations: [
        "Prioritize field verification in critical hotspots",
        "Protect remaining vegetation corridors",
        "Use quarterly monitoring for high-change areas",
      ],
      analysis,
      validationSnapshot: {
        accuracy: validationAvailable ? validation.accuracy : null,
        f1Score: validationAvailable ? validation.f1Score : null,
        iou: validationAvailable ? validation.iou : null,
      },
    };
  },
};
