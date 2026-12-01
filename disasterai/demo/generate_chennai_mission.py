"""Generate a lightweight (~2 km x 2 km) Velachery / Pallikaranai, Chennai mission."""

from __future__ import annotations

import argparse
import json
import math
import struct
from pathlib import Path
from typing import Any, Sequence

import networkx as nx
import numpy as np

from disasterai.agents.graph import run_stage3_pipeline
from disasterai.context.osm_worldpop import load_population_csv, mark_flooded_edges_impassable
from disasterai.evaluate import compare_gnss_modes, evaluate_georeferencing
from disasterai.export import export_detections_csv, export_detections_geojson
from disasterai.georef import georeference_pixel
from disasterai.satellite.gee_flood import run_flood_detection
from disasterai.telemetry import parse_dji_srt

# ~2 km x 2 km corridor in Velachery / Pallikaranai, Chennai (~12.97 N, 80.22 E)
AOI_BOUNDS = (80.2100, 12.9610, 80.2285, 12.9790)


def _format_srt_time(seconds: float) -> str:
    ms = int(round((seconds - int(seconds)) * 1000))
    total_s = int(seconds)
    hh = total_s // 3600
    mm = (total_s % 3600) // 60
    ss = total_s % 60
    return f"{hh:02d}:{mm:02d}:{ss:02d},{ms:03d}"


def _write_synthetic_video(mp4_path: Path, *, width: int = 640, height: int = 360, fps: int = 10, duration_s: int = 12) -> None:
    """Create a compact 640x360 @ 10fps 12s synthetic UAV flood video using OpenCV or MP4 fallback."""
    try:
        import cv2  # type: ignore[import-not-found]
    except ImportError:
        cv2 = None

    if cv2 is not None:
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(mp4_path), fourcc, float(fps), (width, height))
        total_frames = fps * duration_s
        for idx in range(total_frames):
            frame = np.full((height, width, 3), (95, 75, 45), dtype=np.uint8)  # Flooded marsh tone
            # Draw road & flooded building markers
            cv2.rectangle(frame, (80, 140), (560, 190), (70, 70, 75), -1)
            cx = 160 + (idx * 3) % 320
            cv2.rectangle(frame, (cx - 12, 150), (cx + 12, 175), (0, 200, 255), 2)
            cv2.putText(
                frame,
                f"CHENNAI VELACHERY | NavIC+GPS | F{idx + 1:03d}",
                (16, 28),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (255, 255, 255),
                1,
            )
            writer.write(frame)
        writer.release()
        return

    # Minimal valid ISO BMFF MP4 container stub when OpenCV is not installed
    ftyp = b"ftypisom\x00\x00\x02\x00isomiso2mp41"
    ftyp_box = struct.pack(">I", len(ftyp) + 4) + ftyp
    mvhd_payload = struct.pack(">IIIIII", 0, 0, 0, 1000, duration_s * 1000, 0x00010000) + b"\x00" * 80
    mvhd_box = struct.pack(">I", len(mvhd_payload) + 8) + b"mvhd" + mvhd_payload
    moov_box = struct.pack(">I", len(mvhd_box) + 8) + b"moov" + mvhd_box
    mdat_box = struct.pack(">I", 16) + b"mdat" + b"\x00" * 8
    mp4_path.write_bytes(ftyp_box + moov_box + mdat_box)


def _write_aoi_and_flood(out_dir: Path) -> tuple[Path, Path]:
    min_lon, min_lat, max_lon, max_lat = AOI_BOUNDS
    aoi_geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Velachery-Pallikaranai Corridor, Chennai"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [min_lon, min_lat],
                            [max_lon, min_lat],
                            [max_lon, max_lat],
                            [min_lon, max_lat],
                            [min_lon, min_lat],
                        ]
                    ],
                },
            }
        ],
    }
    aoi_path = out_dir / "aoi.geojson"
    aoi_path.write_text(json.dumps(aoi_geojson, indent=2), encoding="utf-8")

    # Pallikaranai / Velachery marsh flood mask
    fallback_flood = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"zone": "Pallikaranai Marsh & Velachery South"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [80.2140, 12.9635],
                            [80.2255, 12.9635],
                            [80.2255, 12.9745],
                            [80.2140, 12.9745],
                            [80.2140, 12.9635],
                        ]
                    ],
                },
            }
        ],
    }
    raw_fb_path = out_dir / "_raw_flood_mask.geojson"
    raw_fb_path.write_text(json.dumps(fallback_flood, indent=2), encoding="utf-8")

    flood_collection = run_flood_detection(
        aoi_path=aoi_path,
        before="2023-11-01,2023-11-15",
        after="2023-12-04,2023-12-10",
        offline=True,
        fallback_geojson=raw_fb_path,
    )
    raw_fb_path.unlink(missing_ok=True)

    flood_path = out_dir / "flood_extent.geojson"
    flood_path.write_text(flood_collection.model_dump_json(indent=2), encoding="utf-8")
    return aoi_path, flood_path


