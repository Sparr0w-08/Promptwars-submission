import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SAMPLE_DETECTIONS,
  SAMPLE_FLOOD_EXTENT,
  SAMPLE_RECOMMENDATIONS,
} from './data/sampleMission';
import type {
  DetectionFeature,
  LayerVisibility,
  LoadedMissionState,
  PriorityZone,
} from './types/mission';
import { loadInitialMissionData } from './utils/missionLoader';
import { TopBar } from './components/TopBar';
import { KpiHeader } from './components/KpiHeader';
import { TacticalMapPanel } from './components/TacticalMapPanel';
import { UavVideoPanel } from './components/UavVideoPanel';
import { CommanderQaSidebar } from './components/CommanderQaSidebar';
import { DispatchTable } from './components/DispatchTable';
import { UploadPipelineModal } from './components/UploadPipelineModal';

const ENV_GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

const INITIAL_MISSION: LoadedMissionState = {
  detections: SAMPLE_DETECTIONS,
  floodExtent: SAMPLE_FLOOD_EXTENT,
  recommendations: SAMPLE_RECOMMENDATIONS,
  videoUrl: '/data/mission.mp4',
  sources: {
    detections: 'auto_loaded',
    floodExtent: 'auto_loaded',
    recommendations: 'auto_loaded',
    video: 'auto_loaded',
  },
};

