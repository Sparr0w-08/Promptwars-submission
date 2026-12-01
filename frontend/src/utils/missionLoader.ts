import {
  SAMPLE_DETECTIONS,
  SAMPLE_FLOOD_EXTENT,
  SAMPLE_RECOMMENDATIONS,
} from '../data/sampleMission';
import type {
  AccessMode,
  DetectionCategory,
  DetectionFeature,
  DetectionsGeoJSON,
  DroneFrame,
  FloodExtentFeature,
  FloodExtentGeoJSON,
  LoadedMissionState,
  PriorityZone,
  RecommendationsPayload,
} from '../types/mission';

function normalizeCategory(raw: unknown): DetectionCategory {
  const val = String(raw || '').toLowerCase().trim();
  if (val.includes('person') || val.includes('human') || val.includes('pedestrian')) {
    return 'person';
  }
  if (val.includes('vehicle') || val.includes('car') || val.includes('bus') || val.includes('truck')) {
    return 'vehicle';
  }
  return 'flooded_building';
}

function toPointCoordinates(geom: unknown): [number, number] | null {
  if (!geom || typeof geom !== 'object') return null;
  const g = geom as { type?: string; coordinates?: unknown };
  if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
    return [Number(g.coordinates[0]), Number(g.coordinates[1])];
  }
  if (g.type === 'Polygon' && Array.isArray(g.coordinates) && Array.isArray(g.coordinates[0])) {
    const ring = g.coordinates[0] as number[][];
    if (ring.length === 0) return null;
    const avgLng = ring.reduce((s, p) => s + Number(p[0]), 0) / ring.length;
    const avgLat = ring.reduce((s, p) => s + Number(p[1]), 0) / ring.length;
    return [avgLng, avgLat];
  }
  return null;
}

/**
 * Computes spherical geodesic area in km^2 for a GeoJSON ring ([lng, lat][])
 * using the standard Earth radius R = 6371.0088 km.
 */
function ringAreaKm2(ring: number[][]): number {
  if (ring.length < 3) return 0;
  const R = 6371.0088;
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lng1, lat1] = ring[i];
    const [lng2, lat2] = ring[(i + 1) % ring.length];
    total += (lng2 * rad - lng1 * rad) * (2 + Math.sin(lat1 * rad) + Math.sin(lat2 * rad));
  }
  return Math.abs((total * R * R) / 2);
}

function geometryAreaKm2(
  type: 'Polygon' | 'MultiPolygon',
  coordinates: number[][][] | number[][][][]
): number {
  const polyArea = (rings: number[][][]): number => {
    if (!rings.length) return 0;
    const outer = ringAreaKm2(rings[0]);
    const holes = rings.slice(1).reduce((sum, hole) => sum + ringAreaKm2(hole), 0);
    return Math.max(0, outer - holes);
  };

  if (type === 'Polygon') {
    return Number(polyArea(coordinates as number[][][]).toFixed(4));
  }
  const total = (coordinates as number[][][][]).reduce((sum, poly) => sum + polyArea(poly), 0);
  return Number(total.toFixed(4));
}

function parseTimestampSeconds(raw: unknown, frameIndex?: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const asNum = Number(raw);
    if (Number.isFinite(asNum)) return asNum;
    const match = raw.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);
    if (match) {
      const hh = Number(match[1]);
      const mm = Number(match[2]);
      const ss = Number(match[3]);
      const ms = Number(match[4]);
      return hh * 3600 + mm * 60 + ss + ms / 1000;
    }
  }
  const fIdx = Number(frameIndex);
  if (Number.isFinite(fIdx) && fIdx > 0) {
    return Number((fIdx / 10).toFixed(1));
  }
  return 0;
}

