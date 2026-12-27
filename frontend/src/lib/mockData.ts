import type { Feature, FeatureCollection, Polygon } from "geojson";
import { LAND_COVER_META, PRESET_LOCATIONS } from "@/lib/constants";
import {
  createPolygonSelection,
  createRadiusSelection,
} from "@/lib/analysisSelection";
import type {
  AnalysisResult,
  AnalyzeRequestPayload,
  AnnualTrendPoint,
  ChangeHotspot,
  GeoLocation,
  HealthResponse,
  LandClassBreakdown,
  LandCoverClass,
  PixelInspectionResult,
  ReportPayload,
  TransitionMatrixRow,
  ValidationMetrics,
} from "@/types";

function makePolygon(
  lng: number,
  lat: number,
  dlng: number,
  dlat: number,
  props: Record<string, unknown>
): Feature<Polygon> {
  return {
    type: "Feature",
    properties: props,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [lng - dlng, lat - dlat],
          [lng + dlng * 0.9, lat - dlat * 0.85],
          [lng + dlng, lat + dlat * 0.7],
          [lng - dlng * 0.75, lat + dlat],
          [lng - dlng, lat - dlat],
        ],
      ],
    },
  };
}

function buildLocationHotspots(
  loc: GeoLocation,
  startYear: number,
  endYear: number
): ChangeHotspot[] {
  const { latitude: lat, longitude: lng, name } = loc;
  const span = Math.max(1, endYear - startYear);

  return [
    {
      id: "hs-1",
      zoneName: `${name} North Industrial Corridor`,
      coordinates: [lng - 0.038, lat + 0.032],
      transitionType: "Vegetation → Urban",
      fromClass: "vegetation",
      toClass: "urban",
      areaSqKm: Number((4.8 + span * 0.42).toFixed(2)),
      severity: "Critical",
      confidence: 0.96,
      ndviDelta: -0.39,
      detectedYear: Math.min(endYear, startYear + Math.ceil(span * 0.65)),
      summary:
        "Rapid clearing of peri-urban scrub & canopy replaced by warehousing, logistics parks, and arterial asphalt.",
    },
    {
      id: "hs-2",
      zoneName: `${name} Coastal & Estuary Belt`,
      coordinates: [lng + 0.025, lat - 0.018],
      transitionType: "Water / Mangrove → Built-up",
      fromClass: "water",
      toClass: "urban",
      areaSqKm: Number((2.4 + span * 0.28).toFixed(2)),
      severity: "High",
      confidence: 0.93,
      ndviDelta: -0.26,
      detectedYear: Math.min(endYear, startYear + Math.ceil(span * 0.5)),
      summary:
        "Shoreline reclamation and mangrove edge compression detected via bi-temporal NDWI & Sentinel-1 SAR coherence.",
    },
    {
      id: "hs-3",
      zoneName: `${name} Western Agro-Belt`,
      coordinates: [lng - 0.052, lat - 0.028],
      transitionType: "Agriculture → Urban",
      fromClass: "agriculture",
      toClass: "urban",
      areaSqKm: Number((3.6 + span * 0.35).toFixed(2)),
      severity: "High",
      confidence: 0.91,
      ndviDelta: -0.22,
      detectedYear: Math.min(endYear, startYear + Math.ceil(span * 0.75)),
      summary:
        "Irrigated double-crop parcels converted into residential layouts and mixed-use suburban blocks.",
    },
    {
      id: "hs-4",
      zoneName: `${name} Ridge Foothill Quarry`,
      coordinates: [lng + 0.044, lat + 0.041],
      transitionType: "Vegetation → Barren",
      fromClass: "vegetation",
      toClass: "barren",
      areaSqKm: Number((1.9 + span * 0.19).toFixed(2)),
      severity: "Moderate",
      confidence: 0.89,
      ndviDelta: -0.34,
      detectedYear: Math.min(endYear, startYear + Math.ceil(span * 0.4)),
      summary:
        "Localized hillside canopy loss and high-albedo soil exposure aligned with surface excavation.",
    },
    {
      id: "hs-5",
      zoneName: `${name} Reservoir Catchment`,
      coordinates: [lng - 0.014, lat + 0.052],
      transitionType: "Water → Barren",
      fromClass: "water",
      toClass: "barren",
      areaSqKm: Number((1.3 + span * 0.14).toFixed(2)),
      severity: "Moderate",
      confidence: 0.88,
      ndviDelta: -0.14,
      detectedYear: endYear,
      summary:
        "Seasonal surface water contraction and siltation along peripheral tank bunds during dry-season passes.",
    },
  ];
}

