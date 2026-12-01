"""Pinhole camera ray-plane georeferencing for UAV detections."""

from __future__ import annotations

import math

from disasterai.telemetry import TelemetryFrame

_EARTH_RADIUS_M = 6_378_137.0


def georeference_pixel(
    frame: TelemetryFrame,
    u_px: float,
    v_px: float,
    *,
    image_width: int = 640,
    image_height: int = 360,
    sensor_width_mm: float = 13.2,
) -> tuple[float, float]:
    """Project image pixel (u_px, v_px) onto flat ground plane, returning (lon, lat)."""
    fx_px = (frame.focal_len_mm / sensor_width_mm) * float(image_width)
    fy_px = fx_px
    cx = image_width / 2.0
    cy = image_height / 2.0

    # Normalized camera ray offsets (nadir-oriented approximation with yaw rotation)
    dx_cam = (u_px - cx) / max(fx_px, 1.0)
    dy_cam = -(v_px - cy) / max(fy_px, 1.0)

    pitch_rad = math.radians(max(-89.9, min(-15.0, frame.gb_pitch_deg)))
    slant_factor = 1.0 / abs(math.sin(pitch_rad))

    east_cam = dx_cam * frame.rel_alt_m * slant_factor
    north_cam = dy_cam * frame.rel_alt_m * slant_factor

    yaw_rad = math.radians(frame.gb_yaw_deg)
    east_m = east_cam * math.cos(yaw_rad) - north_cam * math.sin(yaw_rad)
    north_m = east_cam * math.sin(yaw_rad) + north_cam * math.cos(yaw_rad)

    d_lat = math.degrees(north_m / _EARTH_RADIUS_M)
    d_lon = math.degrees(east_m / (_EARTH_RADIUS_M * math.cos(math.radians(frame.latitude))))
    return frame.longitude + d_lon, frame.latitude + d_lat