export default function App() {
  const [mission, setMission] = useState<LoadedMissionState>(INITIAL_MISSION);
  const [googleMapsKey, setGoogleMapsKey] = useState<string>(ENV_GOOGLE_MAPS_KEY);
  const [mapEngine, setMapEngine] = useState<'google' | 'leaflet'>(
    ENV_GOOGLE_MAPS_KEY.trim() ? 'google' : 'leaflet'
  );
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [showKeySettings, setShowKeySettings] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [isHydrating, setIsHydrating] = useState(true);

  const [layers, setLayers] = useState<LayerVisibility>({
    sarFlood: true,
    uavDetections: true,
    h3PriorityZones: true,
    facilitiesAndRoutes: true,
    droneFootprint: true,
  });

  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(
    SAMPLE_RECOMMENDATIONS.zones[0]?.zone_id ?? null
  );

  // Synced UAV Video & Timeline Scrubber state (0s - 60s)
  const [currentTime, setCurrentTime] = useState<number>(8);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);

  const duration = mission.recommendations.metadata.duration_s || 60;

  // Listen for Google Maps quota / auth events
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Auto-load /data/* pipeline outputs on startup if present
  useEffect(() => {
    let cancelled = false;
    loadInitialMissionData()
      .then((loaded) => {
        if (cancelled) return;
        setMission(loaded);
        setSelectedZoneId(loaded.recommendations.zones[0]?.zone_id ?? null);
      })
      .finally(() => {
        if (!cancelled) setIsHydrating(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Advance synthetic timeline when playing without an HTML5 video driving updates
  useEffect(() => {
    if (!isPlaying || mission.videoUrl) return;
    const intervalMs = 200;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + (intervalMs / 1000) * playbackSpeed;
        return next >= duration ? 0 : Number(next.toFixed(1));
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, mission.videoUrl, playbackSpeed, duration]);

  const activeFrame = useMemo(() => {
    const frames = mission.recommendations.drone_frames;
    if (!frames.length) {
      return SAMPLE_RECOMMENDATIONS.drone_frames[0];
    }
    let closest = frames[0];
    let bestDiff = Math.abs(frames[0].timestamp_s - currentTime);
    for (let i = 1; i < frames.length; i++) {
      const diff = Math.abs(frames[i].timestamp_s - currentTime);
      if (diff < bestDiff) {
        bestDiff = diff;
        closest = frames[i];
      }
    }
    return closest;
  }, [mission.recommendations.drone_frames, currentTime]);

  const activeDetections = useMemo(() => {
    return mission.detections.features.filter(
      (f) => Math.abs(f.properties.timestamp_s - currentTime) <= 2.5
    );
  }, [mission.detections.features, currentTime]);

  const handleToggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectZone = useCallback(
    (zone: PriorityZone) => {
      setSelectedZoneId(zone.zone_id);
      const matchingDet = mission.detections.features.find(
        (d) => d.properties.zone_id === zone.zone_id
      );
      if (matchingDet) {
        setCurrentTime(matchingDet.properties.timestamp_s);
      }
    },
    [mission.detections.features]
  );

  const handleSelectDetection = useCallback((det: DetectionFeature) => {
    setCurrentTime(det.properties.timestamp_s);
    if (det.properties.zone_id) {
      setSelectedZoneId(det.properties.zone_id);
    }
  }, []);

  const handleUpdateZoneJustification = useCallback(
    (zoneId: string, justification: string) => {
      setMission((prev) => ({
        ...prev,
        recommendations: {
          ...prev.recommendations,
          zones: prev.recommendations.zones.map((z) =>
            z.zone_id === zoneId ? { ...z, justification } : z
          ),
        },
      }));
    },
    []
  );

  const handleApplyMission = useCallback((next: LoadedMissionState) => {
    setMission(next);
    setCurrentTime(0);
    setIsPlaying(false);
    setSelectedZoneId(next.recommendations.zones[0]?.zone_id ?? null);
  }, []);

  const handleResetToSample = useCallback(() => {
    if (mission.videoUrl && mission.videoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(mission.videoUrl);
    }
    setMission(INITIAL_MISSION);
    setCurrentTime(8);
    setIsPlaying(false);
    setSelectedZoneId(SAMPLE_RECOMMENDATIONS.zones[0]?.zone_id ?? null);
  }, [mission.videoUrl]);

  const handleCycleSpeed = useCallback(() => {
    setPlaybackSpeed((prev) => (prev === 1 ? 2 : prev === 2 ? 0.5 : 1));
  }, []);

  return (
    <div id="top" className="min-h-screen bg-[#0B111E] text-slate-100">
      {/* Sticky Google Maps Quota Banner (required when using Demo Key) */}
      {quotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account. Displaying Leaflet fallback map.
          </span>
        </div>
      )}

      <TopBar
        mission={mission}
        onOpenUpload={() => setShowUploadModal(true)}
        mapEngine={mapEngine}
        onToggleMapConfig={() => setShowKeySettings((prev) => !prev)}
        hasGoogleKey={Boolean(googleMapsKey.trim()) && !quotaExceeded}
      />

      <main className="space-y-4">
        <KpiHeader
          mission={mission}
          onOpenUpload={() => setShowUploadModal(true)}
          isHydrating={isHydrating}
        />

        {/* Main Command Grid: Dominant Map + Right Split (UAV Video + Commander Q&A) */}
        <section className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-7 xl:col-span-8">
            <TacticalMapPanel
              center={mission.recommendations.metadata.center}
              floodExtent={mission.floodExtent}
              detections={mission.detections.features}
              zones={mission.recommendations.zones}
              facilities={mission.recommendations.facilities}
              routes={mission.recommendations.routes}
              activeFrame={activeFrame}
              currentTime={currentTime}
              layers={layers}
              onToggleLayer={handleToggleLayer}
              selectedZoneId={selectedZoneId}
              onSelectZone={handleSelectZone}
              onSelectDetection={handleSelectDetection}
              googleMapsKey={googleMapsKey}
              onUpdateGoogleMapsKey={setGoogleMapsKey}
              mapEngine={mapEngine}
              onChangeMapEngine={setMapEngine}
              showKeySettings={showKeySettings}
              onCloseKeySettings={() => setShowKeySettings(false)}
              quotaExceeded={quotaExceeded}
            />
          </div>

          <div className="flex flex-col gap-4 lg:col-span-5 xl:col-span-4">
            <UavVideoPanel
              videoUrl={mission.videoUrl}
              currentTime={currentTime}
              duration={duration}
              isPlaying={isPlaying}
              playbackSpeed={playbackSpeed}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSeek={(t) => setCurrentTime(t)}
              onCycleSpeed={handleCycleSpeed}
              activeFrame={activeFrame}
              activeDetections={activeDetections}
              allDetections={mission.detections.features}
              onSelectDetection={handleSelectDetection}
            />

            <CommanderQaSidebar mission={mission} />
          </div>
        </section>

        <DispatchTable
          mission={mission}
          zones={mission.recommendations.zones}
          detections={mission.detections.features}
          selectedZoneId={selectedZoneId}
          onSelectZone={handleSelectZone}
          onUpdateZoneJustification={handleUpdateZoneJustification}
          missionMetaSummary={{
            mission_id: mission.recommendations.metadata.mission_id,
            gnss_status: mission.recommendations.metadata.gnss_status,
            mean_georef_error_m: mission.recommendations.metadata.mean_georef_error_m,
            total_flooded_area_km2: mission.recommendations.metadata.total_flooded_area_km2,
          }}
        />
      </main>

      <footer className="border-t border-slate-800/80 px-4 py-4 text-center text-xs text-slate-500 sm:px-6">
        ISRO Disaster Management Support Programme (DMSP) Prototype · Chennai Basin Decision-Support
        Interface (Not certified for unassisted life-safety dispatch)
      </footer>

      <UploadPipelineModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        mission={mission}
        onApplyMission={handleApplyMission}
        onResetToSample={handleResetToSample}
      />
    </div>
  );
}
