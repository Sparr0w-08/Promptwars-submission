"""Stage 3 LangGraph workflow orchestrating assessor, prioritizer, logistics, and explainer."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any, TypedDict

import networkx as nx

from disasterai.agents.assessor import IST_TZ, assess_zones, load_agent_config
from disasterai.agents.explainer import generate_explanations
from disasterai.agents.logistics import route_and_allocate
from disasterai.agents.prioritizer import compute_priority_scores
from disasterai.schemas import (
    RecommendationsReport,
    ResourcePool,
    ZoneAssessment,
    ZoneRecommendation,
)


class AgentPipelineState(TypedDict, total=False):
    """State passed across LangGraph nodes."""

    detections_geojson: dict[str, Any]
    flood_geojson: dict[str, Any]
    facilities_geojson: dict[str, Any]
    population_cells: list[dict[str, Any]]
    road_graph: Any
    raw_resources: Any
    config: dict[str, Any]
    h3_module: Any
    genai_client: Any
    zones: list[ZoneAssessment]
    zone_metrics: dict[str, dict[str, Any]]
    resource_pools: list[ResourcePool]
    recommendations: list[ZoneRecommendation]
    unmet_needs: list[str]
    report: RecommendationsReport


def _assessor_node(state: AgentPipelineState) -> AgentPipelineState:
    zones, zone_metrics = assess_zones(
        state["detections_geojson"],
        state["flood_geojson"],
        state["facilities_geojson"],
        state["population_cells"],
        config=state.get("config"),
        h3_module=state.get("h3_module"),
    )
    return {**state, "zones": zones, "zone_metrics": zone_metrics}


def _prioritizer_node(state: AgentPipelineState) -> AgentPipelineState:
    scored = compute_priority_scores(
        state.get("zones", []),
        state.get("zone_metrics", {}),
        config=state.get("config"),
    )
    return {**state, "zones": scored}


def _logistics_node(state: AgentPipelineState) -> AgentPipelineState:
    zones, pools, recs, unmet = route_and_allocate(
        state.get("zones", []),
        state.get("zone_metrics", {}),
        state["road_graph"],
        state["facilities_geojson"],
        state["raw_resources"],
        config=state.get("config"),
    )
    return {
        **state,
        "zones": zones,
        "resource_pools": pools,
        "recommendations": recs,
        "unmet_needs": unmet,
    }


def _explainer_node(state: AgentPipelineState) -> AgentPipelineState:
    explained = generate_explanations(
        state.get("zones", []),
        state.get("zone_metrics", {}),
        state.get("recommendations", []),
        config=state.get("config"),
        genai_client=state.get("genai_client"),
    )
    return {**state, "recommendations": explained}


class _SequentialGraphFallback:
    """Drop-in runner when `langgraph` is not installed in the environment."""

    def invoke(self, state: AgentPipelineState) -> AgentPipelineState:
        for fn in (_assessor_node, _prioritizer_node, _logistics_node, _explainer_node):
            state = fn(state)
        return state


def build_agent_graph() -> Any:
    """Compile the Stage 3 LangGraph StateGraph (with sequential fallback if absent)."""
    try:
        from langgraph.graph import END, StateGraph  # type: ignore[import-not-found]
    except ImportError:
        return _SequentialGraphFallback()

    graph = StateGraph(AgentPipelineState)
    graph.add_node("assessor", _assessor_node)
    graph.add_node("prioritizer", _prioritizer_node)
    graph.add_node("logistics", _logistics_node)
    graph.add_node("explainer", _explainer_node)
    graph.set_entry_point("assessor")
    graph.add_edge("assessor", "prioritizer")
    graph.add_edge("prioritizer", "logistics")
    graph.add_edge("logistics", "explainer")
    graph.add_edge("explainer", END)
    return graph.compile()


def _render_markdown_report(
    report: RecommendationsReport,
    zone_metrics: dict[str, dict[str, Any]],
) -> str:
    """Render a human-readable Markdown brief for NDMA/TNSDMA/NDRF commanders."""
    lines = [
        f"# DisasterAI Emergency Response Recommendations ({report.report_id})",
        "",
        f"- **Generated (IST):** {report.metadata.get('generated_at_ist', '')}",
        f"- **Total Flood Area:** {report.total_flood_area_m2:,.2f} m^2",
        f"- **Zones Assessed:** {len(report.zones_assessed)}",
        f"- **Recommendations:** {len(report.recommendations)}",
        "",
        "## Prioritized Zone Recommendations",
        "",
    ]
    for rec in report.recommendations:
        metrics = zone_metrics.get(rec.zone_id, {})
        lines.extend(
            [
                f"### Rank {rec.priority_rank}: `{rec.zone_id}` ({rec.urgency.upper()})",
                f"- **Access Mode:** `{metrics.get('access_mode', 'unknown')}` "
                f"(reachable_by_road={metrics.get('reachable_by_road', False)})",
                f"- **Allocated Resources:** {json.dumps(rec.allocated_resources)}",
                f"- **Rationale:** {rec.rationale}",
                "",
            ]
        )
    if report.unmet_needs:
        lines.append("## Unmet Resource Needs")
        lines.extend(f"- {need}" for need in report.unmet_needs)
        lines.append("")
    return "\n".join(lines)


def run_stage3_pipeline(
    detections_path: str | Path,
    flood_path: str | Path,
    context_dir: str | Path,
    resources_path: str | Path,
    out_dir: str | Path,
    *,
    config_path: str | Path | None = None,
    h3_module: Any | None = None,
    genai_client: Any | None = None,
) -> RecommendationsReport:
    """Load Stage 1/2/UAV inputs, run the Stage 3 agent graph, and write JSON + Markdown outputs."""
    cfg = load_agent_config(config_path)
    ctx = Path(context_dir)

    detections_geojson = json.loads(Path(detections_path).read_text(encoding="utf-8"))
    flood_geojson = json.loads(Path(flood_path).read_text(encoding="utf-8"))
    facilities_geojson = json.loads((ctx / "facilities.geojson").read_text(encoding="utf-8"))
    population_cells = json.loads((ctx / "population.json").read_text(encoding="utf-8"))
    road_graph = nx.read_graphml(ctx / "road_graph.graphml")
    raw_resources = json.loads(Path(resources_path).read_text(encoding="utf-8"))

    graph = build_agent_graph()
    final_state = graph.invoke(
        {
            "detections_geojson": detections_geojson,
            "flood_geojson": flood_geojson,
            "facilities_geojson": facilities_geojson,
            "population_cells": population_cells,
            "road_graph": road_graph,
            "raw_resources": raw_resources,
            "config": cfg,
            "h3_module": h3_module,
            "genai_client": genai_client,
        }
    )

    total_flood_area = sum(
        float((feat.get("properties") or {}).get("area_m2", 0.0))
        for feat in flood_geojson.get("features", [])
    )
    now_ist = datetime.now(IST_TZ)
    zones = final_state.get("zones", [])
    recs = final_state.get("recommendations", [])
    zone_metrics = final_state.get("zone_metrics", {})

    report = RecommendationsReport(
        report_id=f"RPT-{now_ist.strftime('%Y%m%d-%H%M%S')}",
        generated_at=now_ist,
        aoi_name=cfg.get("region", {}).get("country", "India"),
        total_flood_area_m2=round(total_flood_area, 2),
        zones_assessed=zones,
        available_resources=final_state.get("resource_pools", []),
        recommendations=recs,
        unmet_needs=final_state.get("unmet_needs", []),
        summary=f"Assessed {len(zones)} H3 res-9 zone(s) and generated {len(recs)} prioritized response plan(s).",
        metadata={
            "generated_at_ist": now_ist.isoformat(),
            "timezone": cfg.get("region", {}).get("timezone_label", "IST"),
            "zone_metrics": zone_metrics,
        },
    )

    output_dir = Path(out_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "recommendations.json").write_text(
        report.model_dump_json(indent=2), encoding="utf-8"
    )
    (output_dir / "recommendations.md").write_text(
        _render_markdown_report(report, zone_metrics), encoding="utf-8"
    )
    return report