export function normalizeDetectionsGeoJSON(raw: unknown): DetectionsGeoJSON {
  if (!raw || typeof raw !== 'object') {
    throw new Error('detections.geojson must be a valid JSON object.');
  }
  const fc = raw as { type?: string; features?: unknown[] };
  if (!Array.isArray(fc.features)) {
    throw new Error('detections.geojson must contain a features array.');
  }

  const features: DetectionFeature[] = [];
  fc.features.forEach((f, idx) => {
    if (!f || typeof f !== 'object') return;
    const feat = f as {
      id?: string | number;
      geometry?: unknown;
      properties?: Record<string, unknown>;
    };
    const coords = toPointCoordinates(feat.geometry);
    if (!coords || Number.isNaN(coords[0]) || Number.isNaN(coords[1])) return;
    const props = feat.properties ?? {};
    const timestamp = parseTimestampSeconds(
      props.timestamp_s ?? props.timestamp ?? props.t,
      props.frame_index
    );
    const rawGeoref = props.georef_error_m ?? props.error_m ?? props.georef_error;
    const parsedGeoref = rawGeoref !== undefined && rawGeoref !== null ? Number(rawGeoref) : NaN;
    const rawCount = props.count ?? props.people_count;
    const parsedCount = rawCount !== undefined && rawCount !== null ? Number(rawCount) : NaN;

    features.push({
      type: 'Feature',
      id: feat.id ?? `det-${idx + 1}`,
      geometry: { type: 'Point', coordinates: coords },
      properties: {
        id: String(props.id ?? feat.id ?? `det-${idx + 1}`),
        class: normalizeCategory(
          props.object_class ?? props.class ?? props.label ?? props.category ?? props.type
        ),
        count: Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : undefined,
        confidence: Math.min(1, Math.max(0, Number(props.confidence ?? props.score ?? 1))),
        timestamp_s: Number.isFinite(timestamp) ? Math.max(0, Math.min(60, timestamp)) : 0,
        frame_id: props.frame_id ? String(props.frame_id) : undefined,
        zone_id: props.zone_id ? String(props.zone_id) : undefined,
        georef_error_m: Number.isFinite(parsedGeoref) ? parsedGeoref : null,
        label: props.label ? String(props.label) : undefined,
        bbox:
          Array.isArray(props.bbox) && props.bbox.length === 4
            ? (props.bbox.map(Number) as [number, number, number, number])
            : undefined,
      },
    });
  });

  return { type: 'FeatureCollection', features };
}

export function normalizeFloodExtentGeoJSON(raw: unknown): FloodExtentGeoJSON {
  if (!raw || typeof raw !== 'object') {
    throw new Error('flood_extent.geojson must be a valid JSON object.');
  }
  const fc = raw as { type?: string; features?: unknown[] };
  if (!Array.isArray(fc.features)) {
    throw new Error('flood_extent.geojson must contain a features array.');
  }

  const features: FloodExtentFeature[] = [];
  fc.features.forEach((f, idx) => {
    if (!f || typeof f !== 'object') return;
    const feat = f as {
      id?: string | number;
      geometry?: { type?: string; coordinates?: unknown };
      properties?: Record<string, unknown>;
    };
    if (
      !feat.geometry ||
      (feat.geometry.type !== 'Polygon' && feat.geometry.type !== 'MultiPolygon') ||
      !Array.isArray(feat.geometry.coordinates)
    ) {
      return;
    }

    const props = feat.properties ?? {};
    const rawSeverity = String(props.severity ?? 'high').toLowerCase();
    const severity: 'critical' | 'high' | 'moderate' =
      rawSeverity === 'critical'
        ? 'critical'
        : rawSeverity === 'moderate'
        ? 'moderate'
        : 'high';

    const coords = feat.geometry.coordinates as number[][][] | number[][][][];
    const explicitArea =
      props.area_km2 ??
      (props.area_m2 !== undefined && props.area_m2 !== null
        ? Number(props.area_m2) / 1_000_000
        : props.area);
    const parsedArea = explicitArea !== undefined && explicitArea !== null ? Number(explicitArea) : NaN;
    const areaKm2 = Number.isFinite(parsedArea)
      ? parsedArea
      : geometryAreaKm2(feat.geometry.type, coords);

    features.push({
      type: 'Feature',
      id: feat.id ?? `sar-${idx + 1}`,
      geometry: {
        type: feat.geometry.type,
        coordinates: coords,
      },
      properties: {
        id: String(props.id ?? feat.id ?? `sar-${idx + 1}`),
        severity,
        area_km2: areaKm2,
        estimated_depth_m:
          props.estimated_depth_m !== undefined ? Number(props.estimated_depth_m) : undefined,
        sensor: props.sensor ? String(props.sensor) : 'Sentinel-1 SAR',
        acquired_at: props.acquired_at ? String(props.acquired_at) : undefined,
        sector_name: props.sector_name ? String(props.sector_name) : undefined,
      },
    });
  });

  return { type: 'FeatureCollection', features };
}

