import * as turf from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import type { AnalysisSelection } from "@/types";

export function createRadiusSelection(
  latitude: number,
  longitude: number,
  radiusKm: number
): AnalysisSelection {
  return {
    mode: "radius",
    geometry: turf.circle([longitude, latitude], radiusKm, {
      steps: 64,
      units: "kilometers",
    }) as Feature<Polygon>,
    latitude,
    longitude,
    radiusKm,
    areaSqKm: Math.PI * radiusKm * radiusKm,
  };
}

export function createPolygonSelection(
  geometry: Feature<Polygon>
): AnalysisSelection {
  const representativePoint = turf.pointOnFeature(geometry);

  return {
    mode: "polygon",
    geometry,
    latitude: representativePoint.geometry.coordinates[1],
    longitude: representativePoint.geometry.coordinates[0],
    radiusKm: null,
    areaSqKm: turf.area(geometry) / 1_000_000,
  };
}

export function sameAnalysisSelection(
  left: AnalysisSelection | null,
  right: AnalysisSelection | null
): boolean {
  return (
    left?.mode === right?.mode &&
    left?.latitude === right?.latitude &&
    left?.longitude === right?.longitude &&
    left?.radiusKm === right?.radiusKm &&
    JSON.stringify(left?.geometry.geometry.coordinates ?? null) ===
      JSON.stringify(right?.geometry.geometry.coordinates ?? null)
  );
}
