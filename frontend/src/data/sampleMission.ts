import type {
  CriticalFacility,
  DetectionFeature,
  DetectionsGeoJSON,
  DroneFrame,
  EmergencyRoute,
  FloodExtentGeoJSON,
  PriorityZone,
  RecommendationsPayload,
} from '../types/mission';

function makeHexagon(
  centerLat: number,
  centerLng: number,
  radiusKm = 0.56
): Array<{ lat: number; lng: number }> {
  const latDegPerKm = 1 / 110.574;
  const lngDegPerKm = 1 / (111.32 * Math.cos((centerLat * Math.PI) / 180));
  const vertices: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i + Math.PI / 6;
    vertices.push({
      lat: Number((centerLat + radiusKm * Math.sin(angle) * latDegPerKm).toFixed(6)),
      lng: Number((centerLng + radiusKm * Math.cos(angle) * lngDegPerKm).toFixed(6)),
    });
  }
  return vertices;
}

function makeDroneFootprint(
  lat: number,
  lng: number,
  headingDeg: number,
  halfWidthM = 175,
  halfHeightM = 115
): Array<{ lat: number; lng: number }> {
  const latDegPerM = 1 / 110574;
  const lngDegPerM = 1 / (111320 * Math.cos((lat * Math.PI) / 180));
  const rad = (headingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const localCorners: Array<[number, number]> = [
    [-halfWidthM, halfHeightM],
    [halfWidthM, halfHeightM],
    [halfWidthM, -halfHeightM],
    [-halfWidthM, -halfHeightM],
  ];

  return localCorners.map(([x, y]) => {
    const rotX = x * cos - y * sin;
    const rotY = x * sin + y * cos;
    return {
      lat: Number((lat + rotY * latDegPerM).toFixed(6)),
      lng: Number((lng + rotX * lngDegPerM).toFixed(6)),
    };
  });
}

const WAYPOINTS: Array<{ t: number; lat: number; lng: number; alt: number }> = [
  { t: 0, lat: 12.9875, lng: 80.2175, alt: 122 },
  { t: 10, lat: 12.9845, lng: 80.2285, alt: 120 },
  { t: 20, lat: 12.9765, lng: 80.2215, alt: 118 },
  { t: 32, lat: 12.9665, lng: 80.2180, alt: 124 },
  { t: 45, lat: 12.9545, lng: 80.2155, alt: 125 },
  { t: 60, lat: 12.9435, lng: 80.2105, alt: 121 },
];

function buildDroneFrames(): DroneFrame[] {
  const frames: DroneFrame[] = [];
  for (let t = 0; t <= 60; t++) {
    let segIdx = 0;
    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      if (t >= WAYPOINTS[i].t && t <= WAYPOINTS[i + 1].t) {
        segIdx = i;
        break;
      }
    }
    const a = WAYPOINTS[segIdx];
    const b = WAYPOINTS[segIdx + 1];
    const span = Math.max(1, b.t - a.t);
    const alpha = (t - a.t) / span;
    const lat = Number((a.lat + (b.lat - a.lat) * alpha).toFixed(6));
    const lng = Number((a.lng + (b.lng - a.lng) * alpha).toFixed(6));
    const alt = Number((a.alt + (b.alt - a.alt) * alpha).toFixed(1));
    const heading = Number(
      (((Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI + 360) % 360).toFixed(1)
    );
    const georefErr = Number((5.4 + Math.sin(t * 0.35) * 1.1).toFixed(2));

    frames.push({
      timestamp_s: t,
      frame_id: `UAV-CHN-${String(t).padStart(3, '0')}`,
      lat,
      lng,
      altitude_m: alt,
      heading_deg: heading,
      gnss_mode: 'NavIC L5+S + GPS L1/L5 RTK',
      georef_error_m: georefErr,
      footprint: makeDroneFootprint(lat, lng, heading),
    });
  }
  return frames;
}

const DETECTION_FEATURES: DetectionFeature[] = [
  // Z-VEL-01: Tansi Nagar / Velachery Lake East (t=4..14)
  {
    type: 'Feature',
    id: 'det-001',
    geometry: { type: 'Point', coordinates: [80.2268, 12.9852] },
    properties: {
      id: 'det-001',
      class: 'person',
      count: 3,
      confidence: 0.94,
      timestamp_s: 6,
      frame_id: 'UAV-CHN-006',
      zone_id: 'Z-VEL-01',
      georef_error_m: 5.2,
      label: '3 adults stranded on 1st-floor terrace',
      bbox: [0.28, 0.34, 0.09, 0.14],
    },
  },
  {
    type: 'Feature',
    id: 'det-002',
    geometry: { type: 'Point', coordinates: [80.2289, 12.9841] },
    properties: {
      id: 'det-002',
      class: 'person',
      count: 4,
      confidence: 0.91,
      timestamp_s: 9,
      frame_id: 'UAV-CHN-009',
      zone_id: 'Z-VEL-01',
      georef_error_m: 6.1,
      label: '4 residents waving near rooftop tank',
      bbox: [0.54, 0.41, 0.11, 0.15],
    },
  },
  {
    type: 'Feature',
    id: 'det-003',
    geometry: { type: 'Point', coordinates: [80.2276, 12.9834] },
    properties: {
      id: 'det-003',
      class: 'flooded_building',
      confidence: 0.96,
      timestamp_s: 10,
      frame_id: 'UAV-CHN-010',
      zone_id: 'Z-VEL-01',
      georef_error_m: 4.8,
      label: 'Ground floor inundated > 1.4 m (Tansi Nagar 4th St)',
      bbox: [0.36, 0.56, 0.22, 0.2],
    },
  },
  {
    type: 'Feature',
    id: 'det-004',
    geometry: { type: 'Point', coordinates: [80.2255, 12.9862] },
    properties: {
      id: 'det-004',
      class: 'vehicle',
      confidence: 0.89,
      timestamp_s: 8,
      frame_id: 'UAV-CHN-008',
      zone_id: 'Z-VEL-01',
      georef_error_m: 6.4,
      label: 'Submerged sedan blocking cross-lane',
      bbox: [0.68, 0.62, 0.12, 0.1],
    },
  },
  {
    type: 'Feature',
    id: 'det-005',
    geometry: { type: 'Point', coordinates: [80.2294, 12.9855] },
    properties: {
      id: 'det-005',
      class: 'person',
      count: 2,
      confidence: 0.92,
      timestamp_s: 11,
      frame_id: 'UAV-CHN-011',
      zone_id: 'Z-VEL-01',
      georef_error_m: 5.7,
      label: '2 elderly persons on elevated portico',
      bbox: [0.22, 0.48, 0.08, 0.13],
    },
  },

  // Z-VEL-02: Velachery Lake Spillway / Baby Nagar (t=0..7)
  {
    type: 'Feature',
    id: 'det-006',
    geometry: { type: 'Point', coordinates: [80.2179, 12.9869] },
    properties: {
      id: 'det-006',
      class: 'person',
      count: 3,
      confidence: 0.9,
      timestamp_s: 2,
      frame_id: 'UAV-CHN-002',
      zone_id: 'Z-VEL-02',
      georef_error_m: 6.8,
      label: '3 persons on embankment wall',
      bbox: [0.42, 0.37, 0.1, 0.14],
    },
  },
  {
    type: 'Feature',
    id: 'det-007',
    geometry: { type: 'Point', coordinates: [80.2191, 12.9854] },
    properties: {
      id: 'det-007',
      class: 'flooded_building',
      confidence: 0.95,
      timestamp_s: 4,
      frame_id: 'UAV-CHN-004',
      zone_id: 'Z-VEL-02',
      georef_error_m: 5.5,
      label: 'Lakefront apartment complex inundated',
      bbox: [0.18, 0.5, 0.24, 0.22],
    },
  },
  {
    type: 'Feature',
    id: 'det-008',
    geometry: { type: 'Point', coordinates: [80.2165, 12.9881] },
    properties: {
      id: 'det-008',
      class: 'vehicle',
      confidence: 0.87,
      timestamp_s: 1,
      frame_id: 'UAV-CHN-001',
      zone_id: 'Z-VEL-02',
      georef_error_m: 7.3,
      label: 'Waterlogged utility van',
      bbox: [0.64, 0.28, 0.13, 0.11],
    },
  },

  // Z-VIJ-03: Vijayanagar Junction / Velachery Main Rd (t=15..24)
  {
    type: 'Feature',
    id: 'det-009',
    geometry: { type: 'Point', coordinates: [80.2219, 12.9762] },
    properties: {
      id: 'det-009',
      class: 'person',
      count: 5,
      confidence: 0.93,
      timestamp_s: 18,
      frame_id: 'UAV-CHN-018',
      zone_id: 'Z-VIJ-03',
      georef_error_m: 5.1,
      label: '5 commuters sheltered on bus bay roof',
      bbox: [0.33, 0.4, 0.13, 0.15],
    },
  },
  {
    type: 'Feature',
    id: 'det-010',
    geometry: { type: 'Point', coordinates: [80.2204, 12.9751] },
    properties: {
      id: 'det-010',
      class: 'vehicle',
      confidence: 0.91,
      timestamp_s: 20,
      frame_id: 'UAV-CHN-020',
      zone_id: 'Z-VIJ-03',
      georef_error_m: 4.9,
      label: 'Stranded MTC bus (axle deep)',
      bbox: [0.55, 0.52, 0.16, 0.13],
    },
  },
  {
    type: 'Feature',
    id: 'det-011',
    geometry: { type: 'Point', coordinates: [80.2228, 12.9776] },
    properties: {
      id: 'det-011',
      class: 'flooded_building',
      confidence: 0.92,
      timestamp_s: 19,
      frame_id: 'UAV-CHN-019',
      zone_id: 'Z-VIJ-03',
      georef_error_m: 6.2,
      label: 'Commercial row flooded 0.8 m',
      bbox: [0.16, 0.62, 0.21, 0.18],
    },
  },

  // Z-PAL-04: Pallikaranai Marsh North / Kamakshi Axis (t=26..42)
  {
    type: 'Feature',
    id: 'det-012',
    geometry: { type: 'Point', coordinates: [80.2174, 12.9658] },
    properties: {
      id: 'det-012',
      class: 'person',
      count: 6,
      confidence: 0.95,
      timestamp_s: 31,
      frame_id: 'UAV-CHN-031',
      zone_id: 'Z-PAL-04',
      georef_error_m: 6.0,
      label: '6 people isolated on marsh-edge roof',
      bbox: [0.4, 0.35, 0.12, 0.16],
    },
  },
  {
    type: 'Feature',
    id: 'det-013',
    geometry: { type: 'Point', coordinates: [80.2188, 12.9645] },
    properties: {
      id: 'det-013',
      class: 'flooded_building',
      confidence: 0.97,
      timestamp_s: 33,
      frame_id: 'UAV-CHN-033',
      zone_id: 'Z-PAL-04',
      georef_error_m: 5.4,
      label: 'Submerged residential block (1.7 m depth)',
      bbox: [0.58, 0.49, 0.24, 0.23],
    },
  },
  {
    type: 'Feature',
    id: 'det-014',
    geometry: { type: 'Point', coordinates: [80.2162, 12.9672] },
    properties: {
      id: 'det-014',
      class: 'person',
      count: 2,
      confidence: 0.89,
      timestamp_s: 30,
      frame_id: 'UAV-CHN-030',
      zone_id: 'Z-PAL-04',
      georef_error_m: 7.1,
      label: '2 stranded residents with torch signal',
      bbox: [0.22, 0.29, 0.09, 0.13],
    },
  },
  {
    type: 'Feature',
    id: 'det-015',
    geometry: { type: 'Point', coordinates: [80.2156, 12.9554] },
    properties: {
      id: 'det-015',
      class: 'person',
      count: 4,
      confidence: 0.93,
      timestamp_s: 44,
      frame_id: 'UAV-CHN-044',
      zone_id: 'Z-PAL-05',
      georef_error_m: 6.5,
      label: '4 people stranded on Pallikaranai culvert island',
      bbox: [0.46, 0.42, 0.11, 0.15],
    },
  },
  {
    type: 'Feature',
    id: 'det-016',
    geometry: { type: 'Point', coordinates: [80.2144, 12.9539] },
    properties: {
      id: 'det-016',
      class: 'flooded_building',
      confidence: 0.94,
      timestamp_s: 46,
      frame_id: 'UAV-CHN-046',
      zone_id: 'Z-PAL-05',
      georef_error_m: 6.9,
      label: 'Warehouse complex cut off by marsh overflow',
      bbox: [0.25, 0.58, 0.23, 0.2],
    },
  },
  {
    type: 'Feature',
    id: 'det-017',
    geometry: { type: 'Point', coordinates: [80.2168, 12.9562] },
    properties: {
      id: 'det-017',
      class: 'vehicle',
      confidence: 0.86,
      timestamp_s: 45,
      frame_id: 'UAV-CHN-045',
      zone_id: 'Z-PAL-05',
      georef_error_m: 7.8,
      label: 'Abandoned flatbed truck in 1.2 m water',
      bbox: [0.66, 0.36, 0.14, 0.11],
    },
  },

  // Z-NAR-06: Narayanapuram Lake South / Pallikaranai (t=50..60)
  {
    type: 'Feature',
    id: 'det-018',
    geometry: { type: 'Point', coordinates: [80.2108, 12.9442] },
    properties: {
      id: 'det-018',
      class: 'person',
      count: 5,
      confidence: 0.94,
      timestamp_s: 57,
      frame_id: 'UAV-CHN-057',
      zone_id: 'Z-NAR-06',
      georef_error_m: 5.9,
      label: '5 family members on 2nd-floor balcony',
      bbox: [0.37, 0.38, 0.12, 0.14],
    },
  },
  {
    type: 'Feature',
    id: 'det-019',
    geometry: { type: 'Point', coordinates: [80.2096, 12.9429] },
    properties: {
      id: 'det-019',
      class: 'flooded_building',
      confidence: 0.95,
      timestamp_s: 59,
      frame_id: 'UAV-CHN-059',
      zone_id: 'Z-NAR-06',
      georef_error_m: 6.3,
      label: 'Cluster of 6 inundated row houses',
      bbox: [0.54, 0.55, 0.25, 0.22],
    },
  },
  {
    type: 'Feature',
    id: 'det-020',
    geometry: { type: 'Point', coordinates: [80.2116, 12.9455] },
    properties: {
      id: 'det-020',
      class: 'vehicle',
      confidence: 0.88,
      timestamp_s: 56,
      frame_id: 'UAV-CHN-056',
      zone_id: 'Z-NAR-06',
      georef_error_m: 8.1,
      label: '2 submerged cars along Pallikaranai Rd',
      bbox: [0.2, 0.65, 0.13, 0.1],
    },
  },

  // Z-MAD-07 & Z-PER-08 supporting detections
  {
    type: 'Feature',
    id: 'det-021',
    geometry: { type: 'Point', coordinates: [80.2035, 12.9638] },
    properties: {
      id: 'det-021',
      class: 'vehicle',
      confidence: 0.9,
      timestamp_s: 36,
      frame_id: 'UAV-CHN-036',
      zone_id: 'Z-MAD-07',
      georef_error_m: 7.4,
      label: 'Stranded ambulance at Madipakkam link',
      bbox: [0.49, 0.6, 0.13, 0.11],
    },
  },
  {
    type: 'Feature',
    id: 'det-022',
    geometry: { type: 'Point', coordinates: [80.2412, 12.9695] },
    properties: {
      id: 'det-022',
      class: 'person',
      count: 2,
      confidence: 0.88,
      timestamp_s: 23,
      frame_id: 'UAV-CHN-023',
      zone_id: 'Z-PER-08',
      georef_error_m: 7.2,
      label: '2 security personnel on elevated OMR ramp',
      bbox: [0.31, 0.44, 0.08, 0.12],
    },
  },
];

const FLOOD_EXTENT: FloodExtentGeoJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'sar-velachery-basin',
      properties: {
        id: 'sar-velachery-basin',
        severity: 'critical',
        area_km2: 5.42,
        estimated_depth_m: 1.55,
        sensor: 'Sentinel-1A SAR IW GRD (VV/VH)',
        acquired_at: '2026-11-30T11:42:00Z',
        sector_name: 'Velachery Lake & Tansi Nagar Basin',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [80.2135, 12.9905],
            [80.2235, 12.9912],
            [80.2335, 12.9875],
            [80.2345, 12.9795],
            [80.2275, 12.9738],
            [80.2185, 12.9742],
            [80.2128, 12.9815],
            [80.2135, 12.9905],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'sar-pallikaranai-marsh',
      properties: {
        id: 'sar-pallikaranai-marsh',
        severity: 'critical',
        area_km2: 6.84,
        estimated_depth_m: 1.78,
        sensor: 'Sentinel-1A SAR IW GRD (VV/VH)',
        acquired_at: '2026-11-30T11:42:00Z',
        sector_name: 'Pallikaranai Marshland Floodplain',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [80.2115, 12.9708],
            [80.2238, 12.9702],
            [80.2265, 12.9595],
            [80.2215, 12.9482],
            [80.2125, 12.9395],
            [80.2055, 12.9438],
            [80.2072, 12.9585],
            [80.2115, 12.9708],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'sar-madipakkam-fringe',
      properties: {
        id: 'sar-madipakkam-fringe',
        severity: 'high',
        area_km2: 2.56,
        estimated_depth_m: 0.92,
        sensor: 'Sentinel-1A SAR IW GRD (VV/VH)',
        acquired_at: '2026-11-30T11:42:00Z',
        sector_name: 'Madipakkam East & Radial Link',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [80.1975, 12.9685],
            [80.2072, 12.9688],
            [80.2095, 12.9592],
            [80.2022, 12.9565],
            [80.1965, 12.9618],
            [80.1975, 12.9685],
          ],
        ],
      },
    },
  ],
};