def _write_srt_and_gnss(out_dir: Path, *, fps: int = 10, duration_s: int = 12) -> tuple[Path, Path]:
    total_frames = fps * duration_s
    blocks: list[str] = []
    for i in range(total_frames):
        t0 = i / fps
        t1 = (i + 1) / fps
        frac = i / max(1, total_frames - 1)
        lat = 12.9650 + 0.0100 * frac
        lon = 80.2155 + 0.0080 * frac
        blocks.append(
            f"{i + 1}\n"
            f"{_format_srt_time(t0)} --> {_format_srt_time(t1)}\n"
            f"[latitude: {lat:.6f}] [longitude: {lon:.6f}] [rel_alt: 85.000] "
            f"[gb_yaw: 15.0] [gb_pitch: -88.0] [gb_roll: 0.0] [focal_len: 24.0]"
        )

    srt_path = out_dir / "flight.srt"
    srt_path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")

    gnss_profile = {
        "constellation": "NavIC+GPS",
        "irnss_satellites": 7,
        "gps_satellites": 9,
        "bands": ["L5", "S"],
        "ionospheric_correction": "L5+S dual-frequency ionospheric correction",
        "navic_gnss_sigma_m": 1.8,
        "gps_only_sigma_m": 5.0,
        "target_utm_epsg": "EPSG:32644",
    }
    gnss_path = out_dir / "gnss_profile.json"
    gnss_path.write_text(json.dumps(gnss_profile, indent=2), encoding="utf-8")
    return srt_path, gnss_path


def _write_context_and_resources(out_dir: Path, flood_path: Path) -> tuple[Path, Path]:
    ctx_dir = out_dir / "context"
    ctx_dir.mkdir(parents=True, exist_ok=True)

    facilities = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2120, 12.9765]},
                "properties": {"name": "Velachery Govt Hospital", "facility_type": "hospital"},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2180, 12.9680]},
                "properties": {"name": "Pallikaranai Relief Camp", "facility_type": "shelter"},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2240, 12.9775]},
                "properties": {"name": "Guindy Fire Station", "facility_type": "fire_station"},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2210, 12.9750]},
                "properties": {"name": "Velachery Police Station", "facility_type": "police"},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2165, 12.9715]},
                "properties": {"name": "Pallikaranai Govt School", "facility_type": "school"},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [80.2260, 12.9650]},
                "properties": {"name": "Velachery Community Clinic", "facility_type": "clinic"},
            },
        ],
    }
    (ctx_dir / "facilities.geojson").write_text(json.dumps(facilities, indent=2), encoding="utf-8")

    # Build Chennai corridor road graph with dry northern arterial & flooded southern marsh road
    graph = nx.MultiDiGraph()
    nodes = {
        1: (80.2120, 12.9765),  # Velachery Govt Hospital (dry north)
        2: (80.2210, 12.9765),  # Guindy-Velachery link (dry north)
        3: (80.2240, 12.9775),  # Guindy Fire Station (dry north)
        4: (80.2180, 12.9680),  # Pallikaranai Relief Camp (flooded marsh)
        5: (80.2220, 12.9675),  # Velachery South (flooded marsh)
    }
    for nid, (lon, lat) in nodes.items():
        graph.add_node(nid, x=lon, y=lat)

    edges = [
        (1, 2, 980.0),
        (2, 1, 980.0),
        (2, 3, 360.0),
        (3, 2, 360.0),
        (2, 4, 1050.0),
        (4, 2, 1050.0),
        (4, 5, 450.0),
        (5, 4, 450.0),
    ]
    for u, v, length in edges:
        ux, uy = nodes[u]
        vx, vy = nodes[v]
        graph.add_edge(u, v, key=0, length=length, geometry=f"LINESTRING ({ux} {uy}, {vx} {vy})")

    graph, _ = mark_flooded_edges_impassable(graph, flood_path)
    nx.write_graphml(graph, ctx_dir / "road_graph.graphml")

    pop_csv_path = ctx_dir / "population_fallback.csv"
    pop_csv_path.write_text(
        "lat,lon,pop_count\n"
        "12.9680,80.2180,680\n"
        "12.9675,80.2220,540\n"
        "12.9715,80.2165,420\n"
        "12.9765,80.2120,310\n"
        "12.9760,80.2210,-99999\n",
        encoding="utf-8",
    )
    pop_cells = load_population_csv(pop_csv_path)
    (ctx_dir / "population.json").write_text(json.dumps(pop_cells, indent=2), encoding="utf-8")

    resources = {
        "pool_id": "NDRF-CHENNAI-01",
        "name": "Chennai NDRF / TNSDMA 108 Staging Base",
        "location": [80.2120, 12.9765],
        "boats": 5,
        "ambulances": 4,
        "ndrf_teams": 4,
        "sdrf_teams": 3,
        "medical_kits": 250,
    }
    res_path = out_dir / "resources.json"
    res_path.write_text(json.dumps(resources, indent=2), encoding="utf-8")
    return ctx_dir, res_path


