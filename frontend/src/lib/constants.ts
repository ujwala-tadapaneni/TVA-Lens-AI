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
    label: "Historical Satellite Imagery",
    description: "Optional dated Sentinel-2 composite (10–20 m resolution). Off by default to preserve the sharp basemap.",
    visible: false,
    opacity: 100,
    color: "#E2E8F0",
    badge: "S2",
  },
  {
    id: "changeMask",
    label: "Detected Change Mask",
    description: "All retained land-cover transitions between the two observation periods",
    visible: true,
    opacity: 45,
    color: "#EF4444",
    badge: "Δ",
  },
  {
    id: "urbanGrowth",
    label: "Urban Expansion",
    description: "Pixels newly classified as built-up surfaces",
    visible: false,
    opacity: 60,
    color: "#F97316",
    badge: "Built",
  },
  {
    id: "vegetationLoss",
    label: "Vegetation Loss",
    description: "Pixels transitioning out of trees, grass, flooded vegetation, or shrub",
    visible: false,
    opacity: 60,
    color: "#DC2626",
    badge: "Veg-",
  },
  {
    id: "vegetationGain",
    label: "Vegetation Gain",
    description: "Pixels transitioning into trees, grass, flooded vegetation, or shrub",
    visible: false,
    opacity: 60,
    color: "#22C55E",
    badge: "Veg+",
  },
  {
    id: "waterBodies",
    label: "Water Gain and Loss",
    description: "Blue shows new water and yellow shows lost water",
    visible: false,
    opacity: 65,
    color: "#0EA5E9",
    badge: "Water",
  },
  {
    id: "agriculturalChanges",
    label: "Agricultural Changes",
    description: "Purple shows crop loss and lime shows crop gain",
    visible: false,
    opacity: 60,
    color: "#A855F7",
    badge: "Crop",
  },
  {
    id: "ndviHeatmap",
    label: "NDVI Difference",
    description: "Red shows lower NDVI, green shows higher NDVI",
    visible: false,
    opacity: 55,
    color: "#16A34A",
    badge: "NDVI",
  },
  {
    id: "uncertainAreas",
    label: "Uncertain Areas",
    description: "Low-confidence or sparsely observed pixels excluded from confirmed changes",
    visible: false,
    opacity: 50,
    color: "#94A3B8",
    badge: "?",
  },
  {
    id: "hotspots",
    label: "Detected Hotspot Markers",
    description: "Ranked areas with detected changes inside the plotted AOI",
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
  { threshold: 80, label: "Comparing land cover between observation periods..." },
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
