import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMapView,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import L from 'leaflet';
import { Layers, Crosshair, Settings2, Check } from 'lucide-react';
import type {
  CriticalFacility,
  DetectionFeature,
  DroneFrame,
  EmergencyRoute,
  FloodExtentGeoJSON,
  LayerVisibility,
  PriorityZone,
} from '../types/mission';
import { getPriorityColor } from '../utils/missionLoader';

interface TacticalMapPanelProps {
  center: { lat: number; lng: number };
  floodExtent: FloodExtentGeoJSON;
  detections: DetectionFeature[];
  zones: PriorityZone[];
  facilities: CriticalFacility[];
  routes: EmergencyRoute[];
  activeFrame: DroneFrame;
  currentTime: number;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  selectedZoneId: string | null;
  onSelectZone: (zone: PriorityZone) => void;
  onSelectDetection: (det: DetectionFeature) => void;
  googleMapsKey: string;
  onUpdateGoogleMapsKey: (nextKey: string) => void;
  mapEngine: 'google' | 'leaflet';
  onChangeMapEngine: (engine: 'google' | 'leaflet') => void;
  showKeySettings: boolean;
  onCloseKeySettings: () => void;
  quotaExceeded: boolean;
}

const DETECTION_COLORS: Record<string, { bg: string; border: string; label: string }> = {
  person: { bg: '#F43F5E', border: '#FFE4E6', label: 'Person' },
  vehicle: { bg: '#F59E0B', border: '#FEF3C7', label: 'Vehicle' },
  flooded_building: { bg: '#38BDF8', border: '#E0F2FE', label: 'Flooded Bldg' },
};

const FACILITY_COLORS: Record<string, { bg: string; short: string }> = {
  hospital: { bg: '#10B981', short: 'H' },
  shelter: { bg: '#6366F1', short: 'S' },
  helipad_staging: { bg: '#A855F7', short: 'LZ' },
};

// ---------------- Google Maps Vector Overlays ----------------

interface GoogleOverlaysProps {
  floodExtent: FloodExtentGeoJSON;
  zones: PriorityZone[];
  routes: EmergencyRoute[];
  activeFrame: DroneFrame;
  layers: LayerVisibility;
  selectedZoneId: string | null;
  onSelectZone: (zone: PriorityZone) => void;
  focusTarget: { lat: number; lng: number; zoom?: number } | null;
}

interface RemovableShape {
  setMap: (map: unknown) => void;
}

interface RemovableListener {
  remove: () => void;
}

