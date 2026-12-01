"""Unit tests for Stage 1 satellite flood detection and inter-stage schemas."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock

from disasterai.satellite.cli import main as cli_main
from disasterai.satellite.gee_flood import (
    detect_flood_gee,
    detect_flood_offline,
    polygon_area_m2,
)
from disasterai.schemas import (
    FloodExtentCollection,
    FloodFeature,
    FloodFeatureProperties,
    RecommendationsReport,
    ResourcePool,
    ZoneAssessment,
    ZoneRecommendation,
)

SAMPLE_AOI_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {"name": "test-aoi"},
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [
                        [80.20, 13.00],
                        [80.30, 13.00],
                        [80.30, 13.10],
                        [80.20, 13.10],
                        [80.20, 13.00],
                    ]
                ],
            },
        }
    ],
}


def _make_mock_ee(vectors_result: dict) -> tuple[MagicMock, list[str]]:
    """Build a lightweight mock of the `ee` module recording dataset IDs."""
    accessed_datasets: list[str] = []

    class _ChainableImage:
        def select(self, *_args, **_kwargs):
            return self

        def clip(self, *_args, **_kwargs):
            return self

        def focal_mean(self, *_args, **_kwargs):
            return self

        def subtract(self, *_args, **_kwargs):
            return self

        def lt(self, *_args, **_kwargs):
            return self

        def gt(self, *_args, **_kwargs):
            return self

        def lte(self, *_args, **_kwargs):
            return self

        def unmask(self, *_args, **_kwargs):
            return self

        def normalizedDifference(self, *_args, **_kwargs):
            return self

        def Or(self, *_args, **_kwargs):
            return self

        def updateMask(self, *_args, **_kwargs):
            return self

        def selfMask(self):
            return self

        def reduceToVectors(self, **_kwargs):
            fc = MagicMock()
            fc.getInfo.return_value = vectors_result
            return fc

    class _ChainableCollection:
        def filterBounds(self, *_args, **_kwargs):
            return self

        def filterDate(self, *_args, **_kwargs):
            return self

        def filter(self, *_args, **_kwargs):
            return self

        def select(self, *_args, **_kwargs):
            return self

        def median(self):
            return _ChainableImage()

    ee_mock = MagicMock()
    ee_mock.Geometry.side_effect = lambda geom: {"mock_geom": geom}
    ee_mock.ImageCollection.side_effect = lambda dataset_id: (
        accessed_datasets.append(dataset_id) or _ChainableCollection()
    )
    ee_mock.Image.side_effect = lambda dataset_id: (
        accessed_datasets.append(dataset_id) or _ChainableImage()
    )
    ee_mock.Terrain.slope.return_value = _ChainableImage()
    return ee_mock, accessed_datasets


class TestSchemas(unittest.TestCase):
    """Verify Pydantic v2 inter-stage contracts."""

    def test_schema_models_roundtrip(self) -> None:
        flood = FloodFeature(
            id="f1",
            geometry={
                "type": "Polygon",
                "coordinates": [[[80.22, 13.02], [80.24, 13.02], [80.24, 13.04], [80.22, 13.02]]],
            },
            properties=FloodFeatureProperties(area_m2=125000.0, source="s1_sar"),
        )
        self.assertEqual(flood.area_m2, 125000.0)
        self.assertEqual(flood.source, "s1_sar")

        zone = ZoneAssessment(
            zone_id="Z-01",
            name="Adyar Basin",
            centroid=(80.25, 13.01),
            flood_area_m2=125000.0,
            flood_coverage_pct=42.5,
            damage_severity="high",
            damage_score=0.82,
            affected_population=1200,
            affected_buildings=45,
            detected_people=14,
            detected_vehicles=6,
            critical_facilities=["Govt Hospital"],
            road_accessibility="partially_blocked",
            accessible_routes=["NH-48 North"],
            priority_score=88.0,
        )
        pool = ResourcePool(
            pool_id="P-01",
            name="Chennai Central Hub",
            location=(80.27, 13.08),
            rescue_teams=4,
            boats=6,
            medical_kits=200,
        )
        rec = ZoneRecommendation(
            zone_id="Z-01",
            priority_rank=1,
            urgency="critical",
            recommended_actions=["Deploy 2 rescue boats via NH-48 North"],
            allocated_resources={"rescue_teams": 2, "boats": 3},
            source_pool_id="P-01",
            recommended_route=["NH-48 North"],
            estimated_eta_minutes=18.0,
            rationale="High flood coverage near critical hospital with partial road access.",
        )
        report = RecommendationsReport(
            report_id="RPT-001",
            aoi_name="Chennai South",
            total_flood_area_m2=125000.0,
            zones_assessed=[zone],
            available_resources=[pool],
            recommendations=[rec],
            summary="Prioritized Z-01 for immediate boat rescue.",
        )
        parsed = RecommendationsReport.model_validate_json(report.model_dump_json())
        self.assertEqual(parsed.report_id, "RPT-001")
        self.assertEqual(parsed.recommendations[0].priority_rank, 1)


class TestSatelliteStage1(unittest.TestCase):
    """Verify GEE (mocked), offline fallback, and CLI for Stage 1."""

    def test_gee_mocked_s1_only(self) -> None:
        vectors = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": "gee_0",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [80.22, 13.02],
                                [80.25, 13.02],
                                [80.25, 13.05],
                                [80.22, 13.05],
                                [80.22, 13.02],
                            ]
                        ],
                    },
                    "properties": {},
                }
            ],
        }
        ee_mock, datasets = _make_mock_ee(vectors)
        aoi_geom = SAMPLE_AOI_GEOJSON["features"][0]["geometry"]

        result = detect_flood_gee(
            aoi_geom,
            ("2023-11-01", "2023-11-15"),
            ("2023-12-04", "2023-12-10"),
            use_s2_ndwi=False,
            ee_module=ee_mock,
        )

        self.assertIn("COPERNICUS/S1_GRD", datasets)
        self.assertIn("JRC/GSW1_4/GlobalSurfaceWater", datasets)
        self.assertIn("USGS/SRTMGL1_003", datasets)
        self.assertNotIn("COPERNICUS/S2_SR_HARMONIZED", datasets)
        self.assertEqual(len(result.features), 1)
        self.assertEqual(result.features[0].source, "s1_sar")
        self.assertGreater(result.features[0].area_m2, 0.0)

    def test_gee_mocked_with_s2_ndwi(self) -> None:
        vectors = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [80.21, 13.01],
                                [80.23, 13.01],
                                [80.23, 13.03],
                                [80.21, 13.03],
                                [80.21, 13.01],
                            ]
                        ],
                    },
                    "properties": {"area_m2": 4800000.0},
                }
            ],
        }
        ee_mock, datasets = _make_mock_ee(vectors)
        aoi_geom = SAMPLE_AOI_GEOJSON["features"][0]["geometry"]

        result = detect_flood_gee(
            aoi_geom,
            ("2023-11-01", "2023-11-15"),
            ("2023-12-04", "2023-12-10"),
            use_s2_ndwi=True,
            ee_module=ee_mock,
        )

        self.assertIn("COPERNICUS/S2_SR_HARMONIZED", datasets)
        self.assertEqual(result.features[0].source, "s1_sar+s2_ndwi")
        self.assertEqual(result.features[0].area_m2, 4800000.0)

    def test_offline_fallback_clips_to_aoi(self) -> None:
        aoi_geom = SAMPLE_AOI_GEOJSON["features"][0]["geometry"]
        aoi_area = polygon_area_m2(aoi_geom)

        oversized_fallback = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [80.10, 12.90],
                                [80.40, 12.90],
                                [80.40, 13.20],
                                [80.10, 13.20],
                                [80.10, 12.90],
                            ]
                        ],
                    },
                    "properties": {},
                }
            ],
        }

        with tempfile.TemporaryDirectory() as tmpdir:
            fb_path = Path(tmpdir) / "fallback.geojson"
            fb_path.write_text(json.dumps(oversized_fallback), encoding="utf-8")

            result = detect_flood_offline(
                aoi_geom,
                ("2023-11-01", "2023-11-15"),
                ("2023-12-04", "2023-12-10"),
                fallback_geojson=fb_path,
            )

        self.assertEqual(len(result.features), 1)
        self.assertEqual(result.features[0].source, "offline_fallback")
        self.assertAlmostEqual(result.features[0].area_m2, aoi_area, delta=aoi_area * 0.01)

    def test_cli_offline_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            aoi_path = tmp / "aoi.geojson"
            out_path = tmp / "out" / "flood_extent.geojson"
            aoi_path.write_text(json.dumps(SAMPLE_AOI_GEOJSON), encoding="utf-8")

            rc = cli_main(
                [
                    "--aoi",
                    str(aoi_path),
                    "--before",
                    "2023-11-01,2023-11-15",
                    "--after",
                    "2023-12-04,2023-12-10",
                    "--out",
                    str(out_path),
                    "--offline",
                ]
            )
            self.assertEqual(rc, 0)
            self.assertTrue(out_path.is_file())

            collection = FloodExtentCollection.model_validate_json(
                out_path.read_text(encoding="utf-8")
            )
            self.assertEqual(len(collection.features), 1)
            self.assertEqual(collection.features[0].source, "offline_fallback")
            self.assertGreater(collection.features[0].area_m2, 0.0)

            # Also verify module invocation via `python -m disasterai.satellite.cli`
            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "disasterai.satellite.cli",
                    "--aoi",
                    str(aoi_path),
                    "--before",
                    "2023-11-01,2023-11-15",
                    "--after",
                    "2023-12-04,2023-12-10",
                    "--out",
                    str(out_path),
                    "--offline",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=proc.stderr)


if __name__ == "__main__":
    unittest.main()
