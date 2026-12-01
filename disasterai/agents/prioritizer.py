"""Stage 3 Prioritizer: Deterministic weighted priority scoring."""

from __future__ import annotations

from typing import Any

from disasterai.agents.assessor import load_agent_config
from disasterai.schemas import ZoneAssessment


def compute_priority_scores(
    zones: list[ZoneAssessment],
    zone_metrics: dict[str, dict[str, Any]],
    *,
    config: dict[str, Any] | None = None,
) -> list[ZoneAssessment]:
    """Compute `priority = w1*people + w2*pop + w3*flood_frac + w4*facilities - w5*accessibility`."""
    cfg = config or load_agent_config()
    weights = cfg.get("priority_weights", {})
    w1 = float(weights.get("w1_people_detected", 12.0))
    w2 = float(weights.get("w2_population_at_risk", 0.05))
    w3 = float(weights.get("w3_flood_fraction", 35.0))
    w4 = float(weights.get("w4_vulnerable_facilities", 10.0))
    w5 = float(weights.get("w5_accessibility", 8.0))

    access_map = {
        "accessible": 1.0,
        "partially_blocked": 0.5,
        "blocked": 0.0,
        "unknown": 0.5,
    }

    scored: list[ZoneAssessment] = []
    for zone in zones:
        metrics = zone_metrics.get(zone.zone_id, {})
        people = float(metrics.get("people_detected", zone.detected_people))
        pop_risk = float(metrics.get("population_at_risk", zone.affected_population))
        flood_frac = float(metrics.get("flood_fraction", zone.flood_coverage_pct / 100.0))
        vuln_fac = float(metrics.get("vulnerable_facilities", len(zone.critical_facilities)))
        accessibility = float(metrics.get("accessibility_score", access_map.get(zone.road_accessibility, 0.5)))

        raw_priority = (
            w1 * people
            + w2 * pop_risk
            + w3 * flood_frac
            + w4 * vuln_fac
            - w5 * accessibility
        )
        bounded_priority = round(max(0.0, min(100.0, raw_priority)), 2)

        metrics["raw_priority_score"] = round(raw_priority, 4)
        metrics["priority_score"] = bounded_priority
        metrics["accessibility_score"] = accessibility

        scored.append(zone.model_copy(update={"priority_score": bounded_priority}))

    scored.sort(key=lambda z: (-z.priority_score, z.zone_id))
    return scored