function buildLocationOverlays(
  loc: GeoLocation,
  hotspots: ChangeHotspot[]
): AnalysisResult["overlays"] {
  const { latitude: lat, longitude: lng } = loc;

  const changePolygons: FeatureCollection<Polygon> = {
    type: "FeatureCollection",
    features: hotspots.map((hs, idx) =>
      makePolygon(
        hs.coordinates[0],
        hs.coordinates[1],
        0.014 + idx * 0.002,
        0.011 + (idx % 2) * 0.003,
        {
          id: hs.id,
          zoneName: hs.zoneName,
          transitionType: hs.transitionType,
          severity: hs.severity,
          areaSqKm: hs.areaSqKm,
          confidence: hs.confidence,
        }
      )
    ),
  };

  const urbanPolygons: FeatureCollection<Polygon> = {
    type: "FeatureCollection",
    features: [
      makePolygon(lng - 0.025, lat + 0.018, 0.018, 0.013, {
        label: "Urban Infill Core",
        ndbi: 0.41,
      }),
      makePolygon(lng - 0.048, lat - 0.016, 0.015, 0.012, {
        label: "Suburban Expansion Sector",
        ndbi: 0.34,
      }),
      makePolygon(lng + 0.014, lat + 0.026, 0.013, 0.01, {
        label: "Transit Corridor Built-Up",
        ndbi: 0.38,
      }),
    ],
  };

  const waterPolygons: FeatureCollection<Polygon> = {
    type: "FeatureCollection",
    features: [
      makePolygon(lng + 0.032, lat - 0.024, 0.02, 0.014, {
        label: "Estuarine Basin",
        ndwi: 0.56,
      }),
      makePolygon(lng - 0.014, lat + 0.052, 0.012, 0.009, {
        label: "Catchment Reservoir",
        ndwi: 0.48,
      }),
    ],
  };

  const ndviFeatures: Feature<Polygon>[] = [];
  for (let gx = -2; gx <= 2; gx += 1) {
    for (let gy = -2; gy <= 2; gy += 1) {
      const cellLng = lng + gx * 0.024;
      const cellLat = lat + gy * 0.02;
      const anomaly = Number((Math.sin(gx * 1.3 + gy * 0.9) * 0.25 - 0.12).toFixed(2));
      ndviFeatures.push(
        makePolygon(cellLng, cellLat, 0.011, 0.009, {
          ndviDelta: anomaly,
          intensity: Math.min(1, Math.max(0.15, Math.abs(anomaly) * 2.4)),
        })
      );
    }
  }

  return {
    changePolygons,
    urbanPolygons,
    waterPolygons,
    ndviGrid: {
      type: "FeatureCollection",
      features: ndviFeatures,
    },
  };
}

