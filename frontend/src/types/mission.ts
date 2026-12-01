export type DetectionCategory = 'person' | 'vehicle' | 'flooded_building';

export interface DetectionProperties {
  id: string;
  class: DetectionCategory;
  count?: number;
  confidence: number;
  timestamp_s: number;
  frame_id?: string;
  zone_id?: string;
  georef_error_m: number | null;
  label?: string;
  /** Normalized bounding box [x, y, width, height] in 0..1 coordinates for video HUD overlay */
  bbox?: [number, number, number, number];
}

export interface DetectionFeature {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  properties: DetectionProperties;
}

export interface DetectionsGeoJSON {
  type: 'FeatureCollection';
  features: DetectionFeature[];
}

export interface FloodExtentProperties {
  id: string;
  severity: 'critical' | 'high' | 'moderate';
  area_km2: number;
  estimated_depth_m?: number;
  sensor?: string;
  acquired_at?: string;
  sector_name?: string;
}

export interface FloodExtentFeature {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
  properties: FloodExtentProperties;
}

export interface FloodExtentGeoJSON {
  type: 'FeatureCollection';
  features: FloodExtentFeature[];
}

export type AccessMode = 'road' | 'boat_or_air';

export interface AssignedResources {
  boats: number;
  ambulances: number;
  teams: number;
}

export interface PriorityZone {
  rank: number;
  zone_id: string;
  h3_index: string;
  sector_name: string;
  priority_score: number; // 0 to 100
  access_mode: AccessMode;
  assigned_resources: AssignedResources;
  people_detected: number;
  vehicles_stranded: number;
  flooded_buildings: number;
  flooded_area_km2: number;
  mean_water_depth_m: number;
  nearest_facility: string;
  justification: string;
  center: { lat: number; lng: number };
  polygon: Array<{ lat: number; lng: number }>;
}

export interface CriticalFacility {
  id: string;
  name: string;
  type: 'hospital' | 'shelter' | 'helipad_staging';
  status: 'operational' | 'constrained';
  capacity_note: string;
  lat: number;
  lng: number;
}

export interface EmergencyRoute {
  id: string;
  name: string;
  corridor_status: 'passable' | 'restricted';
  connects_zones: string[];
  path: Array<{ lat: number; lng: number }>;
}

export interface DroneFrame {
  timestamp_s: number;
  frame_id: string;
  lat: number;
  lng: number;
  altitude_m: number;
  heading_deg: number;
  gnss_mode: string;
  georef_error_m: number;
  footprint: Array<{ lat: number; lng: number }>; // 4 corners on ground
}

export interface MissionMetadata {
  mission_id: string;
  region_name: string;
  center: { lat: number; lng: number };
  sar_source: string;
  acquisition_window: string;
  gnss_status: string;
  gnss_constellation: string;
  mean_georef_error_m: number | null;
  total_flooded_area_km2: number;
  duration_s: number;
}

export interface RecommendationsPayload {
  metadata: MissionMetadata;
  zones: PriorityZone[];
  facilities: CriticalFacility[];
  routes: EmergencyRoute[];
  drone_frames: DroneFrame[];
}

export interface LayerVisibility {
  sarFlood: boolean;
  uavDetections: boolean;
  h3PriorityZones: boolean;
  facilitiesAndRoutes: boolean;
  droneFootprint: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  timestamp: string;
  model?: string;
}

export type DataSourceOrigin = 'auto_loaded' | 'uploaded' | 'built_in_sample';

export interface LoadedMissionState {
  detections: DetectionsGeoJSON;
  floodExtent: FloodExtentGeoJSON;
  recommendations: RecommendationsPayload;
  evaluate?: Record<string, unknown> | null;
  videoUrl: string | null;
  sources: {
    detections: DataSourceOrigin;
    floodExtent: DataSourceOrigin;
    recommendations: DataSourceOrigin;
    video: 'auto_loaded' | 'uploaded' | 'synthetic_canvas';
  };
}
