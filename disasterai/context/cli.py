"""CLI entrypoint for Stage 2 geospatial context extraction."""

from __future__ import annotations

import argparse
from typing import Sequence

from disasterai.context.osm_worldpop import build_context


def build_parser() -> argparse.ArgumentParser:
    """Create the argument parser for `python -m disasterai.context.cli`."""
    parser = argparse.ArgumentParser(
        prog="disasterai.context.cli",
        description="Stage 2: Build OSM road graph, critical facilities, and WorldPop population context.",
    )
    parser.add_argument("--aoi", required=True, help="Path to AOI GeoJSON file.")
    parser.add_argument("--flood", required=True, help="Path to Stage 1 flood_extent.geojson.")
    parser.add_argument("--out-dir", required=True, help="Output directory for context files.")
    parser.add_argument(
        "--worldpop-tiff",
        default=None,
        help="Optional path to WorldPop 100m India GeoTIFF.",
    )
    parser.add_argument(
        "--population-csv",
        default=None,
        help="Optional path to offline population_fallback.csv (lat,lon,pop_count).",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Run in offline fallback mode without OSMnx/Overpass queries.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Parse CLI arguments and run Stage 2 context generation."""
    parser = build_parser()
    args = parser.parse_args(argv)

    build_context(
        aoi_path=args.aoi,
        flood_path=args.flood,
        out_dir=args.out_dir,
        offline=args.offline,
        worldpop_tiff=args.worldpop_tiff,
        population_csv=args.population_csv,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
