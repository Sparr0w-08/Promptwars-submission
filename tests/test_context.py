"""Unit tests for Stage 2 geospatial context (flood-edge impassability & WorldPop masking)."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock

import networkx as nx
import numpy as np

from disasterai.context.osm_worldpop import (
    load_population_csv,
    load_worldpop_geotiff,
    mark_flooded_edges_impassable,
)

SAMPLE_AOI = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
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
            "properties": {},
        }
    ],
}

SAMPLE_FLOOD = {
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
            "properties": {"area_m2": 19000000.0, "source": "offline_fallback"},
        }
    ],
}


class TestContextStage2(unittest.TestCase):
    """Tests for flood-edge impassability, WorldPop nodata masking, and Stage 2 CLI."""

    def test_mark_flooded_edges_impassable(self) -> None:
        graph = nx.MultiDiGraph()
        # Edge 1->2 crosses right through the flood polygon (80.23..80.27, 13.03..13.07)
        graph.add_node(1, x=80.21, y=13.05)
        graph.add_node(2, x=80.29, y=13.05)
        # Edge 3->4 is completely outside the flood polygon (y=13.01)
        graph.add_node(3, x=80.21, y=13.01)
        graph.add_node(4, x=80.29, y=13.01)

        graph.add_edge(1, 2, key=0, geometry="LINESTRING (80.21 13.05, 80.29 13.05)")
        graph.add_edge(3, 4, key=0, geometry="LINESTRING (80.21 13.01, 80.29 13.01)")

        updated, count = mark_flooded_edges_impassable(graph, SAMPLE_FLOOD)

        self.assertEqual(count, 1)
        self.assertTrue(updated[1][2][0]["impassable"])
        self.assertFalse(updated[3][4][0]["impassable"])

    def test_worldpop_nodata_masking(self) -> None:
        # 2x3 raster: (-99999 nodata, valid 120.5, NaN, -99999, valid 45.0, out-of-AOI 999.0)
        band_data = np.array(
            [
                [-99999.0, 120.5, np.nan],
                [-99999.0, 45.0, 999.0],
            ],
            dtype=np.float64,
        )
        coord_map = {
            (0, 0): (80.22, 13.02),
            (0, 1): (80.25, 13.05),  # inside AOI, valid
            (0, 2): (80.26, 13.05),  # NaN
            (1, 0): (80.24, 13.04),  # -99999 nodata
            (1, 1): (80.28, 13.08),  # inside AOI, valid
            (1, 2): (80.35, 13.15),  # outside AOI
        }

        mock_src = MagicMock()
        mock_src.nodata = -99999.0
        mock_src.read.return_value = band_data
        mock_src.xy.side_effect = lambda r, c: coord_map[(r, c)]

        mock_ctx = MagicMock()
        mock_ctx.__enter__.return_value = mock_src
        mock_ctx.__exit__.return_value = False

        mock_rio = MagicMock()
        mock_rio.open.return_value = mock_ctx

        with tempfile.TemporaryDirectory() as tmpdir:
            tiff_path = Path(tmpdir) / "worldpop_ind.tif"
            tiff_path.write_bytes(b"mock-tiff")

            aoi_geom = SAMPLE_AOI["features"][0]["geometry"]
            cells = load_worldpop_geotiff(
                tiff_path,
                aoi_geometry=aoi_geom,
                rasterio_module=mock_rio,
            )

        self.assertEqual(len(cells), 2)
        self.assertEqual([c["pop_count"] for c in cells], [120.5, 45.0])

    def test_population_csv_fallback_filters_nodata(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "population_fallback.csv"
            csv_path.write_text(
                "lat,lon,pop_count\n"
                "13.05,80.25,210\n"
                "13.04,80.24,-99999\n"
                "13.15,80.35,500\n",
                encoding="utf-8",
            )
            aoi_geom = SAMPLE_AOI["features"][0]["geometry"]
            cells = load_population_csv(csv_path, aoi_geometry=aoi_geom)

        self.assertEqual(len(cells), 1)
        self.assertEqual(cells[0]["pop_count"], 210.0)

    def test_cli_offline_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            aoi_path = tmp / "aoi.geojson"
            flood_path = tmp / "flood_extent.geojson"
            out_dir = tmp / "out" / "context"

            aoi_path.write_text(json.dumps(SAMPLE_AOI), encoding="utf-8")
            flood_path.write_text(json.dumps(SAMPLE_FLOOD), encoding="utf-8")

            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "disasterai.context.cli",
                    "--aoi",
                    str(aoi_path),
                    "--flood",
                    str(flood_path),
                    "--out-dir",
                    str(out_dir),
                    "--offline",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=proc.stderr)

            graph_path = out_dir / "road_graph.graphml"
            facilities_path = out_dir / "facilities.geojson"
            population_path = out_dir / "population.json"

            self.assertTrue(graph_path.is_file())
            self.assertTrue(facilities_path.is_file())
            self.assertTrue(population_path.is_file())

            loaded_graph = nx.read_graphml(graph_path)
            impassable_edges = [
                (u, v)
                for u, v, data in loaded_graph.edges(data=True)
                if data.get("impassable") in (True, "True", "true")
            ]
            self.assertGreater(len(impassable_edges), 0)

            facilities = json.loads(facilities_path.read_text(encoding="utf-8"))
            self.assertEqual(facilities["type"], "FeatureCollection")
            self.assertGreaterEqual(len(facilities["features"]), 6)


if __name__ == "__main__":
    unittest.main()
