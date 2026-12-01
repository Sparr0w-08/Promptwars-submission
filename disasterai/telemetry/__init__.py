"""UAV telemetry parsing (DJI SRT + NavIC/GPS metadata)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

_SRT_LAT_RE = re.compile(r"\[latitude\s*:\s*([+-]?\d+(?:\.\d+)?)\]")
_SRT_LON_RE = re.compile(r"\[longitude\s*:\s*([+-]?\d+(?:\.\d+)?)\]")
_SRT_ALT_RE = re.compile(r"\[rel_alt\s*:\s*([+-]?\d+(?:\.\d+)?)")
_SRT_YAW_RE = re.compile(r"\[gb_yaw\s*:\s*([+-]?\d+(?:\.\d+)?)\]")
_SRT_PITCH_RE = re.compile(r"\[gb_pitch\s*:\s*([+-]?\d+(?:\.\d+)?)\]")
_SRT_ROLL_RE = re.compile(r"\[gb_roll\s*:\s*([+-]?\d+(?:\.\d+)?)\]")
_SRT_FOCAL_RE = re.compile(r"\[focal_len\s*:\s*([+-]?\d+(?:\.\d+)?)\]")


@dataclass(frozen=True)
class TelemetryFrame:
    """Parsed telemetry for a single UAV video frame."""

    frame_index: int
    timestamp: str
    latitude: float
    longitude: float
    rel_alt_m: float
    gb_yaw_deg: float = 0.0
    gb_pitch_deg: float = -90.0
    gb_roll_deg: float = 0.0
    focal_len_mm: float = 24.0
    gnss_constellation: str = "NavIC+GPS"


def parse_dji_srt(srt_path: str | Path, *, gnss_constellation: str = "NavIC+GPS") -> list[TelemetryFrame]:
    """Parse a DJI `.srt` telemetry file into `TelemetryFrame` records."""
    text = Path(srt_path).read_text(encoding="utf-8")
    blocks = [b.strip() for b in re.split(r"\r?\n\r?\n+", text) if b.strip()]
    frames: list[TelemetryFrame] = []

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if len(lines) < 3:
            continue
        try:
            idx = int(lines[0])
        except ValueError:
            idx = len(frames) + 1
        ts_line = lines[1]
        payload = " ".join(lines[2:])

        lat_m = _SRT_LAT_RE.search(payload)
        lon_m = _SRT_LON_RE.search(payload)
        alt_m = _SRT_ALT_RE.search(payload)
        if not (lat_m and lon_m and alt_m):
            continue

        yaw_m = _SRT_YAW_RE.search(payload)
        pitch_m = _SRT_PITCH_RE.search(payload)
        roll_m = _SRT_ROLL_RE.search(payload)
        focal_m = _SRT_FOCAL_RE.search(payload)

        frames.append(
            TelemetryFrame(
                frame_index=idx,
                timestamp=ts_line.split("-->")[0].strip(),
                latitude=float(lat_m.group(1)),
                longitude=float(lon_m.group(1)),
                rel_alt_m=float(alt_m.group(1)),
                gb_yaw_deg=float(yaw_m.group(1)) if yaw_m else 0.0,
                gb_pitch_deg=float(pitch_m.group(1)) if pitch_m else -90.0,
                gb_roll_deg=float(roll_m.group(1)) if roll_m else 0.0,
                focal_len_mm=float(focal_m.group(1)) if focal_m else 24.0,
                gnss_constellation=gnss_constellation,
            )
        )
    return frames