function extractPolygonLatLng(rawPoly: unknown): Array<{ lat: number; lng: number }> {
  if (!Array.isArray(rawPoly)) return [];
  if (rawPoly.length === 0) return [];
  if (typeof rawPoly[0] === 'object' && rawPoly[0] !== null && 'lat' in rawPoly[0]) {
    return (rawPoly as Array<{ lat: number; lng: number }>).map((p) => ({
      lat: Number(p.lat),
      lng: Number(p.lng),
    }));
  }
  const ring =
    Array.isArray(rawPoly[0]) && Array.isArray((rawPoly[0] as unknown[])[0])
      ? (rawPoly[0] as number[][])
      : (rawPoly as number[][]);
  return ring.map((coord) => ({
    lat: Number(coord[1]),
    lng: Number(coord[0]),
  }));
}

export function normalizeRecommendations(raw: unknown): RecommendationsPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('recommendations.json must be a valid JSON object or array.');
  }

  const obj = Array.isArray(raw) ? { zones: raw } : (raw as Record<string, unknown>);
  const metaObj = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<
    string,
    unknown
  >;
  const zoneMetricsMap =
    metaObj.zone_metrics && typeof metaObj.zone_metrics === 'object'
      ? (metaObj.zone_metrics as Record<string, Record<string, unknown>>)
      : {};

  const assessedById = new Map<string, Record<string, unknown>>();
  if (Array.isArray(obj.zones_assessed)) {
    for (const item of obj.zones_assessed) {
      if (item && typeof item === 'object' && 'zone_id' in item) {
        assessedById.set(String((item as Record<string, unknown>).zone_id), item as Record<string, unknown>);
      }
    }
  }

  const rawZones = Array.isArray(obj.zones)
    ? obj.zones
    : Array.isArray(obj.recommendations)
    ? obj.recommendations
    : [];

  if (rawZones.length === 0) {
    throw new Error('recommendations.json must include a non-empty zones or recommendations array.');
  }

  const zones: PriorityZone[] = rawZones.map((item, idx) => {
    const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const zoneId = String(rec.zone_id ?? rec.h3_index ?? `ZONE-${idx + 1}`);
    const assessed = assessedById.get(zoneId) ?? {};
    const metrics = zoneMetricsMap[zoneId] ?? {};
    const z: Record<string, unknown> = { ...assessed, ...metrics, ...rec };

    const rawScore = Number(z.priority_score ?? z.score ?? 0);
    const normalizedScore =
      rawScore <= 1 && rawScore > 0 ? Math.round(rawScore * 100) : Math.round(rawScore);
    const rawAccess = String(z.access_mode ?? z.road_accessibility ?? 'road').toLowerCase();
    const accessMode: AccessMode =
      rawAccess.includes('boat') || rawAccess.includes('air') || rawAccess === 'blocked'
        ? 'boat_or_air'
        : 'road';

    const rawPolygon =
      z.polygon ??
      (z.geometry && typeof z.geometry === 'object'
        ? (z.geometry as { coordinates?: unknown }).coordinates
        : undefined);
    const polygon = extractPolygonLatLng(rawPolygon);

    const centroidArr = Array.isArray(z.centroid) && z.centroid.length >= 2 ? z.centroid : null;
    const centerObj =
      z.center && typeof z.center === 'object'
        ? {
            lat: Number((z.center as { lat?: unknown }).lat ?? 12.9716),
            lng: Number((z.center as { lng?: unknown }).lng ?? 80.2206),
          }
        : centroidArr
        ? {
            lat: Number(centroidArr[1]),
            lng: Number(centroidArr[0]),
          }
        : polygon.length > 0
        ? {
            lat: polygon.reduce((s, p) => s + p.lat, 0) / polygon.length,
            lng: polygon.reduce((s, p) => s + p.lng, 0) / polygon.length,
          }
        : { lat: 12.9716, lng: 80.2206 };

    const resRaw = z.assigned_resources ?? z.allocated_resources;
    const resObj = (resRaw && typeof resRaw === 'object' ? resRaw : {}) as Record<string, unknown>;

    const facilityList = Array.isArray(z.critical_facilities) ? z.critical_facilities : [];
    const floodedAreaM2 = Number(z.flood_area_m2 ?? 0);
    const floodedAreaKm2 =
      z.flooded_area_km2 !== undefined ? Number(z.flooded_area_km2) : Number((floodedAreaM2 / 1e6).toFixed(4));

    return {
      rank: Number(z.rank ?? z.priority_rank ?? idx + 1),
      zone_id: zoneId,
      h3_index: String(z.h3_index ?? zoneId),
      sector_name: String(z.sector_name ?? z.name ?? zoneId),
      priority_score: Math.max(0, Math.min(100, normalizedScore)),
      access_mode: accessMode,
      assigned_resources: {
        boats: Number(resObj.boats ?? z.boats ?? 0),
        ambulances: Number(resObj.ambulances ?? z.ambulances ?? 0),
        teams: Number(resObj.teams ?? z.teams ?? 0),
      },
      people_detected: Number(z.people_detected ?? z.detected_people ?? z.people_count ?? 0),
      vehicles_stranded: Number(z.vehicles_stranded ?? z.vehicles_detected ?? z.detected_vehicles ?? z.vehicle_count ?? 0),
      flooded_buildings: Number(z.flooded_buildings ?? z.affected_buildings ?? z.flooded_building_count ?? 0),
      flooded_area_km2: floodedAreaKm2,
      mean_water_depth_m: Number(z.mean_water_depth_m ?? 0),
      nearest_facility: String(
        z.nearest_facility ?? (facilityList.length > 0 ? facilityList[0] : 'Not specified')
      ),
      justification: String(
        z.justification ??
          z.rationale ??
          z.ai_justification ??
          `Zone ${zoneId} scored ${normalizedScore}/100 with ${accessMode} access.`
      ),
      center: centerObj,
      polygon,
    };
  });

  zones.sort((a, b) => a.rank - b.rank || b.priority_score - a.priority_score);

  const rawMetaGeoref = metaObj.mean_georef_error_m;
  const parsedMetaGeoref =
    rawMetaGeoref !== undefined && rawMetaGeoref !== null ? Number(rawMetaGeoref) : NaN;

  const computedCenter =
    metaObj.center && typeof metaObj.center === 'object'
      ? {
          lat: Number((metaObj.center as { lat?: unknown }).lat ?? zones[0].center.lat),
          lng: Number((metaObj.center as { lng?: unknown }).lng ?? zones[0].center.lng),
        }
      : zones[0].center;

  const fallbackFrames: DroneFrame[] = [
    {
      timestamp_s: 0,
      frame_id: 'UAV-FRAME-000',
      lat: computedCenter.lat,
      lng: computedCenter.lng,
      altitude_m: 120,
      heading_deg: 0,
      gnss_mode: String(metaObj.gnss_status ?? 'Not reported'),
      georef_error_m: Number.isFinite(parsedMetaGeoref) ? parsedMetaGeoref : 0,
      footprint: [],
    },
  ];

  return {
    metadata: {
      mission_id: String(metaObj.mission_id ?? 'LIVE-PIPELINE-MISSION'),
      region_name: String(metaObj.region_name ?? 'Chennai Flood Response Sector'),
      center: computedCenter,
      sar_source: String(metaObj.sar_source ?? 'Sentinel-1 SAR'),
      acquisition_window: String(metaObj.acquisition_window ?? 'Live Pipeline Upload'),
      gnss_status: String(metaObj.gnss_status ?? 'Not reported'),
      gnss_constellation: String(metaObj.gnss_constellation ?? 'NavIC + GPS'),
      mean_georef_error_m: Number.isFinite(parsedMetaGeoref) ? parsedMetaGeoref : null,
      total_flooded_area_km2: Number(
        metaObj.total_flooded_area_km2 ??
          zones.reduce((sum, z) => sum + z.flooded_area_km2, 0).toFixed(2)
      ),
      duration_s: Number(metaObj.duration_s ?? 60),
    },
    zones,
    facilities: Array.isArray(obj.facilities)
      ? (obj.facilities as RecommendationsPayload['facilities'])
      : [],
    routes: Array.isArray(obj.routes)
      ? (obj.routes as RecommendationsPayload['routes'])
      : [],
    drone_frames:
      Array.isArray(obj.drone_frames) && obj.drone_frames.length > 0
        ? (obj.drone_frames as RecommendationsPayload['drone_frames'])
        : fallbackFrames,
  };
}

