"""Inter-stage Pydantic v2 data contracts for DisasterAI."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FloodFeatureProperties(BaseModel):
    """Properties attached to a flood extent GeoJSON feature."""

    model_config = ConfigDict(extra="allow")

    area_m2: float = Field(..., ge=0.0, description="Polygon area in square meters.")
    source: str = Field(
        ...,
        min_length=1,
        description="Origin of the flood mask (e.g. 's1_sar', 's1_sar+s2_ndwi', 'offline_fallback').",
    )
    before_dates: tuple[str, str] | None = Field(
        default=None,
        description="Inclusive/exclusive (start, end) ISO date strings for pre-event imagery.",
    )
    after_dates: tuple[str, str] | None = Field(
        default=None,
        description="Inclusive/exclusive (start, end) ISO date strings for post-event imagery.",
    )
    use_s2_ndwi: bool = Field(
        default=False,
        description="Whether Sentinel-2 NDWI was incorporated into flood detection.",
    )


class FloodFeature(BaseModel):
    """GeoJSON Feature representing a single detected flood polygon."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["Feature"] = "Feature"
    id: str | None = None
    geometry: dict[str, Any] = Field(
        ...,
        description="GeoJSON Polygon or MultiPolygon geometry dictionary.",
    )
    properties: FloodFeatureProperties

    @field_validator("geometry")
    @classmethod
    def _validate_polygon_geometry(cls, value: dict[str, Any]) -> dict[str, Any]:
        geom_type = value.get("type")
        if geom_type not in {"Polygon", "MultiPolygon"}:
            raise ValueError(
                f"FloodFeature geometry type must be 'Polygon' or 'MultiPolygon', got {geom_type!r}."
            )
        coords = value.get("coordinates")
        if not isinstance(coords, list) or not coords:
            raise ValueError("FloodFeature geometry must include non-empty 'coordinates'.")
        return value

    @property
    def area_m2(self) -> float:
        """Convenience accessor for polygon area in square meters."""
        return self.properties.area_m2

    @property
    def source(self) -> str:
        """Convenience accessor for the flood feature source."""
        return self.properties.source


class FloodExtentCollection(BaseModel):
    """GeoJSON FeatureCollection of FloodFeature items."""

    model_config = ConfigDict(extra="allow")

    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[FloodFeature] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ZoneAssessment(BaseModel):
    """Combined damage, exposure, and accessibility assessment for a geographic zone."""

    model_config = ConfigDict(extra="forbid")

    zone_id: str = Field(..., min_length=1)
    name: str | None = None
    geometry: dict[str, Any] | None = None
    centroid: tuple[float, float] | None = Field(
        default=None,
        description="(longitude, latitude) of the zone centroid.",
    )
    flood_area_m2: float = Field(default=0.0, ge=0.0)
    flood_coverage_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    damage_severity: Literal["none", "low", "moderate", "high", "critical"] = "low"
    damage_score: float = Field(default=0.0, ge=0.0, le=1.0)
    affected_population: int = Field(default=0, ge=0)
    affected_buildings: int = Field(default=0, ge=0)
    detected_people: int = Field(default=0, ge=0)
    detected_vehicles: int = Field(default=0, ge=0)
    critical_facilities: list[str] = Field(default_factory=list)
    road_accessibility: Literal["accessible", "partially_blocked", "blocked", "unknown"] = "unknown"
    accessible_routes: list[str] = Field(default_factory=list)
    priority_score: float = Field(default=0.0, ge=0.0, le=100.0)
    evidence: list[str] = Field(default_factory=list)


class ResourcePool(BaseModel):
    """Available emergency response resources and staging location."""

    model_config = ConfigDict(extra="forbid")

    pool_id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    location: tuple[float, float] | None = Field(
        default=None,
        description="(longitude, latitude) of the resource staging location.",
    )
    rescue_teams: int = Field(default=0, ge=0)
    medical_teams: int = Field(default=0, ge=0)
    boats: int = Field(default=0, ge=0)
    ambulances: int = Field(default=0, ge=0)
    drones: int = Field(default=0, ge=0)
    food_kits: int = Field(default=0, ge=0)
    water_liters: float = Field(default=0.0, ge=0.0)
    medical_kits: int = Field(default=0, ge=0)
    equipment: dict[str, int] = Field(default_factory=dict)
    status: Literal["available", "deployed", "exhausted"] = "available"


class ZoneRecommendation(BaseModel):
    """Explainable emergency response recommendation for a specific zone."""

    model_config = ConfigDict(extra="forbid")

    zone_id: str = Field(..., min_length=1)
    priority_rank: int = Field(..., ge=1)
    urgency: Literal["low", "medium", "high", "critical"]
    recommended_actions: list[str] = Field(default_factory=list)
    allocated_resources: dict[str, int | float] = Field(default_factory=dict)
    source_pool_id: str | None = None
    recommended_route: list[str] = Field(default_factory=list)
    estimated_eta_minutes: float | None = Field(default=None, ge=0.0)
    rationale: str = Field(..., min_length=1)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class RecommendationsReport(BaseModel):
    """Top-level output of the Agentic AI decision-support and resource planning stage."""

    model_config = ConfigDict(extra="forbid")

    report_id: str = Field(..., min_length=1)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    aoi_name: str | None = None
    total_flood_area_m2: float = Field(default=0.0, ge=0.0)
    zones_assessed: list[ZoneAssessment] = Field(default_factory=list)
    available_resources: list[ResourcePool] = Field(default_factory=list)
    recommendations: list[ZoneRecommendation] = Field(default_factory=list)
    unmet_needs: list[str] = Field(default_factory=list)
    summary: str = ""
    metadata: dict[str, Any] = Field(default_factory=dict)
