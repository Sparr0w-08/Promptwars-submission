import type { LoadedMissionState } from '../types/mission';

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function downloadDetectionsGeoJson(mission: LoadedMissionState): void {
  triggerDownload(
    JSON.stringify(mission.detections, null, 2),
    'detections.geojson',
    'application/geo+json;charset=utf-8'
  );
}

export function downloadDetectionsCsv(mission: LoadedMissionState): void {
  const headers = [
    'id',
    'object_class',
    'confidence',
    'lon',
    'lat',
    'timestamp_s',
    'zone_id',
    'georef_error_m',
    'bbox',
  ];
  const rows = mission.detections.features.map((feat) => {
    const [lon, lat] = feat.geometry.coordinates;
    const p = feat.properties;
    return [
      p.id,
      p.class,
      p.confidence,
      lon,
      lat,
      p.timestamp_s,
      p.zone_id ?? '',
      p.georef_error_m ?? '',
      p.bbox ? JSON.stringify(p.bbox) : '',
    ]
      .map(csvCell)
      .join(',');
  });
  triggerDownload([headers.join(','), ...rows].join('\n'), 'detections.csv', 'text/csv;charset=utf-8');
}

export function downloadFloodExtentGeoJson(mission: LoadedMissionState): void {
  triggerDownload(
    JSON.stringify(mission.floodExtent, null, 2),
    'flood_extent.geojson',
    'application/geo+json;charset=utf-8'
  );
}

export function downloadDispatchJson(mission: LoadedMissionState): void {
  triggerDownload(
    JSON.stringify(mission.recommendations, null, 2),
    'dispatch_recommendations.json',
    'application/json;charset=utf-8'
  );
}

export function downloadDispatchCsv(mission: LoadedMissionState): void {
  const headers = [
    'rank',
    'zone_id',
    'sector_name',
    'priority_score',
    'access_mode',
    'boats',
    'ambulances',
    'teams',
    'people_detected',
    'vehicles_stranded',
    'flooded_buildings',
    'flooded_area_km2',
    'nearest_facility',
    'justification',
  ];
  const rows = mission.recommendations.zones.map((z) =>
    [
      z.rank,
      z.zone_id,
      z.sector_name,
      z.priority_score,
      z.access_mode,
      z.assigned_resources.boats,
      z.assigned_resources.ambulances,
      z.assigned_resources.teams,
      z.people_detected,
      z.vehicles_stranded,
      z.flooded_buildings,
      z.flooded_area_km2,
      z.nearest_facility,
      z.justification,
    ]
      .map(csvCell)
      .join(',')
  );
  triggerDownload([headers.join(','), ...rows].join('\n'), 'dispatch_queue.csv', 'text/csv;charset=utf-8');
}