const PRIORITY_ZONES: PriorityZone[] = [
  {
    rank: 1,
    zone_id: 'Z-VEL-01',
    h3_index: '88618c4a11fffff',
    sector_name: 'Tansi Nagar / Velachery East',
    priority_score: 96,
    access_mode: 'boat_or_air',
    assigned_resources: { boats: 4, ambulances: 2, teams: 3 },
    people_detected: 9,
    vehicles_stranded: 1,
    flooded_buildings: 1,
    flooded_area_km2: 2.18,
    mean_water_depth_m: 1.55,
    nearest_facility: 'Velachery Govt Hospital (1.4 km N)',
    justification:
      'Ranked #1 (priority score 96) with 9 stranded persons detected across 3 rooftop/terrace clusters and 1.55 m SAR inundation depth. Approach roads are submerged, requiring boat_or_air dispatch with 4 rescue boats, 3 NDRF teams, and 2 ambulances staged at the northern dry margin.',
    center: { lat: 12.9845, lng: 80.2275 },
    polygon: makeHexagon(12.9845, 80.2275),
  },
  {
    rank: 2,
    zone_id: 'Z-PAL-04',
    h3_index: '88618c4a35fffff',
    sector_name: 'Pallikaranai Marsh North',
    priority_score: 91,
    access_mode: 'boat_or_air',
    assigned_resources: { boats: 3, ambulances: 1, teams: 2 },
    people_detected: 8,
    vehicles_stranded: 0,
    flooded_buildings: 1,
    flooded_area_km2: 2.64,
    mean_water_depth_m: 1.78,
    nearest_facility: 'Dr. Kamakshi Memorial Hospital (1.9 km E)',
    justification:
      'Ranked #2 (priority score 91) after Sentinel-1 SAR confirmed 1.78 m water depth isolating 8 people on marsh-edge rooftops. Road access is severed across the Pallikaranai causeway, justifying boat_or_air deployment of 3 inflatable boats, 2 swift-water teams, and 1 standby ambulance.',
    center: { lat: 12.9655, lng: 80.2175 },
    polygon: makeHexagon(12.9655, 80.2175),
  },
  {
    rank: 3,
    zone_id: 'Z-NAR-06',
    h3_index: '88618c4b59fffff',
    sector_name: 'Narayanapuram Lake South',
    priority_score: 84,
    access_mode: 'boat_or_air',
    assigned_resources: { boats: 3, ambulances: 1, teams: 2 },
    people_detected: 5,
    vehicles_stranded: 1,
    flooded_buildings: 1,
    flooded_area_km2: 2.12,
    mean_water_depth_m: 1.42,
    nearest_facility: 'Pallikaranai Govt Relief Camp (1.6 km W)',
    justification:
      'Ranked #3 (priority score 84) with 5 stranded residents on second-floor balconies and 2 submerged vehicles blocking the southern feeder road. Designated boat_or_air with 3 boats, 2 evacuation teams, and 1 ambulance positioned along the Pallikaranai western ridge.',
    center: { lat: 12.944, lng: 80.2105 },
    polygon: makeHexagon(12.944, 80.2105),
  },
  {
    rank: 4,
    zone_id: 'Z-PAL-05',
    h3_index: '88618c4a39fffff',
    sector_name: 'Pallikaranai Culvert Corridor',
    priority_score: 79,
    access_mode: 'boat_or_air',
    assigned_resources: { boats: 2, ambulances: 1, teams: 2 },
    people_detected: 4,
    vehicles_stranded: 1,
    flooded_buildings: 1,
    flooded_area_km2: 2.08,
    mean_water_depth_m: 1.31,
    nearest_facility: 'Dr. Kamakshi Memorial Hospital (2.1 km NE)',
    justification:
      'Ranked #4 (priority score 79) where marshland overflow isolated 4 individuals on a culvert island alongside a stranded flatbed truck. Access mode is boat_or_air, allocated 2 rescue boats, 2 response teams, and 1 ambulance.',
    center: { lat: 12.955, lng: 80.2155 },
    polygon: makeHexagon(12.955, 80.2155),
  },
  {
    rank: 5,
    zone_id: 'Z-VEL-02',
    h3_index: '88618c4a15fffff',
    sector_name: 'Velachery Lake Spillway',
    priority_score: 72,
    access_mode: 'boat_or_air',
    assigned_resources: { boats: 2, ambulances: 1, teams: 1 },
    people_detected: 3,
    vehicles_stranded: 1,
    flooded_buildings: 1,
    flooded_area_km2: 1.94,
    mean_water_depth_m: 1.18,
    nearest_facility: 'Velachery Govt Hospital (0.9 km NE)',
    justification:
      'Ranked #5 (priority score 72) along the overflowing Velachery Lake weir with 3 civilians on the embankment and 1 inundated apartment block. Assigned boat_or_air access with 2 boats, 1 field team, and 1 ambulance via the northern spillway margin.',
    center: { lat: 12.9868, lng: 80.2178 },
    polygon: makeHexagon(12.9868, 80.2178),
  },
  {
    rank: 6,
    zone_id: 'Z-VIJ-03',
    h3_index: '88618c4a1dfffff',
    sector_name: 'Vijayanagar Bus Stand Axis',
    priority_score: 61,
    access_mode: 'road',
    assigned_resources: { boats: 0, ambulances: 2, teams: 2 },
    people_detected: 5,
    vehicles_stranded: 1,
    flooded_buildings: 1,
    flooded_area_km2: 1.38,
    mean_water_depth_m: 0.65,
    nearest_facility: 'Velachery Govt Hospital (1.1 km N)',
    justification:
      'Ranked #6 (priority score 61) with 5 commuters sheltered above 0.65 m surface runoff near a stranded MTC bus. High-clearance road access remains open from the Velachery Bypass spur, supporting 2 ambulances and 2 ground rescue teams without boats.',
    center: { lat: 12.976, lng: 80.2215 },
    polygon: makeHexagon(12.976, 80.2215),
  },
  {
    rank: 7,
    zone_id: 'Z-MAD-07',
    h3_index: '88618c4b13fffff',
    sector_name: 'Madipakkam East Link',
    priority_score: 48,
    access_mode: 'road',
    assigned_resources: { boats: 0, ambulances: 1, teams: 1 },
    people_detected: 0,
    vehicles_stranded: 1,
    flooded_buildings: 0,
    flooded_area_km2: 1.48,
    mean_water_depth_m: 0.48,
    nearest_facility: 'Pallikaranai Govt Relief Camp (1.3 km SE)',
    justification:
      'Ranked #7 (priority score 48) due to 0.48 m waterlogging and 1 immobilized vehicle along the Madipakkam link road, with zero stranded pedestrians detected. Passable by heavy road vehicles; assigned 1 ambulance and 1 road-clearance team.',
    center: { lat: 12.9632, lng: 80.2032 },
    polygon: makeHexagon(12.9632, 80.2032),
  },
  {
    rank: 8,
    zone_id: 'Z-PER-08',
    h3_index: '88618c4a53fffff',
    sector_name: 'Perungudi / OMR Staging Edge',
    priority_score: 29,
    access_mode: 'road',
    assigned_resources: { boats: 0, ambulances: 1, teams: 1 },
    people_detected: 2,
    vehicles_stranded: 0,
    flooded_buildings: 0,
    flooded_area_km2: 1.0,
    mean_water_depth_m: 0.22,
    nearest_facility: 'OMR Perungudi Relief Hub (0.7 km E)',
    justification:
      'Ranked #8 (priority score 29) on the elevated OMR IT Expressway shoulder with 0.22 m shallow sheet flow and 2 personnel safely positioned on dry ramp infrastructure. Full road access is intact for 1 staging ambulance and 1 coordination team.',
    center: { lat: 12.969, lng: 80.2408 },
    polygon: makeHexagon(12.969, 80.2408),
  },
];