const GoogleVectorLayers: React.FC<GoogleOverlaysProps> = ({
  floodExtent,
  zones,
  routes,
  activeFrame,
  layers,
  selectedZoneId,
  onSelectZone,
  focusTarget,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    if (focusTarget.zoom) {
      map.setZoom(focusTarget.zoom);
    }
  }, [map, focusTarget]);

  // SAR Flood Extent Polygons
  useEffect(() => {
    if (!map || !mapsLib || !layers.sarFlood) return;
    const polys: RemovableShape[] = [];

    floodExtent.features.forEach((feat) => {
      const isCritical = feat.properties.severity === 'critical';
      const fillColor = isCritical ? '#EF4444' : '#0EA5E9';
      const strokeColor = isCritical ? '#F87171' : '#38BDF8';

      const ringsList =
        feat.geometry.type === 'Polygon'
          ? [feat.geometry.coordinates as number[][][]]
          : (feat.geometry.coordinates as number[][][][]);

      ringsList.forEach((polyCoords) => {
        const paths = polyCoords.map((ring) =>
          ring.map(([lng, lat]) => ({ lat: Number(lat), lng: Number(lng) }))
        );
        const poly = new mapsLib.Polygon({
          paths,
          strokeColor,
          strokeOpacity: 0.85,
          strokeWeight: 1.5,
          fillColor,
          fillOpacity: isCritical ? 0.24 : 0.22,
          clickable: false,
          zIndex: 1,
          map,
        });
        polys.push(poly);
      });
    });

    return () => {
      polys.forEach((p) => p.setMap(null));
    };
  }, [map, mapsLib, floodExtent, layers.sarFlood]);

  // H3 Priority Zones
  useEffect(() => {
    if (!map || !mapsLib || !layers.h3PriorityZones) return;
    const polys: RemovableShape[] = [];
    const listeners: RemovableListener[] = [];

    zones.forEach((zone) => {
      const color = getPriorityColor(zone.priority_score);
      const isSelected = zone.zone_id === selectedZoneId;
      const poly = new mapsLib.Polygon({
        paths: zone.polygon,
        strokeColor: isSelected ? '#FFFFFF' : color,
        strokeOpacity: 0.95,
        strokeWeight: isSelected ? 3 : 1.75,
        fillColor: color,
        fillOpacity: isSelected ? 0.34 : 0.16,
        zIndex: isSelected ? 4 : 2,
        map,
      });
      const listener = poly.addListener('click', () => onSelectZone(zone));
      polys.push(poly);
      listeners.push(listener);
    });

    return () => {
      listeners.forEach((l) => l.remove());
      polys.forEach((p) => p.setMap(null));
    };
  }, [map, mapsLib, zones, layers.h3PriorityZones, selectedZoneId, onSelectZone]);

  // Passable Emergency Routes (Green Polylines)
  useEffect(() => {
    if (!map || !mapsLib || !layers.facilitiesAndRoutes) return;
    const lines: RemovableShape[] = [];

    routes.forEach((route) => {
      const line = new mapsLib.Polyline({
        path: route.path,
        geodesic: true,
        strokeColor: '#22C55E',
        strokeOpacity: 0.92,
        strokeWeight: 4,
        zIndex: 5,
        map,
      });
      lines.push(line);
    });

    return () => {
      lines.forEach((l) => l.setMap(null));
    };
  }, [map, mapsLib, routes, layers.facilitiesAndRoutes]);

  // Active Drone Frame Footprint
  useEffect(() => {
    if (!map || !mapsLib || !layers.droneFootprint || !activeFrame.footprint.length) return;
    const footprintPoly = new mapsLib.Polygon({
      paths: activeFrame.footprint,
      strokeColor: '#38BDF8',
      strokeOpacity: 0.95,
      strokeWeight: 2,
      fillColor: '#38BDF8',
      fillOpacity: 0.12,
      clickable: false,
      zIndex: 6,
      map,
    });

    return () => {
      footprintPoly.setMap(null);
    };
  }, [map, mapsLib, activeFrame, layers.droneFootprint]);

  return null;
};

interface DetectionMarkerItemProps {
  detection: DetectionFeature;
  isActiveNow: boolean;
  onSelect: (det: DetectionFeature) => void;
}

const DetectionAdvancedMarker: React.FC<DetectionMarkerItemProps> = ({
  detection,
  isActiveNow,
  onSelect,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);
  const [lng, lat] = detection.geometry.coordinates;
  const style = DETECTION_COLORS[detection.properties.class] ?? DETECTION_COLORS.person;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat, lng }}
        zIndex={isActiveNow ? 30 : 10}
        onClick={() => {
          setOpen(true);
          onSelect(detection);
        }}
        title={`${style.label} (${(detection.properties.confidence * 100).toFixed(0)}%)`}
      >
        <div
          style={{
            backgroundColor: style.bg,
            borderColor: isActiveNow ? '#FFFFFF' : style.border,
            width: isActiveNow ? 16 : 11,
            height: isActiveNow ? 16 : 11,
            boxShadow: isActiveNow ? '0 0 0 4px rgba(56, 189, 248, 0.55)' : 'none',
          }}
          className="rounded-full border-2 transition-transform"
        />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="space-y-1 text-xs text-slate-900">
            <div className="font-semibold">
              {style.label} · {detection.properties.id}
            </div>
            {detection.properties.label && <div>{detection.properties.label}</div>}
            <div className="font-mono text-[11px] text-slate-600">
              t={detection.properties.timestamp_s}s · conf{' '}
              {(detection.properties.confidence * 100).toFixed(0)}%
              {detection.properties.georef_error_m !== null
                ? ` · err ${detection.properties.georef_error_m.toFixed(1)}m`
                : ''}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const FacilityAdvancedMarker: React.FC<{ facility: CriticalFacility }> = ({ facility }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);
  const meta = FACILITY_COLORS[facility.type] ?? FACILITY_COLORS.hospital;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: facility.lat, lng: facility.lng }}
        zIndex={20}
        onClick={() => setOpen(true)}
        title={facility.name}
      >
        <div
          style={{ backgroundColor: meta.bg }}
          className="flex h-6 w-6 items-center justify-center rounded border border-white font-mono text-[10px] font-bold text-slate-950 shadow-md"
        >
          {meta.short}
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="space-y-1 text-xs text-slate-900">
            <div className="font-semibold">{facility.name}</div>
            <div className="text-slate-600">{facility.capacity_note}</div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const GoogleApiStatusWatcher: React.FC<{ onAuthFailure: () => void }> = ({ onAuthFailure }) => {
  const status = useApiLoadingStatus();
  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
      onAuthFailure();
    }
  }, [status, onAuthFailure]);
  return null;
};

