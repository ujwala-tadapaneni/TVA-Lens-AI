import type { GeoLocation, LayerConfig, LandCoverClass } from "@/types";

export const DEFAULT_LOCATION: GeoLocation = {
  id: "visakhapatnam",
  name: "Visakhapatnam",
  region: "Andhra Pradesh",
  country: "India",
  latitude: 17.6868,
  longitude: 83.2185,
  zoom: 11,
  description: "Coastal industrial hub, Eastern Ghats foothills, mangrove estuaries & port corridor",
  biome: "Coastal Tropical & Peri-Urban",
};

export const PRESET_LOCATIONS: GeoLocation[] = [
  DEFAULT_LOCATION,
  {
    id: "araku-valley",
    name: "Araku Valley",
    region: "Eastern Ghats",
    country: "India",
    latitude: 18.3273,
    longitude: 82.8775,
    zoom: 11,
    description: "Dense montane forest, coffee agroforestry & shifting cultivation zones",
    biome: "Tropical Moist Montane Forest",
  },
  {
    id: "mumbai-mangroves",
    name: "Thane Creek & Navi Mumbai",
    region: "Maharashtra",
    country: "India",
    latitude: 19.076,
    longitude: 72.9781,
    zoom: 11,
    description: "Estuarine mangrove belt facing coastal infrastructure expansion",
    biome: "Coastal Mangrove & Wetland",
  },
  {
    id: "bengaluru-periurban",
    name: "Bengaluru East Corridor",
    region: "Karnataka",
    country: "India",
    latitude: 12.9716,
    longitude: 77.6946,
    zoom: 11,
    description: "Rapid tech-corridor urbanization and shrinking peri-urban lake networks",
    biome: "Deccan Plateau Urbanizing Basin",
  },
  {
    id: "sundarbans-delta",
    name: "Sundarbans Biosphere",
    region: "West Bengal",
    country: "India",
    latitude: 21.9497,
    longitude: 89.1833,
    zoom: 10.5,
    description: "Tidal delta islands experiencing shoreline erosion and salinity shifts",
    biome: "Tidal Mangrove Delta",
  },
];

export const AVAILABLE_YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];

export const RADIUS_OPTIONS_KM = [0.5, 1, 1.5, 2, 2.5];

export const LAND_COVER_META: Record<
  LandCoverClass,
  { label: string; color: string; badgeClass: string }
> = {
  vegetation: {
    label: "Dense Vegetation",
    color: "#00E5A0",
    badgeClass: "bg-[#00E5A0]/15 text-[#00E5A0] border-[#00E5A0]/30",
  },
  urban: {
    label: "Urban & Built-up",
    color: "#EF4444",
    badgeClass: "bg-red-500/15 text-red-400 border-red-500/30",
  },
  water: {
    label: "Surface Water",
    color: "#00C8FF",
    badgeClass: "bg-[#00C8FF]/15 text-[#00C8FF] border-[#00C8FF]/30",
  },
  agriculture: {
    label: "Cropland & Agro",
    color: "#F59E0B",
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
  barren: {
    label: "Barren & Exposed",
    color: "#94A3B8",
    badgeClass: "bg-slate-400/15 text-slate-300 border-slate-400/30",
  },
};

export const INITIAL_LAYERS: LayerConfig[] = [
  {
    id: "trueColor",
    label: "Sentinel-2 Analysis Imagery",
    description: "Dated satellite imagery for the selected area when analysis results are available",
    visible: true,
    opacity: 100,
    color: "#E2E8F0",
    badge: "S2",
  },
  {
    id: "changeMask",
    label: "AI Change Detection Mask",
    description: "Bi-temporal Siamese U-Net transformation polygons",
    visible: true,
    opacity: 75,
    color: "#F59E0B",
    badge: "AI",
  },
  {
    id: "ndviHeatmap",
    label: "NDVI Vegetation Anomaly",
    description: "Normalized Difference Vegetation Index delta grid",
    visible: false,
    opacity: 65,
    color: "#00E5A0",
    badge: "NDVI",
  },
  {
    id: "urbanGrowth",
    label: "Impervious Urban Footprint",
    description: "New built-up & industrial corridor expansion",
    visible: true,
    opacity: 70,
    color: "#EF4444",
    badge: "NDBI",
  },
  {
    id: "waterBodies",
    label: "Hydrological & Coastal Mask",
    description: "NDWI water boundary & wetland contraction zones",
    visible: true,
    opacity: 72,
    color: "#00C8FF",
    badge: "NDWI",
  },
  {
    id: "hotspots",
    label: "Detected Hotspot Markers",
    description: "High-confidence prioritized transformation centroids",
    visible: true,
    opacity: 100,
    color: "#00E5A0",
    badge: "POI",
  },
];

export const ANALYSIS_PIPELINE_STAGES = [
  { threshold: 18, label: "Querying Sentinel-2 L2A & Landsat-9 STAC catalog..." },
  { threshold: 38, label: "Applying cloud masking & atmospheric radiometric calibration..." },
  { threshold: 58, label: "Computing NDVI, NDWI & NDBI spectral band stacks..." },
  { threshold: 80, label: "Running Siamese Swin-U-Net bi-temporal change inference..." },
  { threshold: 95, label: "Vectorizing polygons & generating explainable AI attribution..." },
  { threshold: 100, label: "Analysis synchronized across workspace." },
];

export const SUGGESTED_AI_PROMPTS = [
  "Summarize the main land cover drivers in this AOI",
  "Why did vegetation decline around the port & northern corridor?",
  "What is the confidence & IoU reliability of urban alerts?",
  "Recommend 3 policy actions for coastal & wetland protection",
];

export const NAV_ROUTES = [
  { href: "/analysis", label: "GIS Workspace" },
  { href: "/comparison", label: "Swipe Compare" },
  { href: "/dashboard", label: "Analytics" },
  { href: "/validation", label: "Validation" },
  { href: "/reports", label: "Reports" },
] as const;