export function generateMockAnalysis(payload: AnalyzeRequestPayload): AnalysisResult {
  const analysisSelection = payload.aoiGeoJson
    ? createPolygonSelection(payload.aoiGeoJson)
    : createRadiusSelection(
        payload.latitude,
        payload.longitude,
        payload.radiusKm ?? 1
      );
  const location = {
    ...PRESET_LOCATIONS[0],
    id: payload.locationId || "custom-aoi",
    name: payload.locationName || (payload.aoiGeoJson ? "Polygon AOI" : "Radius AOI"),
    latitude: payload.latitude,
    longitude: payload.longitude,
    zoom: 13,
  };

  const startYear = Math.min(payload.startYear, payload.endYear - 1);
  const endYear = Math.max(payload.endYear, startYear + 1);
  const span = endYear - startYear;

  const totalAreaSqKm = Number(analysisSelection.areaSqKm.toFixed(2));

  const changeRatio = Math.min(0.32, 0.075 + span * 0.018);
  const changedAreaSqKm = Number((totalAreaSqKm * changeRatio).toFixed(2));
  const changedAreaPct = Number((changeRatio * 100).toFixed(1));

  const vegetationLossSqKm = Number((changedAreaSqKm * 0.44).toFixed(2));
  const urbanExpansionSqKm = Number((changedAreaSqKm * 0.56).toFixed(2));
  const waterLossSqKm = Number((changedAreaSqKm * 0.14).toFixed(2));
  const agricultureLossSqKm = Number((changedAreaSqKm * 0.28).toFixed(2));

  const classShares: Record<LandCoverClass, { share: number; change: number }> = {
    vegetation: { share: 34.2, change: -Number((3.4 + span * 0.65).toFixed(1)) },
    urban: { share: 28.6, change: Number((5.2 + span * 0.88).toFixed(1)) },
    water: { share: 11.4, change: -Number((1.1 + span * 0.22).toFixed(1)) },
    agriculture: { share: 18.9, change: -Number((2.3 + span * 0.41).toFixed(1)) },
    barren: { share: 6.9, change: Number((1.6 + span * 0.16).toFixed(1)) },
  };

  const classDistribution: LandClassBreakdown[] = (
    Object.keys(classShares) as LandCoverClass[]
  ).map((key) => ({
    key,
    label: LAND_COVER_META[key].label,
    areaSqKm: Number(((totalAreaSqKm * classShares[key].share) / 100).toFixed(2)),
    sharePct: classShares[key].share,
    changePct: classShares[key].change,
    color: LAND_COVER_META[key].color,
  }));

  const annualTrend: AnnualTrendPoint[] = [];
  for (let yr = startYear; yr <= endYear; yr += 1) {
    const t = (yr - startYear) / Math.max(1, span);
    annualTrend.push({
      year: yr,
      vegetation: Number((totalAreaSqKm * (0.41 - t * 0.068)).toFixed(1)),
      urban: Number((totalAreaSqKm * (0.19 + t * 0.096)).toFixed(1)),
      water: Number((totalAreaSqKm * (0.128 - t * 0.014)).toFixed(1)),
      agriculture: Number((totalAreaSqKm * (0.215 - t * 0.026)).toFixed(1)),
      barren: Number((totalAreaSqKm * (0.057 + t * 0.012)).toFixed(1)),
      ndviMean: Number((0.54 - t * 0.11).toFixed(3)),
      ndbiMean: Number((-0.08 + t * 0.15).toFixed(3)),
    });
  }

  const transitionMatrix: TransitionMatrixRow[] = [
    {
      from: "vegetation",
      fromLabel: "Vegetation",
      vegetation: 76.4,
      urban: 14.2,
      water: 0.6,
      agriculture: 3.1,
      barren: 5.7,
    },
    {
      from: "urban",
      fromLabel: "Urban",
      vegetation: 1.2,
      urban: 96.8,
      water: 0.2,
      agriculture: 0.4,
      barren: 1.4,
    },
    {
      from: "water",
      fromLabel: "Water",
      vegetation: 1.8,
      urban: 6.4,
      water: 86.5,
      agriculture: 1.1,
      barren: 4.2,
    },
    {
      from: "agriculture",
      fromLabel: "Agriculture",
      vegetation: 4.5,
      urban: 18.6,
      water: 0.7,
      agriculture: 71.3,
      barren: 4.9,
    },
    {
      from: "barren",
      fromLabel: "Barren",
      vegetation: 6.2,
      urban: 15.8,
      water: 0.9,
      agriculture: 2.8,
      barren: 74.3,
    },
  ];

  const hotspots = buildLocationHotspots(location, startYear, endYear);
  const overlays = buildLocationOverlays(location, hotspots);

  return {
    analysisId: `TVA-${location.id.slice(0, 4).toUpperCase()}-${startYear}-${endYear}`,
    location,
    startYear,
    endYear,
    radiusKm: payload.radiusKm,
    analysisSelection,
    polygonAreaSqKm: payload.aoiGeoJson ? totalAreaSqKm : null,
    satelliteSource: "Sentinel-2 L2A Multispectral + Sentinel-1 SAR",
    cloudCoverPct: 3.2,
    resolutionMeters: 10,
    generatedAt: new Date().toISOString(),
    metrics: {
      totalAreaSqKm,
      changedAreaSqKm,
      changedAreaPct,
      vegetationLossSqKm,
      vegetationLossPct: Number(((vegetationLossSqKm / totalAreaSqKm) * 100).toFixed(1)),
      urbanExpansionSqKm,
      urbanExpansionPct: Number(((urbanExpansionSqKm / totalAreaSqKm) * 100).toFixed(1)),
      waterLossSqKm,
      waterLossPct: Number(((waterLossSqKm / totalAreaSqKm) * 100).toFixed(1)),
      agricultureLossSqKm,
      agricultureLossPct: Number(((agricultureLossSqKm / totalAreaSqKm) * 100).toFixed(1)),
    },
    classDistribution,
    annualTrend,
    transitionMatrix,
    hotspots,
    overlays,
    aiNarrative: `Between **${startYear}** and **${endYear}**, TVA Lens AI detected **${changedAreaSqKm} km² (${changedAreaPct}%)** of statistically significant land transformation across **${location.name}**. Primary drivers include peri-urban industrial infill (+${urbanExpansionSqKm} km² built-up) and coastal/riparian vegetation pressure (-${vegetationLossSqKm} km² canopy).`,
    comparisonAssets: {
      beforeImageUrl: "/satellite/scene-before.svg",
      afterImageUrl: "/satellite/scene-after.svg",
      ndviBeforeUrl: "/satellite/ndvi-before.svg",
      ndviAfterUrl: "/satellite/ndvi-after.svg",
      changeOverlayUrl: "/satellite/change-overlay.svg",
    },
  };
}