const CRITICAL_FACILITIES: CriticalFacility[] = [
  {
    id: 'fac-01',
    name: 'Velachery Govt Hospital',
    type: 'hospital',
    status: 'operational',
    capacity_note: '24 trauma beds · dry northern ingress',
    lat: 12.9922,
    lng: 80.2218,
  },
  {
    id: 'fac-02',
    name: 'Dr. Kamakshi Memorial Hospital',
    type: 'hospital',
    status: 'operational',
    capacity_note: 'ICU & triage active · OMR corridor access',
    lat: 12.9592,
    lng: 80.2395,
  },
  {
    id: 'fac-03',
    name: 'Guindy NDRF Staging & Helipad',
    type: 'helipad_staging',
    status: 'operational',
    capacity_note: '2 Mi-17 pads · 8 boat trailers staged',
    lat: 12.9968,
    lng: 80.2142,
  },
  {
    id: 'fac-04',
    name: 'Pallikaranai Govt Relief Camp',
    type: 'shelter',
    status: 'operational',
    capacity_note: '450/600 evacuee capacity · elevated ridge',
    lat: 12.9488,
    lng: 80.1995,
  },
  {
    id: 'fac-05',
    name: 'OMR Perungudi Relief Hub',
    type: 'shelter',
    status: 'operational',
    capacity_note: 'Dry logistics & ambulance staging',
    lat: 12.9675,
    lng: 80.2468,
  },
];

