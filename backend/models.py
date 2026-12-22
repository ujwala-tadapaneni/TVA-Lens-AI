"""Pydantic request/response models and geospatial validation for TerraLens AI."""

from __future__ import annotations

import math
from typing import Any, Optional
from pydantic import BaseModel, Field, model_validator

from config import MAX_AREA_KM2, MAX_RADIUS_KM, MAX_YEAR, MIN_RADIUS_KM, MIN_YEAR


def compute_polygon_area_km2(ring: list[list[float]]) -> float:
    """Compute approximate geodesic area in km^2 of a closed [lon, lat] ring."""
    if len(ring) < 4:
        return 0.0
    mean_lat_rad = math.radians(sum(pt[1] for pt in ring) / len(ring))
    km_per_deg_lat = 111.32
    km_per_deg_lon = 111.32 * max(math.cos(mean_lat_rad), 1e-6)

    pts_km = [(pt[0] * km_per_deg_lon, pt[1] * km_per_deg_lat) for pt in ring]
    area = 0.0
    for i in range(len(pts_km) - 1):
        x1, y1 = pts_km[i]
        x2, y2 = pts_km[i + 1]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2.0


class AnalyzeRequest(BaseModel):
    """Request payload for starting a land transformation analysis."""

    location: str = Field(..., min_length=1, max_length=120)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    start_year: int = Field(..., ge=MIN_YEAR, le=MAX_YEAR)
    end_year: int = Field(..., ge=MIN_YEAR, le=MAX_YEAR)
    radius_km: float = Field(default=1.0, ge=MIN_RADIUS_KM, le=MAX_RADIUS_KM)
    geometry: Optional[dict[str, Any]] = None

    @model_validator(mode="after")
    def validate_business_rules(self) -> "AnalyzeRequest":
        self.location = self.location.strip()
        if not self.location:
            raise ValueError("location must not be empty")

        if self.start_year >= self.end_year:
            raise ValueError(
                f"start_year ({self.start_year}) must be earlier than end_year ({self.end_year})"
            )

        if self.geometry is not None:
            geom_type = self.geometry.get("type")
            if geom_type != "Polygon":
                raise ValueError("geometry.type must be 'Polygon'")

            coords = self.geometry.get("coordinates")
            if not isinstance(coords, list) or len(coords) == 0:
                raise ValueError("geometry.coordinates must be a non-empty list of linear rings")

            outer_ring = coords[0]
            if not isinstance(outer_ring, list) or len(outer_ring) < 4:
                raise ValueError("Polygon outer ring must contain at least 4 coordinate pairs")

            for pt in outer_ring:
                if (
                    not isinstance(pt, (list, tuple))
                    or len(pt) < 2
                    or not isinstance(pt[0], (int, float))
                    or not isinstance(pt[1], (int, float))
                ):
                    raise ValueError("Each polygon coordinate must be [longitude, latitude]")
                lon, lat = float(pt[0]), float(pt[1])
                if not (-180.0 <= lon <= 180.0) or not (-90.0 <= lat <= 90.0):
                    raise ValueError(
                        f"Polygon coordinate [{lon}, {lat}] is out of valid [longitude, latitude] bounds"
                    )

            first, last = outer_ring[0], outer_ring[-1]
            if float(first[0]) != float(last[0]) or float(first[1]) != float(last[1]):
                raise ValueError("Polygon outer ring must be closed (first coordinate equals last)")

            area_km2 = compute_polygon_area_km2([[float(p[0]), float(p[1])] for p in outer_ring])
            if area_km2 <= 0.001:
                raise ValueError("Polygon area is too small or degenerate")
            if area_km2 > MAX_AREA_KM2:
                raise ValueError(
                    f"Polygon area ({area_km2:.2f} km^2) exceeds maximum allowed area ({MAX_AREA_KM2:.2f} km^2)"
                )

        return self


class ChatRequest(BaseModel):
    """Request payload for the deterministic local analysis Q&A endpoint."""

    analysis_id: str = Field(..., min_length=1, max_length=64)
    message: str = Field(..., min_length=1, max_length=2000)

    @model_validator(mode="after")
    def validate_fields(self) -> "ChatRequest":
        self.analysis_id = self.analysis_id.strip()
        self.message = self.message.strip()
        if not self.analysis_id:
            raise ValueError("analysis_id must not be empty")
        if not self.message:
            raise ValueError("message must not be empty")
        return self