export const DEFAULT_ANALYSIS_RESULT: AnalysisResult = generateMockAnalysis({
  locationId: "visakhapatnam",
  latitude: 17.6868,
  longitude: 83.2185,
  startYear: 2019,
  endYear: 2026,
  radiusKm: 1,
  aoiGeoJson: null,
});

export function getMockPixelInspection(
  latitude: number,
  longitude: number
): PixelInspectionResult {
  const seed = Math.abs(Math.sin(latitude * 124.7 + longitude * 87.3));
  const classBefore: LandCoverClass =
    seed > 0.65 ? "vegetation" : seed > 0.35 ? "agriculture" : "water";
  const classAfter: LandCoverClass =
    seed > 0.55 ? "urban" : seed > 0.25 ? "barren" : classBefore;

  return {
    latitude: Number(latitude.toFixed(5)),
    longitude: Number(longitude.toFixed(5)),
    classBefore,
    classAfter,
    ndviBefore: Number((0.42 + seed * 0.32).toFixed(3)),
    ndviAfter: Number((0.14 + seed * 0.18).toFixed(3)),
    ndwiBefore: Number((-0.12 + (1 - seed) * 0.45).toFixed(3)),
    ndwiAfter: Number((-0.24 + (1 - seed) * 0.31).toFixed(3)),
    ndbiBefore: Number((-0.15 + seed * 0.12).toFixed(3)),
    ndbiAfter: Number((0.18 + seed * 0.24).toFixed(3)),
    confidence: Number((0.88 + seed * 0.1).toFixed(2)),
    elevationMeters: Math.round(12 + seed * 145),
    zoneLabel:
      seed > 0.65
        ? "Peri-Urban Canopy Transition Zone"
        : seed > 0.35
          ? "Logistics & Mixed Parcel Belt"
          : "Coastal Estuarine Buffer",
  };
}

export const MOCK_VALIDATION_METRICS: ValidationMetrics = {
  modelName: "TerraFormer Siamese Swin-U-Net v2.4",
  backbone: "Dual-Stream Swin-T + Spectral Cross-Attention",
  datasetName: "OSCD + DynamicWorld + India-Coastal Benchmark (42,800 patches)",
  sampleCount: 42800,
  accuracy: 94.6,
  precision: 92.8,
  recall: 91.4,
  f1Score: 92.1,
  iou: 86.3,
  kappa: 0.912,
  classes: ["vegetation", "urban", "water", "agriculture", "barren"],
  classLabels: ["Vegetation", "Urban", "Water", "Agriculture", "Barren"],
  confusionMatrix: [
    [942, 18, 6, 22, 12],
    [14, 956, 4, 11, 15],
    [8, 7, 968, 5, 12],
    [29, 24, 6, 912, 29],
    [19, 26, 9, 25, 921],
  ],
  perClassMetrics: [
    { className: "Dense Vegetation", precision: 93.1, recall: 94.2, f1: 93.6, iou: 88.0, support: 1000 },
    { className: "Urban & Built-up", precision: 92.7, recall: 95.6, f1: 94.1, iou: 88.9, support: 1000 },
    { className: "Surface Water", precision: 97.5, recall: 96.8, f1: 97.1, iou: 94.4, support: 1000 },
    { className: "Cropland & Agro", precision: 93.5, recall: 91.2, f1: 92.3, iou: 85.8, support: 1000 },
    { className: "Barren & Exposed", precision: 93.1, recall: 92.1, f1: 92.6, iou: 86.2, support: 1000 },
  ],
  epochCurve: [
    { epoch: 5, trainIoU: 64.2, valIoU: 61.5, f1: 71.4 },
    { epoch: 10, trainIoU: 74.8, valIoU: 72.1, f1: 79.8 },
    { epoch: 15, trainIoU: 81.3, valIoU: 78.6, f1: 85.2 },
    { epoch: 20, trainIoU: 85.4, valIoU: 82.9, f1: 88.7 },
    { epoch: 25, trainIoU: 87.9, valIoU: 84.8, f1: 90.6 },
    { epoch: 30, trainIoU: 89.4, valIoU: 86.3, f1: 92.1 },
  ],
  limitations: [
    {
      title: "Monsoon Cloud & Haze Occlusion",
      severity: "High",
      description:
        "Optical Sentinel-2 passes between June and September exhibit 45–80% cloud cover across coastal Andhra & Western Ghats, introducing seasonal gaps.",
      mitigation:
        "Fused Sentinel-1 C-band SAR backscatter features and median dry-season compositing reduce false positives by 38%.",
    },
    {
      title: "Sub-10m Mixed Urban-Vegetation Pixels",
      severity: "Medium",
      description:
        "Narrow residential avenues and tree-lined streets smaller than 10m GSD can produce spectral mixing between canopy and concrete.",
      mitigation:
        "Sub-pixel spectral unmixing & pan-sharpened auxiliary layers improve edge boundary IoU.",
    },
    {
      title: "Crop Phenology vs. Fallow Transitions",
      severity: "Medium",
      description:
        "Harvested croplands photographed during dry fallow months spectrally resemble barren soil or early construction grading.",
      mitigation:
        "Multi-month harmonic NDVI phenology curves distinguish seasonal tilling from permanent impervious conversion.",
    },
  ],
};

