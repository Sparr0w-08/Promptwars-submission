"""Unit tests for Stage 3 Agentic AI decision support (mocked Gemini + deterministic math)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import networkx as nx

from disasterai.agents.assessor import assess_zones, select_india_utm_epsg
from disasterai.agents.explainer import generate_explanations
from disasterai.agents.graph import run_stage3_pipeline
from disasterai.agents.logistics import route_and_allocate
from disasterai.agents.prioritizer import compute_priority_scores
from disasterai.schemas import RecommendationsReport

FLOOD_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [
                        [80.23, 13.03],
                        [80.27, 13.03],
                        [80.27, 13.07],
                        [80.23, 13.07],
                        [80.23, 13.03],
                    ]
                ],
            },
            "properties": {"area_m2": 1500000.0, "source": "s1_sar"},
        }
    ],
}

DETECTIONS_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.25, 13.05]},
            "properties": {"object_class": "person", "gnss_constellation": "NavIC+GPS"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.2501, 13.0501]},
            "properties": {"object_class": "person", "gnss_constellation": "NavIC+GPS"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.2502, 13.0502]},
            "properties": {"object_class": "flooded_building", "gnss_constellation": "NavIC+GPS"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.21, 13.01]},
            "properties": {"object_class": "vehicle", "gnss_constellation": "GPS"},
        },
    ],
}

FACILITIES_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.21, 13.01]},
            "properties": {"name": "Chennai Govt Hospital", "facility_type": "hospital"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [80.248, 13.048]},
            "properties": {"name": "Adyar Relief Shelter", "facility_type": "shelter"},
        },
    ],
}

POPULATION_CELLS = [
    {"lat": 13.05, "lon": 80.25, "pop_count": 400.0},
    {"lat": 13.01, "lon": 80.21, "pop_count": 100.0},
]

RESOURCES_DATA = {
    "pool_id": "NDRF-TN-01",
    "name": "Chennai NDRF/SDRF Staging Base",
    "location": [80.21, 13.01],
    "boats": 2,
    "ambulances": 2,
    "ndrf_teams": 2,
}


def _build_road_graph() -> nx.MultiDiGraph:
    g = nx.MultiDiGraph()
    # Node 1: near hospital & dry zone (80.21, 13.01)
    # Node 2: intermediate dry node (80.22, 13.02)
    # Node 3: flooded zone (80.25, 13.05) - only connected via impassable edge!
    g.add_node(1, x=80.21, y=13.01)
    g.add_node(2, x=80.22, y=13.02)
    g.add_node(3, x=80.25, y=13.05)
    g.add_edge(1, 2, key=0, length=1200.0, impassable=False)
    g.add_edge(2, 1, key=0, length=1200.0, impassable=False)
    g.add_edge(2, 3, key=0, length=4000.0, impassable=True)
    return g


class TestAgentsStage3(unittest.TestCase):
    """Tests for Stage 3 assessor, prioritizer, logistics, explainer, and CLI."""

    def test_assessor_and_prioritizer_deterministic(self) -> None:
        self.assertEqual(select_india_utm_epsg(80.25), "EPSG:32644")
        zones, metrics = assess_zones(
            DETECTIONS_GEOJSON,
            FLOOD_GEOJSON,
            FACILITIES_GEOJSON,
            POPULATION_CELLS,
        )
        self.assertEqual(len(zones), 2)
        scored = compute_priority_scores(zones, metrics)
        # Zone with 2 people + 400 pop + flood_fraction=1.0 must rank first
        top = scored[0]
        self.assertEqual(top.detected_people, 2)
        self.assertEqual(top.affected_buildings, 1)
        self.assertIn("gnss_constellation=NavIC+GPS", top.evidence)
        self.assertGreater(scored[0].priority_score, scored[1].priority_score)

    def test_logistics_impassable_disconnects_and_allocates_greedily(self) -> None:
        zones, metrics = assess_zones(
            DETECTIONS_GEOJSON,
            FLOOD_GEOJSON,
            FACILITIES_GEOJSON,
            POPULATION_CELLS,
        )
        scored = compute_priority_scores(zones, metrics)
        graph = _build_road_graph()

        # Remove shelter inside flooded node 3 so only hospital at node 1 is an origin
        hospital_only = {
            "type": "FeatureCollection",
            "features": [FACILITIES_GEOJSON["features"][0]],
        }
        updated, pools, recs, _unmet = route_and_allocate(
            scored, metrics, graph, hospital_only, RESOURCES_DATA
        )

        self.assertEqual(len(pools), 1)
        top_zone_id = updated[0].zone_id
        self.assertFalse(metrics[top_zone_id]["reachable_by_road"])
        self.assertEqual(metrics[top_zone_id]["access_mode"], "boat_or_air")
        self.assertEqual(recs[0].allocated_resources.get("boats"), 2)

    def test_explainer_mocked_gemini_and_fallback(self) -> None:
        zones, metrics = assess_zones(
            DETECTIONS_GEOJSON,
            FLOOD_GEOJSON,
            FACILITIES_GEOJSON,
            POPULATION_CELLS,
        )
        scored = compute_priority_scores(zones, metrics)
        updated, _pools, recs, _unmet = route_and_allocate(
            scored, metrics, _build_road_graph(), FACILITIES_GEOJSON, RESOURCES_DATA
        )

        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = MagicMock(
            text="NDMA/TNSDMA should prioritize this zone with 2 boats for 2 detected persons."
        )
        explained = generate_explanations(updated, metrics, recs, genai_client=mock_client)
        self.assertEqual(mock_client.models.generate_content.call_count, len(recs))
        self.assertIn("NDMA/TNSDMA", explained[0].rationale)

        # Fallback when GEMINI_API_KEY is unset
        with patch.dict(os.environ, {}, clear=True):
            fallback_explained = generate_explanations(updated, metrics, recs)
        self.assertIn("NDMA/TNSDMA/NDRF", fallback_explained[0].rationale)

    def test_stage3_pipeline_and_cli(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            det_path = tmp / "detections.geojson"
            flood_path = tmp / "flood_extent.geojson"
            ctx_dir = tmp / "context"
            res_path = tmp / "resources.json"
            out_dir = tmp / "out"
            ctx_dir.mkdir()

            det_path.write_text(json.dumps(DETECTIONS_GEOJSON), encoding="utf-8")
            flood_path.write_text(json.dumps(FLOOD_GEOJSON), encoding="utf-8")
            (ctx_dir / "facilities.geojson").write_text(
                json.dumps(FACILITIES_GEOJSON), encoding="utf-8"
            )
            (ctx_dir / "population.json").write_text(
                json.dumps(POPULATION_CELLS), encoding="utf-8"
            )
            nx.write_graphml(_build_road_graph(), ctx_dir / "road_graph.graphml")
            res_path.write_text(json.dumps(RESOURCES_DATA), encoding="utf-8")

            report = run_stage3_pipeline(
                det_path, flood_path, ctx_dir, res_path, out_dir
            )
            self.assertGreaterEqual(len(report.recommendations), 1)

            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "disasterai.agents.cli",
                    "--detections",
                    str(det_path),
                    "--flood",
                    str(flood_path),
                    "--context",
                    str(ctx_dir),
                    "--resources",
                    str(res_path),
                    "--out-dir",
                    str(out_dir),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=proc.stderr)

            rec_json = out_dir / "recommendations.json"
            rec_md = out_dir / "recommendations.md"
            self.assertTrue(rec_json.is_file())
            self.assertTrue(rec_md.is_file())
            parsed = RecommendationsReport.model_validate_json(
                rec_json.read_text(encoding="utf-8")
            )
            self.assertEqual(len(parsed.recommendations), 2)


if __name__ == "__main__":
    unittest.main()
