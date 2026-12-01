"""Stage 1 satellite flood detection via Google Earth Engine or offline GeoJSON fallback."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from disasterai.schemas import (
    FloodExtentCollection,
    FloodFeature,
    FloodFeatureProperties,
)

_EARTH_RADIUS_M = 6_378_137.0


def parse_date_range(value: str | tuple[str, str]) -> tuple[str, str]:
    """Parse a 'YYYY-MM-DD,YYYY-MM-DD' string or 2-tuple into (start, end)."""
    if isinstance(value, tuple):
        if len(value) != 2:
            raise ValueError(f"Date range tuple must have 2 elements, got {len(value)}.")
        start, end = value[0].strip(), value[1].strip()
    else:
        parts = [part.strip() for part in value.split(",") if part.strip()]
        if len(parts) != 2:
            raise ValueError(
                f"Date range must be 'START,END' (e.g. '2023-11-01,2023-11-15'), got {value!r}."
            )
        start, end = parts[0], parts[1]

    if start >= end:
        raise ValueError(f"Start date {start!r} must be earlier than end date {end!r}.")
    return start, end


def _extract_polygon_geometry(geojson_obj: dict[str, Any]) -> dict[str, Any]:
    """Extract the first Polygon or MultiPolygon geometry from a GeoJSON object."""
    obj_type = geojson_obj.get("type")
    if obj_type in {"Polygon", "MultiPolygon"}:
        return geojson_obj
    if obj_type == "Feature":
        geom = geojson_obj.get("geometry")
        if isinstance(geom, dict) and geom.get("type") in {"Polygon", "MultiPolygon"}:
            return geom
    if obj_type == "FeatureCollection":
        for feature in geojson_obj.get("features", []):
            if isinstance(feature, dict):
                geom = feature.get("geometry")
                if isinstance(geom, dict) and geom.get("type") in {"Polygon", "MultiPolygon"}:
                    return geom
    raise ValueError("AOI GeoJSON must contain a Polygon or MultiPolygon geometry.")


def load_aoi_geometry(aoi_path: str | Path) -> dict[str, Any]:
    """Load an AOI Polygon or MultiPolygon geometry from a GeoJSON file."""
    path = Path(aoi_path)
    if not path.is_file():
        raise FileNotFoundError(f"AOI GeoJSON file not found: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Invalid GeoJSON object in {path}")
    return _extract_polygon_geometry(data)


def _ring_area_m2(ring: list[list[float]]) -> float:
    """Compute geodesic area (m^2) of a closed [lon, lat] ring via spherical excess."""
    if len(ring) < 3:
        return 0.0
    closed = ring if ring[0] == ring[-1] else [*ring, ring[0]]
    total = 0.0
    n = len(closed) - 1
    for i in range(n):
        lon1, lat1 = closed[i][0], closed[i][1]
        lon2, lat2 = closed[i + 1][0], closed[i + 1][1]
        total += math.radians(lon2 - lon1) * (
            2.0 + math.sin(math.radians(lat1)) + math.sin(math.radians(lat2))
        )
    return abs(total * (_EARTH_RADIUS_M**2) / 2.0)


def polygon_area_m2(geometry: dict[str, Any]) -> float:
    """Compute geodesic area in square meters for a GeoJSON Polygon or MultiPolygon."""
    geom_type = geometry.get("type")
    coords = geometry.get("coordinates", [])
    if geom_type == "Polygon":
        if not coords:
            return 0.0
        outer = _ring_area_m2(coords[0])
        holes = sum(_ring_area_m2(hole) for hole in coords[1:])
        return max(0.0, outer - holes)
    if geom_type == "MultiPolygon":
        total = 0.0
        for poly_coords in coords:
            if poly_coords:
                outer = _ring_area_m2(poly_coords[0])
                holes = sum(_ring_area_m2(hole) for hole in poly_coords[1:])
                total += max(0.0, outer - holes)
        return total
    raise ValueError(f"Unsupported geometry type for area calculation: {geom_type!r}")


def _ring_signed_area(ring: list[list[float]]) -> float:
    """2D shoelace signed area to determine ring orientation."""
    area = 0.0
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i][0], ring[i][1]
        x2, y2 = ring[(i + 1) % n][0], ring[(i + 1) % n][1]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def _clip_ring_to_convex_aoi(
    subject_ring: list[list[float]],
    clip_ring: list[list[float]],
) -> list[list[float]]:
    """Clip a 2D polygon ring against a convex clip ring using Sutherland-Hodgman."""
    subj = subject_ring[:-1] if len(subject_ring) > 1 and subject_ring[0] == subject_ring[-1] else list(subject_ring)
    clip = clip_ring[:-1] if len(clip_ring) > 1 and clip_ring[0] == clip_ring[-1] else list(clip_ring)
    if len(subj) < 3 or len(clip) < 3:
        return []

    ccw = _ring_signed_area(clip) >= 0

    def is_inside(pt: list[float], a: list[float], b: list[float]) -> bool:
        cross = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0])
        return cross >= 0 if ccw else cross <= 0

    def intersect(p1: list[float], p2: list[float], a: list[float], b: list[float]) -> list[float]:
        dc = [a[0] - b[0], a[1] - b[1]]
        dp = [p1[0] - p2[0], p1[1] - p2[1]]
        n1 = a[0] * b[1] - a[1] * b[0]
        n2 = p1[0] * p2[1] - p1[1] * p2[0]
        denom = dc[0] * dp[1] - dc[1] * dp[0]
        if abs(denom) < 1e-15:
            return list(p2)
        x = (n1 * dp[0] - n2 * dc[0]) / denom
        y = (n1 * dp[1] - n2 * dc[1]) / denom
        return [x, y]

    output = subj
    for i in range(len(clip)):
        a = clip[i]
        b = clip[(i + 1) % len(clip)]
        if not output:
            break
        input_list = output
        output = []
        s = input_list[-1]
        for e in input_list:
            if is_inside(e, a, b):
                if not is_inside(s, a, b):
                    output.append(intersect(s, e, a, b))
                output.append(e)
            elif is_inside(s, a, b):
                output.append(intersect(s, e, a, b))
            s = e

    if len(output) < 3:
        return []
    if output[0] != output[-1]:
        output.append(list(output[0]))
    return output


def clip_geometry_to_aoi(
    geometry: dict[str, Any],
    aoi_geometry: dict[str, Any],
) -> dict[str, Any] | None:
    """Clip a Polygon or MultiPolygon GeoJSON geometry to the AOI polygon."""
    aoi_rings = (
        aoi_geometry["coordinates"][0]
        if aoi_geometry.get("type") == "Polygon"
        else aoi_geometry["coordinates"][0][0]
    )

    geom_type = geometry.get("type")
    if geom_type == "Polygon":
        outer = geometry["coordinates"][0]
        clipped = _clip_ring_to_convex_aoi(outer, aoi_rings)
        if not clipped:
            return None
        return {"type": "Polygon", "coordinates": [clipped]}

    if geom_type == "MultiPolygon":
        clipped_polys: list[list[list[list[float]]]] = []
        for poly_coords in geometry.get("coordinates", []):
            if not poly_coords:
                continue
            clipped = _clip_ring_to_convex_aoi(poly_coords[0], aoi_rings)
            if clipped:
                clipped_polys.append([clipped])
        if not clipped_polys:
            return None
        if len(clipped_polys) == 1:
            return {"type": "Polygon", "coordinates": clipped_polys[0]}
        return {"type": "MultiPolygon", "coordinates": clipped_polys}

    return None


def _get_ee(ee_module: Any | None = None) -> Any:
    """Return an initialized Earth Engine module or raise a clear error."""
    if ee_module is not None:
        return ee_module
    try:
        import ee  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "earthengine-api is not installed. Install it or run with --offline."
        ) from exc
    return ee


def build_s1_flood_mask(
    ee_mod: Any,
    aoi_ee_geom: Any,
    before_dates: tuple[str, str],
    after_dates: tuple[str, str],
    *,
    db_threshold: float = -1.5,
    speckle_radius_m: int = 50,
    use_s2_ndwi: bool = False,
    ndwi_threshold: float = 0.0,
) -> Any:
    """Build a GEE binary flood extent image using Sentinel-1 SAR + optional Sentinel-2 NDWI."""
    s1_base = (
        ee_mod.ImageCollection("COPERNICUS/S1_GRD")
        .filterBounds(aoi_ee_geom)
        .filter(ee_mod.Filter.eq("instrumentMode", "IW"))
        .filter(ee_mod.Filter.listContains("transmitterReceiverPolarisation", "VV"))
        .select("VV")
    )

    before_img = (
        s1_base.filterDate(before_dates[0], before_dates[1])
        .median()
        .clip(aoi_ee_geom)
    )
    after_img = (
        s1_base.filterDate(after_dates[0], after_dates[1])
        .median()
        .clip(aoi_ee_geom)
    )

    # Speckle filtering in meters
    before_filtered = before_img.focal_mean(radius=speckle_radius_m, units="meters")
    after_filtered = after_img.focal_mean(radius=speckle_radius_m, units="meters")

    # dB change detection: flooded pixels show a sharp drop in VV backscatter
    diff_db = after_filtered.subtract(before_filtered)
    flood_mask = diff_db.lt(db_threshold)

    if use_s2_ndwi:
        s2_after = (
            ee_mod.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
            .filterBounds(aoi_ee_geom)
            .filterDate(after_dates[0], after_dates[1])
            .filter(ee_mod.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 30))
            .median()
            .clip(aoi_ee_geom)
        )
        ndwi = s2_after.normalizedDifference(["B3", "B8"])
        ndwi_water = ndwi.gt(ndwi_threshold)
        flood_mask = flood_mask.Or(ndwi_water)

    # Mask permanent water (JRC GSW occurrence > 80%)
    gsw = ee_mod.Image("JRC/GSW1_4/GlobalSurfaceWater").select("occurrence")
    non_permanent_water = gsw.unmask(0).lte(80)

    # Mask steep terrain (SRTM slope > 5 degrees)
    srtm = ee_mod.Image("USGS/SRTMGL1_003")
    gentle_slope = ee_mod.Terrain.slope(srtm).lte(5)

    return (
        flood_mask.updateMask(non_permanent_water)
        .updateMask(gentle_slope)
        .selfMask()
    )


def detect_flood_gee(
    aoi_geometry: dict[str, Any],
    before_dates: tuple[str, str],
    after_dates: tuple[str, str],
    *,
    use_s2_ndwi: bool = False,
    db_threshold: float = -1.5,
    speckle_radius_m: int = 50,
    ndwi_threshold: float = 0.0,
    scale_m: int = 10,
    ee_module: Any | None = None,
) -> FloodExtentCollection:
    """Run Stage 1 flood detection in Google Earth Engine and return FloodExtentCollection."""
    ee_mod = _get_ee(ee_module)
    if ee_module is None:
        ee_mod.Initialize()

    aoi_ee_geom = ee_mod.Geometry(aoi_geometry)
    flood_image = build_s1_flood_mask(
        ee_mod,
        aoi_ee_geom,
        before_dates,
        after_dates,
        db_threshold=db_threshold,
        speckle_radius_m=speckle_radius_m,
        use_s2_ndwi=use_s2_ndwi,
        ndwi_threshold=ndwi_threshold,
    )

    vectors = flood_image.reduceToVectors(
        geometry=aoi_ee_geom,
        scale=scale_m,
        geometryType="polygon",
        eightConnected=False,
        maxPixels=1_000_000_000,
    )
    fc_info = vectors.getInfo() or {}

    source_label = "s1_sar+s2_ndwi" if use_s2_ndwi else "s1_sar"
    features: list[FloodFeature] = []
    for idx, raw_feat in enumerate(fc_info.get("features", [])):
        geom = raw_feat.get("geometry")
        if not isinstance(geom, dict) or geom.get("type") not in {"Polygon", "MultiPolygon"}:
            continue
        raw_props = raw_feat.get("properties") or {}
        area_m2 = float(raw_props.get("area_m2") or polygon_area_m2(geom))
        features.append(
            FloodFeature(
                id=raw_feat.get("id") or f"flood_{idx}",
                geometry=geom,
                properties=FloodFeatureProperties(
                    area_m2=round(area_m2, 2),
                    source=source_label,
                    before_dates=before_dates,
                    after_dates=after_dates,
                    use_s2_ndwi=use_s2_ndwi,
                ),
            )
        )

    return FloodExtentCollection(
        features=features,
        metadata={
            "mode": "gee",
            "source": source_label,
            "before_dates": list(before_dates),
            "after_dates": list(after_dates),
            "use_s2_ndwi": use_s2_ndwi,
        },
    )


def _synthesize_fallback_polygon(aoi_geometry: dict[str, Any]) -> dict[str, Any]:
    """Create a deterministic inner flood polygon inside the AOI when no fallback file is given."""
    ring = (
        aoi_geometry["coordinates"][0]
        if aoi_geometry.get("type") == "Polygon"
        else aoi_geometry["coordinates"][0][0]
    )
    lons = [pt[0] for pt in ring]
    lats = [pt[1] for pt in ring]
    cx = sum(lons) / len(lons)
    cy = sum(lats) / len(lats)
    # Shrink toward centroid by 50% so it stays strictly within a convex AOI
    inner_ring = [[cx + 0.5 * (pt[0] - cx), cy + 0.5 * (pt[1] - cy)] for pt in ring]
    if inner_ring[0] != inner_ring[-1]:
        inner_ring.append(list(inner_ring[0]))
    return {"type": "Polygon", "coordinates": [inner_ring]}


def detect_flood_offline(
    aoi_geometry: dict[str, Any],
    before_dates: tuple[str, str],
    after_dates: tuple[str, str],
    *,
    fallback_geojson: str | Path | None = None,
    use_s2_ndwi: bool = False,
) -> FloodExtentCollection:
    """Load and clip a local GeoJSON flood mask into the Stage 1 output schema."""
    raw_geometries: list[tuple[str | None, dict[str, Any]]] = []

    if fallback_geojson is not None:
        path = Path(fallback_geojson)
        if not path.is_file():
            raise FileNotFoundError(f"Fallback GeoJSON file not found: {path}")
        data = json.loads(path.read_text(encoding="utf-8"))
        obj_type = data.get("type")
        if obj_type == "FeatureCollection":
            for idx, feat in enumerate(data.get("features", [])):
                geom = feat.get("geometry") if isinstance(feat, dict) else None
                if isinstance(geom, dict) and geom.get("type") in {"Polygon", "MultiPolygon"}:
                    raw_geometries.append((feat.get("id") or f"offline_{idx}", geom))
        elif obj_type == "Feature":
            geom = data.get("geometry")
            if isinstance(geom, dict) and geom.get("type") in {"Polygon", "MultiPolygon"}:
                raw_geometries.append((data.get("id") or "offline_0", geom))
        elif obj_type in {"Polygon", "MultiPolygon"}:
            raw_geometries.append(("offline_0", data))
        else:
            raise ValueError(f"Unsupported GeoJSON type in fallback file: {obj_type!r}")
    else:
        raw_geometries.append(("offline_0", _synthesize_fallback_polygon(aoi_geometry)))

    features: list[FloodFeature] = []
    for feat_id, geom in raw_geometries:
        clipped = clip_geometry_to_aoi(geom, aoi_geometry)
        if clipped is None:
            continue
        area = polygon_area_m2(clipped)
        if area <= 0.0:
            continue
        features.append(
            FloodFeature(
                id=feat_id,
                geometry=clipped,
                properties=FloodFeatureProperties(
                    area_m2=round(area, 2),
                    source="offline_fallback",
                    before_dates=before_dates,
                    after_dates=after_dates,
                    use_s2_ndwi=use_s2_ndwi,
                ),
            )
        )

    return FloodExtentCollection(
        features=features,
        metadata={
            "mode": "offline",
            "source": "offline_fallback",
            "before_dates": list(before_dates),
            "after_dates": list(after_dates),
            "use_s2_ndwi": use_s2_ndwi,
            "fallback_geojson": str(fallback_geojson) if fallback_geojson else None,
        },
    )


def run_flood_detection(
    aoi_path: str | Path,
    before: str | tuple[str, str],
    after: str | tuple[str, str],
    *,
    use_s2_ndwi: bool = False,
    offline: bool = False,
    fallback_geojson: str | Path | None = None,
    ee_module: Any | None = None,
) -> FloodExtentCollection:
    """Execute Stage 1 satellite flood detection (GEE or offline fallback)."""
    aoi_geometry = load_aoi_geometry(aoi_path)
    before_dates = parse_date_range(before)
    after_dates = parse_date_range(after)

    if offline or fallback_geojson is not None:
        return detect_flood_offline(
            aoi_geometry,
            before_dates,
            after_dates,
            fallback_geojson=fallback_geojson,
            use_s2_ndwi=use_s2_ndwi,
        )

    return detect_flood_gee(
        aoi_geometry,
        before_dates,
        after_dates,
        use_s2_ndwi=use_s2_ndwi,
        ee_module=ee_module,
    )