export function generateMockReport(analysis: AnalysisResult): ReportPayload {
  const { location, startYear, endYear, metrics } = analysis;
  return {
    reportId: `RPT-${analysis.analysisId}`,
    title: `Environmental Land Transformation Assessment — ${location.name}`,
    preparedFor: "District Urban Planning, Coastal Zone Management & Climate Resilience Directorate",
    generatedAt: new Date().toISOString(),
    executiveSummary: `This automated Earth Observation assessment evaluates ${metrics.totalAreaSqKm} km² centered on ${location.name} (${location.latitude.toFixed(4)}°N, ${location.longitude.toFixed(4)}°E) across the ${startYear}–${endYear} monitoring window. Using 10m Sentinel-2 multispectral imagery and Siamese deep change segmentation, TVA Lens AI identified ${metrics.changedAreaSqKm} km² (${metrics.changedAreaPct}%) of structural land-cover transformation. Urban & industrial footprint expanded by ${metrics.urbanExpansionSqKm} km² (+${metrics.urbanExpansionPct}%), accompanied by ${metrics.vegetationLossSqKm} km² of canopy loss and ${metrics.waterLossSqKm} km² of surface water contraction.`,
    keyFindings: [
      `Primary hotspot cluster detected in ${analysis.hotspots[0]?.zoneName ?? location.name} (${analysis.hotspots[0]?.areaSqKm ?? 6.2} km² converted at ${Math.round((analysis.hotspots[0]?.confidence ?? 0.94) * 100)}% confidence).`,
      `Mean AOI NDVI shifted from ${analysis.annualTrend[0]?.ndviMean ?? 0.54} (${startYear}) to ${analysis.annualTrend[analysis.annualTrend.length - 1]?.ndviMean ?? 0.43} (${endYear}), signaling measurable biomass decline.`,
      `Cropland & peri-urban agro zones contracted by ${metrics.agricultureLossSqKm} km², with 18.6% transitioning directly to impervious built-up surfaces.`,
      `Estuarine & catchment water surfaces experienced ${metrics.waterLossSqKm} km² net shoreline compression requiring buffer enforcement.`,
    ],
    recommendations: [
      "Designate Critical-severity peri-urban vegetation corridors as high-priority urban green-belt buffers.",
      "Enforce 100m coastal & estuarine no-reclamation setbacks verified monthly via automated Sentinel-2 NDWI alerts.",
      "Adopt permeable zoning & rooftop solar mandates across newly detected industrial logistics zones.",
      "Schedule quarterly SAR + optical ground-truthing surveys for top 5 transformation hotspots.",
    ],
    analysis,
    validationSnapshot: {
      accuracy: MOCK_VALIDATION_METRICS.accuracy,
      f1Score: MOCK_VALIDATION_METRICS.f1Score,
      iou: MOCK_VALIDATION_METRICS.iou,
    },
  };
}