async function fetchJsonIfPresent(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function checkVideoIfPresent(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    return contentType.startsWith('video/') || contentType.includes('octet-stream');
  } catch {
    return false;
  }
}

export async function loadInitialMissionData(): Promise<LoadedMissionState> {
  const [rawDetections, rawFlood, rawRecs, rawEvaluate, hasVideo] = await Promise.all([
    fetchJsonIfPresent('/data/detections.geojson'),
    fetchJsonIfPresent('/data/flood_extent.geojson'),
    fetchJsonIfPresent('/data/recommendations.json'),
    fetchJsonIfPresent('/data/evaluate.json'),
    checkVideoIfPresent('/data/mission.mp4'),
  ]);

  let detections = SAMPLE_DETECTIONS;
  let detectionsOrigin: LoadedMissionState['sources']['detections'] = 'built_in_sample';
  if (rawDetections) {
    try {
      detections = normalizeDetectionsGeoJSON(rawDetections);
      detectionsOrigin = 'auto_loaded';
    } catch {
      detections = SAMPLE_DETECTIONS;
    }
  }

  let floodExtent = SAMPLE_FLOOD_EXTENT;
  let floodOrigin: LoadedMissionState['sources']['floodExtent'] = 'built_in_sample';
  if (rawFlood) {
    try {
      floodExtent = normalizeFloodExtentGeoJSON(rawFlood);
      floodOrigin = 'auto_loaded';
    } catch {
      floodExtent = SAMPLE_FLOOD_EXTENT;
    }
  }

  let recommendations = SAMPLE_RECOMMENDATIONS;
  let recsOrigin: LoadedMissionState['sources']['recommendations'] = 'built_in_sample';
  if (rawRecs) {
    try {
      recommendations = normalizeRecommendations(rawRecs);
      recsOrigin = 'auto_loaded';
    } catch {
      recommendations = SAMPLE_RECOMMENDATIONS;
    }
  }

  const evaluateObj =
    rawEvaluate && typeof rawEvaluate === 'object'
      ? (rawEvaluate as Record<string, unknown>)
      : null;

  if (evaluateObj && recsOrigin === 'auto_loaded') {
    const navic =
      evaluateObj.navic_gps && typeof evaluateObj.navic_gps === 'object'
        ? (evaluateObj.navic_gps as Record<string, unknown>)
        : null;
    if (navic) {
      if (recommendations.metadata.mean_georef_error_m === null && navic.mean_error_m !== undefined) {
        recommendations.metadata.mean_georef_error_m = Number(navic.mean_error_m);
      }
      if (navic.constellation) {
        recommendations.metadata.gnss_constellation = String(navic.constellation);
      }
    }
  }

  return {
    detections,
    floodExtent,
    recommendations,
    evaluate: evaluateObj,
    videoUrl: hasVideo ? '/data/mission.mp4' : null,
    sources: {
      detections: detectionsOrigin,
      floodExtent: floodOrigin,
      recommendations: recsOrigin,
      video: hasVideo ? 'auto_loaded' : 'synthetic_canvas',
    },
  };
}

