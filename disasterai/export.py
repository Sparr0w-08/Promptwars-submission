"""Export georeferenced UAV detections to GeoJSON and CSV."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any


def export_detections_geojson(
    detections: list[dict[str, Any]],
    out_path: str | Path,
) -> Path:
    """Write detection records as a GeoJSON FeatureCollection."""
    features: list[dict[str, Any]] = []
    for idx, det in enumerate(detections):
        features.append(
            {
                "type": "Feature",
                "id": det.get("id", f"det_{idx}"),
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(det["lon"]), float(det["lat"])],
                },
                "properties": {
                    "object_class": det["object_class"],
                    "confidence": float(det.get("confidence", 0.9)),
                    "bbox": det.get("bbox", [0, 0, 10, 10]),
                    "timestamp": det.get("timestamp", ""),
                    "frame_index": int(det.get("frame_index", idx)),
                    "gnss_constellation": det.get("gnss_constellation", "NavIC+GPS"),
                },
            }
        )
    path = Path(out_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, indent=2),
        encoding="utf-8",
    )
    return path


def export_detections_csv(
    detections: list[dict[str, Any]],
    out_path: str | Path,
) -> Path:
    """Write detection records to CSV."""
    path = Path(out_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "id",
        "object_class",
        "confidence",
        "lon",
        "lat",
        "bbox",
        "timestamp",
        "frame_index",
        "gnss_constellation",
    ]
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for idx, det in enumerate(detections):
            writer.writerow(
                {
                    "id": det.get("id", f"det_{idx}"),
                    "object_class": det["object_class"],
                    "confidence": det.get("confidence", 0.9),
                    "lon": det["lon"],
                    "lat": det["lat"],
                    "bbox": json.dumps(det.get("bbox", [0, 0, 10, 10])),
                    "timestamp": det.get("timestamp", ""),
                    "frame_index": det.get("frame_index", idx),
                    "gnss_constellation": det.get("gnss_constellation", "NavIC+GPS"),
                }
            )
    return path
