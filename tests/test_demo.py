"""Unit tests for Stage 4 Chennai mission generator, NavIC evaluation, and end-to-end pipeline."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from disasterai.demo.generate_chennai_mission import generate_chennai_mission
from disasterai.schemas import RecommendationsReport


class TestDemoStage4(unittest.TestCase):
    """Verify Stage 4 Chennai mission generation, NavIC metadata, and <= 10 m accuracy."""

    def test_generate_chennai_mission_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            mission_dir = Path(tmpdir) / "demo_mission"

            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "disasterai.demo.generate_chennai_mission",
                    "--out-dir",
                    str(mission_dir),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=proc.stderr)

            expected_files = [
                mission_dir / "aoi.geojson",
                mission_dir / "flight.srt",
                mission_dir / "gnss_profile.json",
                mission_dir / "mission.mp4",
                mission_dir / "detections.geojson",
                mission_dir / "ground_truth.geojson",
                mission_dir / "flood_extent.geojson",
                mission_dir / "context" / "road_graph.graphml",
                mission_dir / "context" / "facilities.geojson",
                mission_dir / "context" / "population_fallback.csv",
                mission_dir / "resources.json",
                mission_dir / "out" / "evaluate.json",
                mission_dir / "out" / "recommendations.json",
                mission_dir / "out" / "recommendations.md",
            ]
            for path in expected_files:
                self.assertTrue(path.is_file(), msg=f"Missing generated file: {path}")

            total_bytes = sum(p.stat().st_size for p in mission_dir.rglob("*") if p.is_file())
            self.assertLess(total_bytes, 2 * 1024 * 1024)

            # Verify NavIC (IRNSS) metadata
            gnss_profile = json.loads((mission_dir / "gnss_profile.json").read_text(encoding="utf-8"))
            self.assertEqual(gnss_profile["constellation"], "NavIC+GPS")
            self.assertEqual(gnss_profile["irnss_satellites"], 7)
            self.assertEqual(gnss_profile["navic_gnss_sigma_m"], 1.8)

            detections = json.loads((mission_dir / "detections.geojson").read_text(encoding="utf-8"))
            self.assertGreater(len(detections["features"]), 0)
            for feat in detections["features"]:
                self.assertEqual(feat["properties"]["gnss_constellation"], "NavIC+GPS")

            # Verify <= 10 m georeferencing accuracy & NavIC improvement over GPS-only
            eval_data = json.loads((mission_dir / "out" / "evaluate.json").read_text(encoding="utf-8"))
            self.assertTrue(eval_data["navic_gps"]["meets_target"])
            self.assertLessEqual(eval_data["navic_gps"]["mean_error_m"], 10.0)
            self.assertLess(
                eval_data["navic_gps"]["mean_error_m"],
                eval_data["gps_only"]["mean_error_m"],
            )

            # Verify Chennai facility names & recommendations report
            facilities = json.loads(
                (mission_dir / "context" / "facilities.geojson").read_text(encoding="utf-8")
            )
            fac_names = {f["properties"]["name"] for f in facilities["features"]}
            self.assertIn("Velachery Govt Hospital", fac_names)
            self.assertIn("Pallikaranai Relief Camp", fac_names)
            self.assertIn("Guindy Fire Station", fac_names)

            report = RecommendationsReport.model_validate_json(
                (mission_dir / "out" / "recommendations.json").read_text(encoding="utf-8")
            )
            self.assertGreater(len(report.recommendations), 0)

    def test_generate_chennai_mission_return_summary(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            summary = generate_chennai_mission(Path(tmpdir) / "mission")
            self.assertLessEqual(summary["navic_mean_error_m"], 10.0)
            self.assertLessEqual(summary["direct_mean_error_m"], 10.0)
            self.assertLess(summary["total_size_bytes"], 2 * 1024 * 1024)


if __name__ == "__main__":
    unittest.main()
