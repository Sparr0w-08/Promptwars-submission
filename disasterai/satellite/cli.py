"""CLI entrypoint for Stage 1 satellite flood extent extraction."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Sequence

from disasterai.satellite.gee_flood import run_flood_detection


def build_parser() -> argparse.ArgumentParser:
    """Create the argument parser for `python -m disasterai.satellite.cli`."""
    parser = argparse.ArgumentParser(
        prog="disasterai.satellite.cli",
        description="Stage 1: Extract flood extent polygons from Sentinel-1 SAR (GEE) or offline GeoJSON.",
    )
    parser.add_argument(
        "--aoi",
        required=True,
        help="Path to the Area of Interest (AOI) GeoJSON polygon file.",
    )
    parser.add_argument(
        "--before",
        required=True,
        help="Pre-event date range as START,END (e.g. 2023-11-01,2023-11-15).",
    )
    parser.add_argument(
        "--after",
        required=True,
        help="Post-event date range as START,END (e.g. 2023-12-04,2023-12-10).",
    )
    parser.add_argument(
        "--out",
        required=True,
        help="Output GeoJSON file path for the detected flood extent.",
    )
    parser.add_argument(
        "--use-s2-ndwi",
        action="store_true",
        help="Include optional Sentinel-2 NDWI water layer in GEE mode.",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Run in offline fallback mode without contacting Google Earth Engine.",
    )
    parser.add_argument(
        "--fallback-geojson",
        default=None,
        help="Optional local GeoJSON flood mask to clip to the AOI in offline mode.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Parse CLI arguments, run flood detection, and write the output GeoJSON."""
    parser = build_parser()
    args = parser.parse_args(argv)

    collection = run_flood_detection(
        aoi_path=args.aoi,
        before=args.before,
        after=args.after,
        use_s2_ndwi=args.use_s2_ndwi,
        offline=args.offline,
        fallback_geojson=args.fallback_geojson,
    )

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(collection.model_dump_json(indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