export function getPriorityColor(score: number): string {
  const clamped = Math.max(0, Math.min(100, score));
  if (clamped >= 80) return '#EF4444';
  if (clamped >= 60) return '#F97316';
  if (clamped >= 40) return '#EAB308';
  return '#22C55E';
}

export function computeMissionKpis(mission: LoadedMissionState) {
  const { detections, floodExtent, recommendations } = mission;

  // 1. People Detected: computed directly from detections.geojson person features (summing explicit `count` if present, else 1 per feature)
  //    or from recommendations.json zone `people_detected` sums when detections.geojson has fewer/no person markers.
  const personFeatures = detections.features.filter((f) => f.properties.class === 'person');
  const peopleFromDetections = personFeatures.reduce(
    (sum, f) => sum + (f.properties.count ?? 1),
    0
  );
  const peopleFromZones = recommendations.zones.reduce((sum, z) => sum + z.people_detected, 0);
  const peopleDetected =
    mission.sources.detections !== 'built_in_sample' &&
    mission.sources.recommendations === 'built_in_sample'
      ? peopleFromDetections
      : peopleFromDetections > 0
      ? peopleFromDetections
      : peopleFromZones;

  // 2. Flooded Area (km^2): computed directly by summing SAR polygon areas in flood_extent.geojson,
  //    or zone flooded_area_km2 sums if flood_extent.geojson has 0 features.
  const floodedAreaFromSar = floodExtent.features.reduce(
    (sum, f) => sum + (Number.isFinite(f.properties.area_km2) ? f.properties.area_km2 : 0),
    0
  );
  const floodedAreaFromZones = recommendations.zones.reduce(
    (sum, z) => sum + (Number.isFinite(z.flooded_area_km2) ? z.flooded_area_km2 : 0),
    0
  );
  const floodedAreaKm2 =
    floodExtent.features.length > 0
      ? Number(floodedAreaFromSar.toFixed(2))
      : Number(floodedAreaFromZones.toFixed(2));

  // 3. Boat / Air-Only Zones: computed directly by counting access_mode === 'boat_or_air' in recommendations.json
  const boatOrAirZones = recommendations.zones.filter(
    (z) => z.access_mode === 'boat_or_air'
  ).length;

  // 4. Georeferencing Error: computed directly as arithmetic mean of valid georef_error_m across detections.geojson
  const georefErrors = detections.features
    .map((f) => f.properties.georef_error_m)
    .filter((n): n is number => n !== null && Number.isFinite(n));

  const meanGeorefErrorM: number | null =
    georefErrors.length > 0
      ? Number((georefErrors.reduce((s, n) => s + n, 0) / georefErrors.length).toFixed(2))
      : recommendations.metadata.mean_georef_error_m;

  return {
    peopleDetected,
    personMarkerCount: personFeatures.length,
    peopleFromZones,
    totalDetections: detections.features.length,
    floodedAreaKm2,
    sarPolygonCount: floodExtent.features.length,
    boatOrAirZones,
    totalZones: recommendations.zones.length,
    gnssStatus: recommendations.metadata.gnss_status,
    gnssConstellation: recommendations.metadata.gnss_constellation,
    meanGeorefErrorM,
    targetMet: meanGeorefErrorM !== null ? meanGeorefErrorM <= 10 : null,
  };
}
