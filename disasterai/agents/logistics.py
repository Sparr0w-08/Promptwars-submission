"""Stage 3 Logistics: Flood-aware NetworkX routing and greedy NDRF/SDRF resource allocation."""

from __future__ import annotations

from typing import Any

import networkx as nx

from disasterai.agents.assessor import haversine_m, load_agent_config
from disasterai.schemas import ResourcePool, ZoneAssessment, ZoneRecommendation


def _is_impassable(data: dict[str, Any]) -> bool:
    val = data.get("impassable", False)
    if isinstance(val, bool):
        return val
    return str(val).strip().lower() in {"true", "1", "yes"}


def build_passable_graph(graph: nx.Graph) -> nx.DiGraph:
    """Create a directed graph view/copy excluding any edge marked `impassable=True`."""
    passable = nx.DiGraph()
    for node_id, attrs in graph.nodes(data=True):
        passable.add_node(node_id, **attrs)

    is_multi = graph.is_multigraph()
    edge_iter = graph.edges(keys=True, data=True) if is_multi else graph.edges(data=True)
    for edge in edge_iter:
        u, v, data = (edge[0], edge[1], edge[3]) if is_multi else (edge[0], edge[1], edge[2])
        if _is_impassable(data):
            continue
        length = float(data.get("length", 500.0))
        if passable.has_edge(u, v) and passable[u][v].get("length", float("inf")) <= length:
            continue
        passable.add_edge(u, v, length=length)
    return passable


def _nearest_graph_node(graph: nx.Graph, lon: float, lat: float) -> Any | None:
    """Find the graph node closest to (lon, lat)."""
    best_node = None
    best_dist = float("inf")
    for node_id, attrs in graph.nodes(data=True):
        if "x" not in attrs or "y" not in attrs:
            continue
        dist = haversine_m(lon, lat, float(attrs["x"]), float(attrs["y"]))
        if dist < best_dist:
            best_dist = dist
            best_node = node_id
    return best_node


def parse_resource_pools(raw_resources: Any) -> list[ResourcePool]:
    """Normalize `resources.json` (dict or list) into `ResourcePool` models."""
    if isinstance(raw_resources, list):
        items = raw_resources
    elif isinstance(raw_resources, dict):
        if "pools" in raw_resources and isinstance(raw_resources["pools"], list):
            items = raw_resources["pools"]
        else:
            items = [raw_resources]
    else:
        items = []

    pools: list[ResourcePool] = []
    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        teams = int(item.get("rescue_teams", item.get("teams", item.get("ndrf_teams", 0))))
        equipment = dict(item.get("equipment") or {})
        if "ndrf_teams" in item:
            equipment.setdefault("ndrf_teams", int(item["ndrf_teams"]))
        if "sdrf_teams" in item:
            equipment.setdefault("sdrf_teams", int(item["sdrf_teams"]))
        pools.append(
            ResourcePool(
                pool_id=str(item.get("pool_id") or f"POOL-{idx + 1}"),
                name=str(item.get("name") or f"NDRF/SDRF Staging Hub {idx + 1}"),
                location=tuple(item["location"]) if item.get("location") else None,
                rescue_teams=teams,
                medical_teams=int(item.get("medical_teams", 0)),
                boats=int(item.get("boats", 0)),
                ambulances=int(item.get("ambulances", 0)),
                drones=int(item.get("drones", 0)),
                food_kits=int(item.get("food_kits", 0)),
                water_liters=float(item.get("water_liters", 0.0)),
                medical_kits=int(item.get("medical_kits", 0)),
                equipment=equipment,
                status=item.get("status", "available"),
            )
        )
    return pools


