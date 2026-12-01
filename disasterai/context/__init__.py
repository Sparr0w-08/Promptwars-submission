"""Stage 2: Geospatial context (OSM road graph, critical facilities, and WorldPop population)."""

from disasterai.context.osm_worldpop import (
    CRITICAL_FACILITY_TAGS,
    build_context,
    fetch_osm_facilities,
    fetch_osm_road_graph,
    load_population_csv,
    load_worldpop_geotiff,
    mark_flooded_edges_impassable,
)

__all__ = [
    "CRITICAL_FACILITY_TAGS",
    "build_context",
    "fetch_osm_facilities",
    "fetch_osm_road_graph",
    "load_population_csv",
    "load_worldpop_geotiff",
    "mark_flooded_edges_impassable",
]