// ---------------- Leaflet Fallback Map ----------------

interface LeafletFallbackProps {
  center: { lat: number; lng: number };
  floodExtent: FloodExtentGeoJSON;
  detections: DetectionFeature[];
  zones: PriorityZone[];
  facilities: CriticalFacility[];
  routes: EmergencyRoute[];
  activeFrame: DroneFrame;
  currentTime: number;
  layers: LayerVisibility;
  selectedZoneId: string | null;
  onSelectZone: (zone: PriorityZone) => void;
  onSelectDetection: (det: DetectionFeature) => void;
  focusTarget: { lat: number; lng: number; zoom?: number } | null;
  baseTileStyle: 'satellite' | 'dark';
}

const LeafletFallbackMap: React.FC<LeafletFallbackProps> = ({
  center,
  floodExtent,
  detections,
  zones,
  facilities,
  routes,
  activeFrame,
  currentTime,
  layers,
  selectedZoneId,
  onSelectZone,
  onSelectDetection,
  focusTarget,
  baseTileStyle,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapInstanceRef.current) return;
    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 13,
      zoomControl: true,
    });
    const overlayGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    overlayGroupRef.current = overlayGroup;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      overlayGroupRef.current = null;
    };
  }, [center.lat, center.lng]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const url =
      baseTileStyle === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
    const attribution =
      baseTileStyle === 'satellite'
        ? 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
        : '&copy; OpenStreetMap &copy; CARTO';
    tileLayerRef.current = L.tileLayer(url, { attribution, maxZoom: 19 }).addTo(map);
  }, [baseTileStyle]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !focusTarget) return;
    map.setView([focusTarget.lat, focusTarget.lng], focusTarget.zoom ?? map.getZoom(), {
      animate: true,
    });
  }, [focusTarget]);

  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. SAR Flood Extent
    if (layers.sarFlood) {
      floodExtent.features.forEach((feat) => {
        const isCritical = feat.properties.severity === 'critical';
        const color = isCritical ? '#EF4444' : '#0EA5E9';
        const ringsList =
          feat.geometry.type === 'Polygon'
            ? [feat.geometry.coordinates as number[][][]]
            : (feat.geometry.coordinates as number[][][][]);

        ringsList.forEach((polyCoords) => {
          const latLngs = polyCoords.map((ring) =>
            ring.map(([lng, lat]) => [Number(lat), Number(lng)] as [number, number])
          );
          L.polygon(latLngs, {
            color,
            weight: 1.5,
            opacity: 0.85,
            fillColor: color,
            fillOpacity: isCritical ? 0.26 : 0.22,
          })
            .bindPopup(
              `<strong>${feat.properties.sector_name || feat.properties.id}</strong><br/>Severity: ${feat.properties.severity}<br/>Area: ${feat.properties.area_km2.toFixed(2)} km²`
            )
            .addTo(group);
        });
      });
    }

    // 2. H3 Priority Zones
    if (layers.h3PriorityZones) {
      zones.forEach((zone) => {
        const color = getPriorityColor(zone.priority_score);
        const isSelected = zone.zone_id === selectedZoneId;
        const poly = L.polygon(
          zone.polygon.map((p) => [p.lat, p.lng] as [number, number]),
          {
            color: isSelected ? '#FFFFFF' : color,
            weight: isSelected ? 3 : 1.75,
            opacity: 0.95,
            fillColor: color,
            fillOpacity: isSelected ? 0.34 : 0.16,
          }
        );
        poly.on('click', () => onSelectZone(zone));
        poly.bindTooltip(
          `#${zone.rank} ${zone.zone_id} (${zone.priority_score}/100 · ${zone.access_mode})`,
          { sticky: true }
        );
        poly.addTo(group);
      });
    }

    // 3. Passable Routes & Facilities
    if (layers.facilitiesAndRoutes) {
      routes.forEach((route) => {
        L.polyline(
          route.path.map((p) => [p.lat, p.lng] as [number, number]),
          { color: '#22C55E', weight: 4, opacity: 0.9 }
        )
          .bindPopup(`<strong>${route.name}</strong><br/>Status: ${route.corridor_status}`)
          .addTo(group);
      });

      facilities.forEach((fac) => {
        const meta = FACILITY_COLORS[fac.type] ?? FACILITY_COLORS.hospital;
        const icon = L.divIcon({
          className: '',
          html: `<div style="background:${meta.bg};color:#020617;width:22px;height:22px;border:1.5px solid #fff;border-radius:4px;display:flex;align-items:center;justify-content:center;font:700 10px monospace;">${meta.short}</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });
        L.marker([fac.lat, fac.lng], { icon })
          .bindPopup(`<strong>${fac.name}</strong><br/>${fac.capacity_note}`)
          .addTo(group);
      });
    }

    // 4. Active Drone Frame Footprint
    if (layers.droneFootprint && activeFrame.footprint.length > 0) {
      L.polygon(
        activeFrame.footprint.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#38BDF8',
          weight: 2,
          dashArray: '6 4',
          fillColor: '#38BDF8',
          fillOpacity: 0.14,
        }
      ).addTo(group);

      const uavIcon = L.divIcon({
        className: '',
        html: '<div style="width:12px;height:12px;border-radius:9999px;background:#38BDF8;border:2px solid #fff;"></div>',
        iconSize: [12, 12],
        iconAnchor: [6, 6],
      });
      L.marker([activeFrame.lat, activeFrame.lng], { icon: uavIcon })
        .bindTooltip(`${activeFrame.frame_id} @ ${activeFrame.timestamp_s}s`)
        .addTo(group);
    }

    // 5. Georeferenced UAV Detections
    if (layers.uavDetections) {
      detections.forEach((det) => {
        const [lng, lat] = det.geometry.coordinates;
        const style = DETECTION_COLORS[det.properties.class] ?? DETECTION_COLORS.person;
        const isActiveNow = Math.abs(det.properties.timestamp_s - currentTime) <= 2.5;
        const marker = L.circleMarker([lat, lng], {
          radius: isActiveNow ? 8 : 5.5,
          color: isActiveNow ? '#FFFFFF' : style.border,
          weight: isActiveNow ? 2.5 : 1.5,
          fillColor: style.bg,
          fillOpacity: 0.95,
        });
        marker.on('click', () => onSelectDetection(det));
        marker
          .bindPopup(
            `<strong>${style.label} · ${det.properties.id}</strong><br/>${det.properties.label || ''}<br/>t=${det.properties.timestamp_s}s${
              det.properties.georef_error_m !== null
                ? ` · err ${det.properties.georef_error_m.toFixed(1)}m`
                : ''
            }`
          )
          .addTo(group);
      });
    }
  }, [
    floodExtent,
    zones,
    facilities,
    routes,
    activeFrame,
    detections,
    currentTime,
    layers,
    selectedZoneId,
    onSelectZone,
    onSelectDetection,
  ]);

  return <div ref={containerRef} className="h-[460px] w-full lg:h-[560px]" />;
};

// ---------------- Main Unified TacticalMapPanel ----------------

export const TacticalMapPanel: React.FC<TacticalMapPanelProps> = ({
  center,
  floodExtent,
  detections,
  zones,
  facilities,
  routes,
  activeFrame,
  currentTime,
  layers,
  onToggleLayer,
  selectedZoneId,
  onSelectZone,
  onSelectDetection,
  googleMapsKey,
  onUpdateGoogleMapsKey,
  mapEngine,
  onChangeMapEngine,
  showKeySettings,
  onCloseKeySettings,
  quotaExceeded,
}) => {
  const [googleMapType, setGoogleMapType] = useState<'hybrid' | 'satellite' | 'roadmap'>('hybrid');
  const [leafletTileStyle, setLeafletTileStyle] = useState<'satellite' | 'dark'>('satellite');
  const [keyDraft, setKeyDraft] = useState(googleMapsKey);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
  } | null>(null);
  const [googleAuthFailed, setGoogleAuthFailed] = useState(false);

  const selectedZone = useMemo(
    () => zones.find((z) => z.zone_id === selectedZoneId) ?? null,
    [zones, selectedZoneId]
  );

  // Sync camera focus when user picks a zone from the table
  useEffect(() => {
    if (selectedZone) {
      setFocusTarget({ lat: selectedZone.center.lat, lng: selectedZone.center.lng, zoom: 15 });
    }
  }, [selectedZone]);

  const canUseGoogle =
    mapEngine === 'google' && Boolean(googleMapsKey.trim()) && !quotaExceeded && !googleAuthFailed;

  const layerItems: Array<{ key: keyof LayerVisibility; label: string; swatch: string }> = [
    { key: 'sarFlood', label: 'SAR Flood Extent', swatch: '#EF4444' },
    { key: 'h3PriorityZones', label: 'H3 Priority Zones', swatch: '#F97316' },
    { key: 'uavDetections', label: 'UAV Detections', swatch: '#F43F5E' },
    { key: 'facilitiesAndRoutes', label: 'Facilities & Routes', swatch: '#22C55E' },
    { key: 'droneFootprint', label: 'UAV Footprint', swatch: '#38BDF8' },
  ];

  return (
    <section
      id="tactical-map"
      aria-label="Interactive Chennai Flood Tactical Map"
      className="relative z-0 isolate flex flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#111827]"
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Layers className="h-4 w-4 text-sky-400" />
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Operational Map · Velachery / Pallikaranai
          </h2>
          <span className="font-mono text-[11px] text-slate-400">
            {canUseGoogle ? `Google ${googleMapType}` : `Leaflet ${leafletTileStyle}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Map Basemap Type Switch */}
          {canUseGoogle ? (
            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0B111E] p-0.5 text-[11px]">
              {(['hybrid', 'satellite', 'roadmap'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setGoogleMapType(t)}
                  className={`rounded px-2 py-1 capitalize transition-colors cursor-pointer ${
                    googleMapType === t
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0B111E] p-0.5 text-[11px]">
              {(['satellite', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLeafletTileStyle(t)}
                  className={`rounded px-2 py-1 capitalize transition-colors cursor-pointer ${
                    leafletTileStyle === t
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          {/* Recenter on Drone / Basin */}
          <button
            type="button"
            onClick={() =>
              setFocusTarget({ lat: activeFrame.lat, lng: activeFrame.lng, zoom: 15 })
            }
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="h-3 w-3 text-sky-400" />
            <span>Follow UAV</span>
          </button>

          <button
            type="button"
            onClick={() => setFocusTarget({ lat: center.lat, lng: center.lng, zoom: 13 })}
            className="rounded-md border border-slate-700 bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            Reset View
          </button>
        </div>
      </div>

      {/* GeoJSON Layer Toggles Strip */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 bg-[#0D1524] px-4 py-2">
        {layerItems.map((item) => {
          const active = layers[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onToggleLayer(item.key)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'border-slate-600 bg-slate-800/90 text-slate-100'
                  : 'border-slate-800 bg-[#0B111E] text-slate-500 hover:text-slate-300'
              }`}
            >
              <span
                style={{ backgroundColor: active ? item.swatch : '#475569' }}
                className="h-2 w-2 rounded-xs"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Map Settings / Key Config Popover */}
      {showKeySettings && (
        <div className="border-b border-slate-800 bg-[#0D1524] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium text-slate-200">
              <Settings2 className="h-3.5 w-3.5 text-sky-400" />
              <span>Map Engine &amp; Google Maps API Key</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setGoogleAuthFailed(false);
                  onChangeMapEngine('google');
                }}
                disabled={!googleMapsKey.trim() || quotaExceeded}
                className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                  mapEngine === 'google' && !quotaExceeded
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-slate-700 text-slate-300 disabled:opacity-40'
                }`}
              >
                Google Maps JS
              </button>
              <button
                type="button"
                onClick={() => onChangeMapEngine('leaflet')}
                className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                  mapEngine === 'leaflet' || quotaExceeded || !googleMapsKey.trim()
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-slate-700 text-slate-300'
                }`}
              >
                Leaflet Fallback
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setGoogleAuthFailed(false);
              onUpdateGoogleMapsKey(keyDraft.trim());
              if (keyDraft.trim()) onChangeMapEngine('google');
              onCloseKeySettings();
            }}
            className="mt-2.5 flex flex-wrap items-center gap-2"
          >
            <input
              type="password"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="Optional GOOGLE_MAPS_API_KEY override..."
              className="min-w-[220px] flex-1 rounded border border-slate-700 bg-[#0B111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Save Key</span>
            </button>
            <button
              type="button"
              onClick={onCloseKeySettings}
              className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Close
            </button>
          </form>
        </div>
      )}

      {/* Map Viewport (Explicit height required per CF2, isolated stacking context so Leaflet panes stay below modals/tabs) */}
      <div className="relative z-0 isolate h-[460px] w-full overflow-hidden bg-[#070B14] lg:h-[560px]">
        {canUseGoogle ? (
          <APIProvider
            apiKey={googleMapsKey}
            libraries={['marker']}
            language="en"
            region="IN"
          >
            <GoogleApiStatusWatcher onAuthFailure={() => setGoogleAuthFailed(true)} />
            <GoogleMapView
              defaultCenter={center}
              defaultZoom={14}
              mapId="DEMO_MAP_ID"
              mapTypeId={googleMapType}
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <GoogleVectorLayers
                floodExtent={floodExtent}
                zones={zones}
                routes={routes}
                activeFrame={activeFrame}
                layers={layers}
                selectedZoneId={selectedZoneId}
                onSelectZone={onSelectZone}
                focusTarget={focusTarget}
              />

              {/* Active UAV Position Marker */}
              {layers.droneFootprint && (
                <AdvancedMarker
                  position={{ lat: activeFrame.lat, lng: activeFrame.lng }}
                  zIndex={40}
                  title={`${activeFrame.frame_id} @ ${activeFrame.timestamp_s}s`}
                >
                  <div className="h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-400 shadow-lg" />
                </AdvancedMarker>
              )}

              {/* Georeferenced UAV Detections */}
              {layers.uavDetections &&
                detections.map((det) => (
                  <DetectionAdvancedMarker
                    key={det.properties.id}
                    detection={det}
                    isActiveNow={Math.abs(det.properties.timestamp_s - currentTime) <= 2.5}
                    onSelect={onSelectDetection}
                  />
                ))}

              {/* Critical Facilities */}
              {layers.facilitiesAndRoutes &&
                facilities.map((fac) => <FacilityAdvancedMarker key={fac.id} facility={fac} />)}
            </GoogleMapView>
          </APIProvider>
        ) : (
          <LeafletFallbackMap
            center={center}
            floodExtent={floodExtent}
            detections={detections}
            zones={zones}
            facilities={facilities}
            routes={routes}
            activeFrame={activeFrame}
            currentTime={currentTime}
            layers={layers}
            selectedZoneId={selectedZoneId}
            onSelectZone={onSelectZone}
            onSelectDetection={onSelectDetection}
            focusTarget={focusTarget}
            baseTileStyle={leafletTileStyle}
          />
        )}

        {/* Compact Legend Overlay (Bottom-Left) */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-700/80 bg-[#0B111E]/90 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Person
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            Vehicle
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
            Flooded Bldg
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-emerald-500" />
            Passable Route
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 border border-sky-400 bg-sky-400/20" />
            UAV Footprint
          </span>
        </div>

        {/* Selected Zone Quick Readout (Top-Right) */}
        {selectedZone && (
          <div className="absolute top-3 right-3 z-[400] w-64 rounded-md border border-slate-700/90 bg-[#0B111E]/92 p-3 text-xs shadow-xl backdrop-blur-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-semibold text-slate-100">
                #{selectedZone.rank} · {selectedZone.zone_id}
              </span>
              <span
                style={{ color: getPriorityColor(selectedZone.priority_score) }}
                className="font-mono font-semibold tabular-nums"
              >
                Score {selectedZone.priority_score}
              </span>
            </div>
            <div className="mt-0.5 font-medium text-slate-200">{selectedZone.sector_name}</div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
              <span>{selectedZone.people_detected} people</span>
              <span>{selectedZone.mean_water_depth_m.toFixed(2)} m depth</span>
              <span
                className={
                  selectedZone.access_mode === 'boat_or_air'
                    ? 'font-medium text-rose-300'
                    : 'font-medium text-emerald-300'
                }
              >
                {selectedZone.access_mode}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
