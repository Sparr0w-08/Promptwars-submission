import React from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import type { LoadedMissionState } from '../types/mission';
import { computeMissionKpis } from '../utils/missionLoader';

interface KpiHeaderProps {
  mission: LoadedMissionState;
  onOpenUpload: () => void;
  isHydrating?: boolean;
}

export const KpiHeader: React.FC<KpiHeaderProps> = ({
  mission,
  onOpenUpload,
  isHydrating = false,
}) => {
  const kpis = computeMissionKpis(mission);
  const meta = mission.recommendations.metadata;

  const isSampleData =
    !isHydrating &&
    mission.sources.recommendations === 'built_in_sample' &&
    mission.sources.detections === 'built_in_sample' &&
    mission.sources.floodExtent === 'built_in_sample';

  return (
    <section
      aria-label="Mission telemetry summary"
      className="mx-auto max-w-[1600px] px-4 pt-4 sm:px-6"
    >
      {/* Sample Data Banner Badge until real files or /data/recommendations.json are loaded */}
      {isSampleData && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/50 bg-amber-400/12 px-4 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>SAMPLE DATA — Load Pipeline Outputs for Live Mission</span>
          </div>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/60 bg-amber-400/20 px-3 py-1 font-medium text-amber-100 hover:bg-amber-400/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Load Pipeline Outputs</span>
          </button>
        </div>
      )}

      {/* Quiet unboxed mission context line */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-slate-200">{meta.mission_id}</span>
          <span aria-hidden="true">·</span>
          <span>{meta.region_name}</span>
          <span aria-hidden="true">·</span>
          <span>{meta.sar_source}</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span>{meta.acquisition_window}</span>
          <span aria-hidden="true">·</span>
          <span className={isSampleData ? 'text-amber-300' : 'text-emerald-400'}>
            {mission.sources.recommendations === 'uploaded'
              ? 'Live Pipeline Upload'
              : mission.sources.recommendations === 'auto_loaded'
              ? 'Auto-Loaded /data'
              : 'Built-in Sample Dataset'}
          </span>
        </div>
      </div>

      {/* 5-Column KPI Strip (all computed directly in JS from loaded GeoJSON/JSON) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {/* 1. People Detected */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3">
          <div className="text-xs font-medium text-slate-400">People Detected</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
              {kpis.peopleDetected}
            </span>
            <span className="text-xs text-amber-400 tabular-nums">
              {kpis.totalDetections} total objects
            </span>
          </div>
        </div>

        {/* 2. Flooded Area (km2) */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3">
          <div className="text-xs font-medium text-slate-400">Flooded Area (SAR)</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
              {kpis.floodedAreaKm2.toFixed(2)}{' '}
              <span className="text-sm font-normal text-slate-400">km²</span>
            </span>
            <span className="text-xs text-sky-400 tabular-nums">
              {kpis.sarPolygonCount} SAR polygons
            </span>
          </div>
        </div>

        {/* 3. Boat / Air-Only Zones */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3">
          <div className="text-xs font-medium text-slate-400">Boat / Air-Only Zones</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-rose-400 tabular-nums">
              {kpis.boatOrAirZones}
              <span className="text-sm font-normal text-slate-500"> / {kpis.totalZones}</span>
            </span>
            <span className="text-xs text-rose-300">Road Cut Off</span>
          </div>
        </div>

        {/* 4. NavIC + GPS GNSS Status */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3">
          <div className="text-xs font-medium text-slate-400">NavIC + GPS GNSS Status</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-semibold text-emerald-400 truncate">
              {kpis.gnssStatus}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
            {kpis.gnssConstellation}
          </div>
        </div>

        {/* 5. Georeferencing Accuracy */}
        <div className="col-span-2 rounded-lg border border-slate-800 bg-[#111827] px-4 py-3 sm:col-span-1">
          <div className="text-xs font-medium text-slate-400">Georeferencing Accuracy</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
              {kpis.meanGeorefErrorM !== null ? (
                <>
                  {kpis.meanGeorefErrorM.toFixed(2)}{' '}
                  <span className="text-sm font-normal text-slate-400">m</span>
                </>
              ) : (
                'N/A'
              )}
            </span>
            <span
              className={`text-xs font-medium ${
                kpis.targetMet === null
                  ? 'text-slate-400'
                  : kpis.targetMet
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {kpis.targetMet === null
                ? 'Not in GeoJSON'
                : kpis.targetMet
                ? 'Target ≤ 10 m Met'
                : 'Exceeds 10 m Target'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