def generate_chennai_mission(out_dir: str | Path = "demo_mission") -> dict[str, Any]:
    """Generate the complete Velachery/Pallikaranai Chennai demo and run Stages 1-3 end-to-end."""
    mission_dir = Path(out_dir)
    mission_dir.mkdir(parents=True, exist_ok=True)
    eval_out_dir = mission_dir / "out"
    eval_out_dir.mkdir(parents=True, exist_ok=True)

    _aoi_path, flood_path = _write_aoi_and_flood(mission_dir)
    srt_path, gnss_path = _write_srt_and_gnss(mission_dir)
    _write_synthetic_video(mission_dir / "mission.mp4")

    frames = parse_dji_srt(srt_path, gnss_constellation="NavIC+GPS")
    sample_specs = [
        (10, 320, 180, "person", [305, 165, 335, 195]),
        (25, 360, 200, "person", [345, 185, 375, 215]),
        (45, 280, 160, "flooded_building", [240, 130, 320, 190]),
        (60, 410, 210, "person", [395, 195, 425, 225]),
        (80, 300, 190, "vehicle", [280, 175, 320, 205]),
        (100, 340, 175, "flooded_building", [300, 145, 380, 205]),
    ]

    detections: list[dict[str, Any]] = []
    ground_truth_pts: list[tuple[float, float]] = []
    predicted_pts: list[tuple[float, float]] = []

    for idx, (f_idx, u_px, v_px, obj_cls, bbox) in enumerate(sample_specs):
        frame = frames[f_idx]
        lon, lat = georeference_pixel(frame, u_px, v_px)
        ground_truth_pts.append((lon, lat))
        # Apply NavIC+GPS residual offset (~1.5 m) to predicted coordinates
        d_lat = math.degrees(1.1 / 6_378_137.0)
        d_lon = math.degrees(1.1 / (6_378_137.0 * math.cos(math.radians(lat))))
        pred_lon, pred_lat = lon + d_lon, lat + d_lat
        predicted_pts.append((pred_lon, pred_lat))
        detections.append(
            {
                "id": f"det_{idx}",
                "object_class": obj_cls,
                "confidence": 0.92,
                "lon": pred_lon,
                "lat": pred_lat,
                "bbox": bbox,
                "timestamp": frame.timestamp,
                "frame_index": frame.frame_index,
                "gnss_constellation": frame.gnss_constellation,
            }
        )

    det_geojson_path = export_detections_geojson(detections, mission_dir / "detections.geojson")
    export_detections_csv(detections, mission_dir / "detections.csv")

    gt_geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "id": f"gt_{idx}",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {"object_class": sample_specs[idx][3]},
            }
            for idx, (lon, lat) in enumerate(ground_truth_pts)
        ],
    }
    (mission_dir / "ground_truth.geojson").write_text(json.dumps(gt_geojson, indent=2), encoding="utf-8")

    # Evaluate NavIC+GPS vs standard GPS noise against the 10 m target
    eval_comparison = compare_gnss_modes(
        ground_truth_pts,
        gps_sigma_m=5.0,
        navic_sigma_m=1.8,
        out_path=eval_out_dir / "evaluate.json",
    )
    direct_eval = evaluate_georeferencing(predicted_pts, ground_truth_pts, target_error_m=10.0)

    ctx_dir, res_path = _write_context_and_resources(mission_dir, flood_path)
    report = run_stage3_pipeline(
        detections_path=det_geojson_path,
        flood_path=flood_path,
        context_dir=ctx_dir,
        resources_path=res_path,
        out_dir=eval_out_dir,
    )

    total_bytes = sum(p.stat().st_size for p in mission_dir.rglob("*") if p.is_file())
    return {
        "out_dir": str(mission_dir),
        "gnss_profile": str(gnss_path),
        "evaluate_json": str(eval_out_dir / "evaluate.json"),
        "recommendations_json": str(eval_out_dir / "recommendations.json"),
        "navic_mean_error_m": eval_comparison["navic_gps"]["mean_error_m"],
        "gps_mean_error_m": eval_comparison["gps_only"]["mean_error_m"],
        "direct_mean_error_m": direct_eval["mean_error_m"],
        "recommendations_count": len(report.recommendations),
        "total_size_bytes": total_bytes,
    }


def build_parser() -> argparse.ArgumentParser:
    """Create CLI parser for `python -m disasterai.demo.generate_chennai_mission`."""
    parser = argparse.ArgumentParser(
        prog="disasterai.demo.generate_chennai_mission",
        description="Stage 4: Generate Velachery/Pallikaranai Chennai flood mission & run pipeline.",
    )
    parser.add_argument(
        "--out-dir",
        default="demo_mission",
        help="Destination directory for generated Chennai mission files.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for Chennai demo mission generation."""
    parser = build_parser()
    args = parser.parse_args(argv)
    generate_chennai_mission(args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
