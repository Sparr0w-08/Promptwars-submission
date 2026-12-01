"""CLI entrypoint for Stage 3 Agentic AI decision support."""

from __future__ import annotations

import argparse
from typing import Sequence

from disasterai.agents.graph import run_stage3_pipeline


def build_parser() -> argparse.ArgumentParser:
    """Create the argument parser for `python -m disasterai.agents.cli`."""
    parser = argparse.ArgumentParser(
        prog="disasterai.agents.cli",
        description="Stage 3: Prioritize flood zones, route NDRF/SDRF resources, and explain actions.",
    )
    parser.add_argument("--detections", required=True, help="Path to detections.geojson.")
    parser.add_argument("--flood", required=True, help="Path to flood_extent.geojson.")
    parser.add_argument("--context", required=True, help="Path to Stage 2 context directory.")
    parser.add_argument("--resources", required=True, help="Path to resources.json.")
    parser.add_argument("--out-dir", required=True, help="Output directory for recommendations.")
    parser.add_argument("--config", default=None, help="Optional path to custom config.yaml.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Parse CLI arguments and run Stage 3 agent pipeline."""
    parser = build_parser()
    args = parser.parse_args(argv)

    run_stage3_pipeline(
        detections_path=args.detections,
        flood_path=args.flood,
        context_dir=args.context,
        resources_path=args.resources,
        out_dir=args.out_dir,
        config_path=args.config,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