const EMERGENCY_ROUTES: EmergencyRoute[] = [
  {
    id: 'route-omr-spine',
    name: 'OMR IT Expressway Corridor (Dry High-Ground)',
    corridor_status: 'passable',
    connects_zones: ['Z-PER-08', 'Z-PAL-04', 'Z-VEL-01'],
    path: [
      { lat: 12.9942, lng: 80.2498 },
      { lat: 12.9805, lng: 80.2484 },
      { lat: 12.9675, lng: 80.2468 },
      { lat: 12.9592, lng: 80.2395 },
      { lat: 12.9462, lng: 80.2368 },
    ],
  },
  {
    id: 'route-velachery-bypass-north',
    name: 'Guindy – Velachery Bypass North Approach',
    corridor_status: 'passable',
    connects_zones: ['Z-VEL-02', 'Z-VIJ-03', 'Z-VEL-01'],
    path: [
      { lat: 12.9968, lng: 80.2142 },
      { lat: 12.9922, lng: 80.2218 },
      { lat: 12.9888, lng: 80.2254 },
      { lat: 12.9792, lng: 80.2238 },
      { lat: 12.9760, lng: 80.2215 },
    ],
  },
  {
    id: 'route-western-ridge',
    name: 'Madipakkam – Pallikaranai Western Ridge Link',
    corridor_status: 'passable',
    connects_zones: ['Z-MAD-07', 'Z-NAR-06'],
    path: [
      { lat: 12.9698, lng: 80.1955 },
      { lat: 12.9632, lng: 80.2032 },
      { lat: 12.9545, lng: 80.1998 },
      { lat: 12.9488, lng: 80.1995 },
    ],
  },
];

export const SAMPLE_DETECTIONS: DetectionsGeoJSON = {
  type: 'FeatureCollection',
  features: DETECTION_FEATURES,
};

export const SAMPLE_FLOOD_EXTENT: FloodExtentGeoJSON = FLOOD_EXTENT;

export const SAMPLE_RECOMMENDATIONS: RecommendationsPayload = {
  metadata: {
    mission_id: 'ISRO-DMSP-CHN-2026-1130',
    region_name: 'Velachery / Pallikaranai Basin, Chennai',
    center: { lat: 12.9716, lng: 80.2206 },
    sar_source: 'Sentinel-1A SAR (Google Earth Engine) + UAV EO/Thermal',
    acquisition_window: '2026-11-30 11:42–12:18 IST',
    gnss_status: 'LOCKED (RTK/PPP)',
    gnss_constellation: '7 NavIC + 11 GPS',
    mean_georef_error_m: 6.18,
    total_flooded_area_km2: 14.82,
    duration_s: 60,
  },
  zones: PRIORITY_ZONES,
  facilities: CRITICAL_FACILITIES,
  routes: EMERGENCY_ROUTES,
  drone_frames: buildDroneFrames(),
};