export function generateMockChatReply(
  prompt: string,
  analysis: AnalysisResult
): { reply: string; followUps: string[] } {
  const q = prompt.toLowerCase();
  const { location, startYear, endYear, metrics, hotspots } = analysis;

  if (q.includes("vegetation") || q.includes("ndvi") || q.includes("forest") || q.includes("port")) {
    return {
      reply: `### Vegetation & Canopy Diagnostics (${location.name})\n\nBetween **${startYear}** and **${endYear}**, dense vegetation decreased by **${metrics.vegetationLossSqKm} km²** (${metrics.vegetationLossPct}% of total AOI).\n\n- **Primary Driver:** Peri-urban clearing in **${hotspots[0]?.zoneName}** (NDVI delta \`${hotspots[0]?.ndviDelta}\`).\n- **Secondary Driver:** Hillside surface excavation & quarry exposure (**${hotspots[3]?.zoneName}**).\n- **Spectral Trend:** Mean AOI NDVI shifted from \`${analysis.annualTrend[0]?.ndviMean}\` to \`${analysis.annualTrend.at(-1)?.ndviMean}\`.`,
      followUps: [
        "Which hotspot has the highest confidence?",
        "Recommend 3 policy actions for coastal & wetland protection",
      ],
    };
  }

  if (q.includes("confidence") || q.includes("iou") || q.includes("accuracy") || q.includes("valid")) {
    return {
      reply: `### Model Reliability & Validation Summary\n\nPredictions are generated by **${MOCK_VALIDATION_METRICS.modelName}** at **10m spatial resolution**:\n\n- **Overall Accuracy:** \`${MOCK_VALIDATION_METRICS.accuracy}%\`\n- **Mean IoU:** \`${MOCK_VALIDATION_METRICS.iou}%\`\n- **F1-Score:** \`${MOCK_VALIDATION_METRICS.f1Score}%\` (Cohen's κ = \`${MOCK_VALIDATION_METRICS.kappa}\`)\n\nUrban expansion boundaries achieve **88.9% class IoU**, while surface water achieves **94.4% IoU**.`,
      followUps: [
        "What are the known dataset limitations?",
        "Summarize the main land cover drivers in this AOI",
      ],
    };
  }

  if (q.includes("policy") || q.includes("recommend") || q.includes("action") || q.includes("protect")) {
    return {
      reply: `### Recommended Mitigation Actions for ${location.name}\n\n1. **Coastal & Estuarine Buffer Enforcement:** Protect the **${hotspots[1]?.zoneName}** wetland edge (${hotspots[1]?.areaSqKm} km² affected) with automated monthly NDWI encroachment alerts.\n2. **Peri-Urban Green Corridor Zoning:** Halt unplanned conversion along **${hotspots[0]?.zoneName}** and mandate 25% tree-canopy retention.\n3. **Catchment Desilting & Water Security:** Restore storage capacity at **${hotspots[4]?.zoneName}** where **${metrics.waterLossSqKm} km²** of seasonal water contraction was flagged.`,
      followUps: [
        "Generate an executive summary for the report",
        "Why did vegetation decline around the port & northern corridor?",
      ],
    };
  }

  return {
    reply: `### TVA Lens AI Brief — ${location.name} (${startYear}–${endYear})\n\nAcross your **${metrics.totalAreaSqKm} km²** Area of Interest:\n\n- **Total Changed Area:** **${metrics.changedAreaSqKm} km²** (${metrics.changedAreaPct}%)\n- **Urban Expansion:** **+${metrics.urbanExpansionSqKm} km²** (+${metrics.urbanExpansionPct}%)\n- **Vegetation Loss:** **-${metrics.vegetationLossSqKm} km²**\n- **Water Loss:** **-${metrics.waterLossSqKm} km²**\n\nTop priority zone is **${hotspots[0]?.zoneName}** (${hotspots[0]?.transitionType}, **${Math.round((hotspots[0]?.confidence ?? 0.94) * 100)}%** confidence).`,
    followUps: [
      "Why did vegetation decline around the port & northern corridor?",
      "What is the confidence & IoU reliability of urban alerts?",
      "Recommend 3 policy actions for coastal & wetland protection",
    ],
  };
}

export const MOCK_HEALTH: HealthResponse = {
  status: "healthy",
  version: "2.4.0-terra",
  modelLoaded: true,
  gpuAvailable: true,
  mode: "mock",
};
