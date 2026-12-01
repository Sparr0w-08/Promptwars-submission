"""Unit tests for Stage 6 ONNX Runtime CPU benchmark."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from disasterai.benchmark.onnx_bench import (
    build_parser,
    create_dummy_onnx_model,
    main as bench_main,
    run_onnx_benchmark,
)


def _make_mock_ort() -> MagicMock:
    mock_input = MagicMock()
    mock_input.name = "images"
    mock_input.shape = [1, 3, 640, 640]

    mock_session = MagicMock()
    mock_session.get_inputs.return_value = [mock_input]
    mock_session.run.return_value = [None]

    mock_ort = MagicMock()
    mock_ort.InferenceSession.return_value = mock_session
    return mock_ort


class TestBenchmarkStage6(unittest.TestCase):
    """Tests for ONNX dummy model export, CPU benchmark stats, and CLI."""

    def test_create_dummy_onnx_model(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = create_dummy_onnx_model(Path(tmpdir) / "dummy.onnx", imgsz=64)
            self.assertTrue(model_path.is_file())
            self.assertGreater(model_path.stat().st_size, 0)

    def test_run_onnx_benchmark_with_mock_ort(self) -> None:
        mock_ort = _make_mock_ort()
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "dummy.onnx"
            model_path.write_bytes(b"mock-onnx")

            metrics = run_onnx_benchmark(
                model_path=model_path,
                iters=12,
                warmup=3,
                imgsz=640,
                ort_module=mock_ort,
            )

        mock_ort.InferenceSession.assert_called_once_with(
            str(model_path), providers=["CPUExecutionProvider"]
        )
        session = mock_ort.InferenceSession.return_value
        self.assertEqual(session.run.call_count, 15)  # 3 warmup + 12 iters
        self.assertEqual(metrics["iters"], 12)
        self.assertGreaterEqual(metrics["mean_latency_ms"], 0.0)
        self.assertGreaterEqual(metrics["p95_latency_ms"], 0.0)
        self.assertGreaterEqual(metrics["fps"], 0.0)

    def test_cli_writes_metrics_json(self) -> None:
        parser = build_parser()
        args = parser.parse_args(["--iters", "50"])
        self.assertEqual(args.iters, 50)

        sample_metrics = {
            "model": "dummy_yolo.onnx",
            "provider": "CPUExecutionProvider",
            "imgsz": 640,
            "warmup": 5,
            "iters": 10,
            "mean_latency_ms": 12.5,
            "p95_latency_ms": 15.0,
            "fps": 80.0,
        }
        with tempfile.TemporaryDirectory() as tmpdir:
            out_json = Path(tmpdir) / "bench.json"
            with patch(
                "disasterai.benchmark.onnx_bench.run_onnx_benchmark",
                return_value=sample_metrics,
            ):
                rc = bench_main(["--iters", "10", "--out-json", str(out_json)])
            self.assertEqual(rc, 0)
            self.assertEqual(json.loads(out_json.read_text(encoding="utf-8")), sample_metrics)


if __name__ == "__main__":
    unittest.main()
