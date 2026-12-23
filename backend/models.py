"""Pydantic request/response models and geospatial validation for TerraLens AI."""

from __future__ import annotations

import math
from typing import Any, Optional
from pydantic import BaseModel, Field, model_validator

from config import MAX_AREA_KM2, MAX_BOUNDING_BOX_KM, MAX_RADIUS_KM, MAX_YEAR, MIN_RADIUS_KM, MIN_YEAR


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


def _segments_intersect(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    d: tuple[float, float],
) -> bool:
    def _orient(p: tuple[float, float], q: tuple[float, float], r: tuple[float, float]) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    def _on_seg(p: tuple[float, float], q: tuple[float, float], r: tuple[float, float]) -> bool:
        return min(p[0], r[0]) <= q[0] <= max(p[0], r[0]) and min(p[1], r[1]) <= q[1] <= max(p[1], r[1])

    o1 = _orient(a, b, c)
    o2 = _orient(a, b, d)
    o3 = _orient(c, d, a)
    o4 = _orient(c, d, b)
    if (o1 > 0) != (o2 > 0) and (o3 > 0) != (o4 > 0):
        return True
    if o1 == 0 and _on_seg(a, c, b):
        return True
    if o2 == 0 and _on_seg(a, d, b):
        return True
    if o3 == 0 and _on_seg(c, a, d):
        return True
    if o4 == 0 and _on_seg(c, b, d):
        return True
    return False


def is_self_intersecting(ring: list[list[float]]) -> bool:
    """Return True if a closed ring has non-adjacent intersecting edges."""
    n = len(ring) - 1
    if n < 4:
        return False
    edges = [((float(ring[i][0]), float(ring[i][1])), (float(ring[i + 1][0]), float(ring[i + 1][1]))) for i in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            if abs(i - j) <= 1 or (i == 0 and j == n - 1):
                continue
            if _segments_intersect(edges[i][0], edges[i][1], edges[j][0], edges[j][1]):
                return True
    return False


def validate_geojson_polygon(geometry: dict[str, Any], enforce_area_limit: bool = True) -> float:
    """Validate a simple closed GeoJSON Polygon in [lon, lat] order and return its area in km^2."""
    if not isinstance(geometry, dict):
        raise ValueError("geometry must be a GeoJSON Polygon object")
    if geometry.get("type") != "Polygon":
        raise ValueError("geometry.type must be 'Polygon'")

    coords = geometry.get("coordinates")
    if not isinstance(coords, list) or len(coords) == 0:
        raise ValueError("geometry.coordinates must be a non-empty list of linear rings")

    outer_ring = coords[0]
    if not isinstance(outer_ring, list) or len(outer_ring) < 4:
        raise ValueError("Polygon outer ring must contain at least 4 coordinate pairs")

    parsed: list[list[float]] = []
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
        parsed.append([lon, lat])

    if parsed[0][0] != parsed[-1][0] or parsed[0][1] != parsed[-1][1]:
        raise ValueError("Polygon outer ring must be closed (first coordinate equals last)")

    if is_self_intersecting(parsed):
        raise ValueError("Polygon outer ring must not self-intersect")

    area_km2 = compute_polygon_area_km2(parsed)
    if area_km2 <= 0.001:
        raise ValueError("Polygon area is too small or degenerate")

    if enforce_area_limit:
        lons = [p[0] for p in parsed]
        lats = [p[1] for p in parsed]
        mean_lat_rad = math.radians(sum(lats) / len(lats))
        bbox_h = (max(lats) - min(lats)) * 111.32
        bbox_w = (max(lons) - min(lons)) * 111.32 * max(math.cos(mean_lat_rad), 1e-6)
        if area_km2 > MAX_AREA_KM2:
            raise ValueError(
                f"Polygon area ({area_km2:.2f} km^2) exceeds maximum allowed area ({MAX_AREA_KM2:.2f} km^2)"
            )
        if max(bbox_h, bbox_w) > MAX_BOUNDING_BOX_KM:
            raise ValueError(
                f"Polygon bounding box ({max(bbox_w, bbox_h):.2f} km) exceeds limit ({MAX_BOUNDING_BOX_KM:.2f} km)"
            )
    return area_km2


class AnalyzeRequest(BaseModel):
    """Request payload for starting a land transformation analysis."""

    location: str = Field(..., min_length=1, max_length=120)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    start_year: int = Field(..., ge=MIN_YEAR, le=MAX_YEAR)
    end_year: int = Field(..., ge=MIN_YEAR, le=MAX_YEAR)
    radius_km: Optional[float] = Field(default=None, gt=0.0)
    geometry: Optional[dict[str, Any]] = None
    start_month: int = Field(default=1, ge=1, le=12)
    end_month: int = Field(default=4, ge=1, le=12)
    force_refresh: bool = False
    latest_available: bool = False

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
            validate_geojson_polygon(self.geometry, enforce_area_limit=True)
            if self.latitude is None or self.longitude is None:
                ring = self.geometry["coordinates"][0]
                lons = [float(pt[0]) for pt in ring]
                lats = [float(pt[1]) for pt in ring]
                self.longitude = sum(lons) / len(lons)
                self.latitude = sum(lats) / len(lats)
        else:
            if self.latitude is None or self.longitude is None:
                raise ValueError("latitude and longitude are required when geometry is not provided")
            if self.radius_km is None:
                raise ValueError("radius_km is required when geometry is not provided")
            if not (MIN_RADIUS_KM <= self.radius_km <= MAX_RADIUS_KM):
                raise ValueError(
                    f"radius_km ({self.radius_km}) must be between {MIN_RADIUS_KM} and {MAX_RADIUS_KM}"
                )

        if self.start_month >= self.end_month:
            raise ValueError("start_month must be earlier than end_month (exclusive end month)")

        return self


class ChatRequest(BaseModel):
    """Request payload for the AI / deterministic statistics assistant."""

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


class BoundaryRequest(BaseModel):
    """GeoJSON polygon for protected-area / custom boundary intersection."""

    name: str = Field(default="Custom Boundary", min_length=1, max_length=120)
    geometry: dict[str, Any]

    @model_validator(mode="after")
    def validate_geom(self) -> "BoundaryRequest":
        validate_geojson_polygon(self.geometry, enforce_area_limit=False)
        return self


class TimelineRequest(BaseModel):
    """Optional multi-year timeline request."""

    years: Optional[list[int]] = None

    @model_validator(mode="after")
    def validate_years(self) -> "TimelineRequest":
        if self.years is not None:
            if len(self.years) == 0:
                raise ValueError("years must not be empty when provided")
            for y in self.years:
                if not (MIN_YEAR <= y <= MAX_YEAR):
                    raise ValueError(f"Year {y} is outside supported range {MIN_YEAR}-{MAX_YEAR}")
            self.years = sorted(set(self.years))
        return self


class RegisterRequest(BaseModel):
    """Request payload for creating a user account."""

    email: str = Field(..., min_length=5, max_length=254)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(..., min_length=2, max_length=120)

    @model_validator(mode="after")
    def validate_email(self) -> "RegisterRequest":
        self.email = self.email.strip().lower()
        self.full_name = self.full_name.strip()
        if "@" not in self.email or "." not in self.email.split("@")[-1]:
            raise ValueError("Please provide a valid email address")
        if not self.full_name:
            raise ValueError("full_name must not be empty")
        return self


class LoginRequest(BaseModel):
    """Request payload for user login."""

    email: str = Field(..., min_length=5, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @model_validator(mode="after")
    def normalize(self) -> "LoginRequest":
        self.email = self.email.strip().lower()
        return self