def route_and_allocate(
    zones: list[ZoneAssessment],
    zone_metrics: dict[str, dict[str, Any]],
    road_graph: nx.Graph,
    facilities_geojson: dict[str, Any],
    raw_resources: Any,
    *,
    config: dict[str, Any] | None = None,
) -> tuple[list[ZoneAssessment], list[ResourcePool], list[ZoneRecommendation], list[str]]:
    """Compute flood-masked shortest paths and greedily assign resources by descending priority."""
    cfg = config or load_agent_config()
    passable_graph = build_passable_graph(road_graph)

    # Identify hospital / shelter origin nodes
    origins: list[tuple[str, Any, float, float]] = []
    for feat in facilities_geojson.get("features", []):
        props = feat.get("properties") or {}
        ftype = str(props.get("facility_type") or props.get("amenity") or "").lower()
        if ftype not in {"hospital", "shelter"}:
            continue
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates")
        if geom.get("type") == "Point" and isinstance(coords, list) and len(coords) >= 2:
            flon, flat = float(coords[0]), float(coords[1])
            node_id = _nearest_graph_node(passable_graph, flon, flat)
            if node_id is not None:
                origins.append((str(props.get("name") or ftype), node_id, flon, flat))

    pools = parse_resource_pools(raw_resources)
    remaining_boats = sum(p.boats for p in pools)
    remaining_ambulances = sum(p.ambulances for p in pools)
    remaining_teams = sum(p.rescue_teams for p in pools)

    alloc_cfg = cfg.get("resources", {}).get("per_zone_allocation", {})
    boats_disconn = int(alloc_cfg.get("boats_when_disconnected", 2))
    boats_flooded = int(alloc_cfg.get("boats_when_flooded", 1))
    amb_high = int(alloc_cfg.get("ambulances_per_high_zone", 1))
    teams_crit = int(alloc_cfg.get("ndrf_teams_per_critical_zone", 1))

    updated_zones: list[ZoneAssessment] = []
    recommendations: list[ZoneRecommendation] = []
    unmet_needs: list[str] = []

    for rank, zone in enumerate(zones, start=1):
        metrics = zone_metrics.setdefault(zone.zone_id, {})
        cx, cy = zone.centroid or (0.0, 0.0)
        target_node = _nearest_graph_node(passable_graph, cx, cy)

        best_path: list[Any] | None = None
        best_length_m = float("inf")
        best_origin_name: str | None = None

        if target_node is not None:
            for origin_name, origin_node, _, _ in origins:
                try:
                    length = nx.shortest_path_length(
                        passable_graph, origin_node, target_node, weight="length"
                    )
                    if length < best_length_m:
                        best_length_m = float(length)
                        best_path = nx.shortest_path(
                            passable_graph, origin_node, target_node, weight="length"
                        )
                        best_origin_name = origin_name
                except (nx.NetworkXNoPath, nx.NodeNotFound):
                    continue

        reachable_by_road = best_path is not None
        access_mode = "road" if reachable_by_road else "boat_or_air"
        metrics["reachable_by_road"] = reachable_by_road
        metrics["access_mode"] = access_mode
        metrics["accessibility_score"] = 1.0 if reachable_by_road else 0.0

        route_labels: list[str] = []
        eta_min: float | None = None
        if reachable_by_road and best_path is not None:
            route_labels = [f"{best_origin_name} -> " + " -> ".join(str(n) for n in best_path)]
            # Assume 25 km/h average emergency vehicle speed on passable flood-adjacent roads
            eta_min = round((best_length_m / 1000.0) / 25.0 * 60.0, 1)

        # Greedy resource allocation in descending priority order
        need_boats = boats_disconn if not reachable_by_road else (
            boats_flooded if zone.flood_coverage_pct >= 25.0 else 0
        )
        need_ambulances = amb_high if (reachable_by_road and zone.detected_people > 0) else 0
        need_teams = teams_crit if (zone.priority_score >= 20.0 or zone.detected_people > 0) else 0

        alloc_boats = min(need_boats, remaining_boats)
        remaining_boats -= alloc_boats
        if alloc_boats < need_boats:
            unmet_needs.append(f"{zone.zone_id}: short {need_boats - alloc_boats} boat(s)")

        alloc_ambulances = min(need_ambulances, remaining_ambulances)
        remaining_ambulances -= alloc_ambulances
        if alloc_ambulances < need_ambulances:
            unmet_needs.append(
                f"{zone.zone_id}: short {need_ambulances - alloc_ambulances} ambulance(s)"
            )

        alloc_teams = min(need_teams, remaining_teams)
        remaining_teams -= alloc_teams
        if alloc_teams < need_teams:
            unmet_needs.append(f"{zone.zone_id}: short {need_teams - alloc_teams} NDRF/SDRF team(s)")

        allocated: dict[str, int | float] = {}
        if alloc_boats > 0:
            allocated["boats"] = alloc_boats
        if alloc_ambulances > 0:
            allocated["ambulances"] = alloc_ambulances
        if alloc_teams > 0:
            allocated["teams"] = alloc_teams

        metrics["allocated_resources"] = dict(allocated)
        metrics["route_distance_m"] = round(best_length_m, 1) if reachable_by_road else None
        metrics["estimated_eta_minutes"] = eta_min

        urgency_map = {
            "critical": "critical",
            "high": "high",
            "moderate": "medium",
            "low": "low",
            "none": "low",
        }
        urgency = urgency_map.get(zone.damage_severity, "medium")

        actions: list[str] = []
        if not reachable_by_road:
            actions.append(f"Deploy boat/air rescue ({access_mode}); road access blocked by flooding.")
        else:
            actions.append(f"Dispatch ground convoy from {best_origin_name} (ETA {eta_min} min).")
        if allocated:
            summary_alloc = ", ".join(f"{k}={v}" for k, v in allocated.items())
            actions.append(f"Allocate NDRF/SDRF resources: {summary_alloc}.")

        updated_zones.append(
            zone.model_copy(
                update={
                    "road_accessibility": "accessible" if reachable_by_road else "blocked",
                    "accessible_routes": route_labels,
                }
            )
        )
        recommendations.append(
            ZoneRecommendation(
                zone_id=zone.zone_id,
                priority_rank=rank,
                urgency=urgency,
                recommended_actions=actions,
                allocated_resources=allocated,
                source_pool_id=pools[0].pool_id if pools else None,
                recommended_route=route_labels,
                estimated_eta_minutes=eta_min,
                rationale="Pending explanation.",
                confidence=0.95 if reachable_by_road else 0.85,
            )
        )

    return updated_zones, pools, recommendations, unmet_needs
