import React, { useMemo, useState } from 'react';
import { Search, RefreshCw, Navigation, Anchor, Truck, Users, Download } from 'lucide-react';
import type { AccessMode, DetectionFeature, LoadedMissionState, PriorityZone } from '../types/mission';
import { getPriorityColor } from '../utils/missionLoader';
import { downloadDispatchCsv, downloadDispatchJson } from '../utils/exportDownloads';

interface DispatchTableProps {
  mission: LoadedMissionState;
  zones: PriorityZone[];
  detections: DetectionFeature[];
  selectedZoneId: string | null;
  onSelectZone: (zone: PriorityZone) => void;
  onUpdateZoneJustification: (zoneId: string, justification: string) => void;
  missionMetaSummary: Record<string, unknown>;
}

export const DispatchTable: React.FC<DispatchTableProps> = ({
  mission,
  zones,
  detections,
  selectedZoneId,
  onSelectZone,
  onUpdateZoneJustification,
  missionMetaSummary,
}) => {
  const [accessFilter, setAccessFilter] = useState<'all' | AccessMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [regenError, setRegenError] = useState<string | null>(null);

  const filteredZones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return zones.filter((z) => {
      if (accessFilter !== 'all' && z.access_mode !== accessFilter) return false;
      if (!q) return true;
      return (
        z.zone_id.toLowerCase().includes(q) ||
        z.sector_name.toLowerCase().includes(q) ||
        z.h3_index.toLowerCase().includes(q) ||
        z.justification.toLowerCase().includes(q)
      );
    });
  }, [zones, accessFilter, searchQuery]);

  const handleRegenerate = async (e: React.MouseEvent, zone: PriorityZone) => {
    e.stopPropagation();
    setRegeneratingId(zone.zone_id);
    setRegenError(null);

    try {
      const detectionsInZone = detections
        .filter((d) => d.properties.zone_id === zone.zone_id)
        .map((d) => d.properties);

      const res = await fetch('/api/gemini/explain-zone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zone: {
            rank: zone.rank,
            zone_id: zone.zone_id,
            h3_index: zone.h3_index,
            sector_name: zone.sector_name,
            priority_score: zone.priority_score,
            access_mode: zone.access_mode,
            assigned_resources: zone.assigned_resources,
            people_detected: zone.people_detected,
            vehicles_stranded: zone.vehicles_stranded,
            flooded_buildings: zone.flooded_buildings,
            flooded_area_km2: zone.flooded_area_km2,
            mean_water_depth_m: zone.mean_water_depth_m,
            nearest_facility: zone.nearest_facility,
          },
          detectionsInZone,
          missionMeta: missionMetaSummary,
        }),
      });

      const data = (await res.json()) as { justification?: string; error?: string };
      if (!res.ok || !data.justification) {
        throw new Error(data.error || 'Failed to regenerate explanation.');
      }

      onUpdateZoneJustification(zone.zone_id, data.justification);
    } catch (err) {
      setRegenError(
        err instanceof Error ? err.message : 'Unable to regenerate Gemini justification.'
      );
    } finally {
      setRegeneratingId(null);
    }
  };

  return (
    <section
      id="dispatch-table"
      aria-label="Priority Dispatch Queue and AI Explainer"
      className="mx-auto max-w-[1600px] px-4 pb-8 sm:px-6"
    >
      <div className="rounded-lg border border-slate-800 bg-[#111827]">
        {/* Table Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Priority Dispatch Queue &amp; Gemini AI Explainer
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Click any zone row to focus the tactical map and inspect grounded dispatch rationale.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadDispatchJson(mission)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B111E] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                <span>Dispatch JSON</span>
              </button>
              <button
                type="button"
                onClick={() => downloadDispatchCsv(mission)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B111E] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                <span>Dispatch CSV</span>
              </button>
            </div>

            {/* Segmented Access Mode Filter */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B111E] p-1">
              <button
                type="button"
                onClick={() => setAccessFilter('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  accessFilter === 'all'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({zones.length})
              </button>
              <button
                type="button"
                onClick={() => setAccessFilter('boat_or_air')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  accessFilter === 'boat_or_air'
                    ? 'bg-rose-500/20 text-rose-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Boat / Air Only
              </button>
              <button
                type="button"
                onClick={() => setAccessFilter('road')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  accessFilter === 'road'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Road Accessible
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter zone or sector..."
                className="w-48 rounded-lg border border-slate-700 bg-[#0B111E] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none sm:w-56"
              />
            </div>
          </div>
        </div>

        {regenError && (
          <div className="border-b border-rose-500/30 bg-rose-950/35 px-4 py-2 text-xs text-rose-200">
            {regenError}
          </div>
        )}

        {/* Responsive Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0D1524] text-slate-400">
                <th className="px-4 py-2.5 font-medium">Rank</th>
                <th className="px-4 py-2.5 font-medium">Zone ID &amp; Sector</th>
                <th className="px-4 py-2.5 font-medium text-right">Priority Score</th>
                <th className="px-4 py-2.5 font-medium">Access Mode</th>
                <th className="px-4 py-2.5 font-medium">Assigned Resources</th>
                <th className="px-4 py-2.5 font-medium">Gemini AI Explainer (Grounded)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredZones.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No priority zones match the current filter.
                  </td>
                </tr>
              ) : (
                filteredZones.map((zone) => {
                  const isSelected = selectedZoneId === zone.zone_id;
                  const scoreColor = getPriorityColor(zone.priority_score);
                  return (
                    <tr
                      key={zone.zone_id}
                      onClick={() => onSelectZone(zone)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-950/35 hover:bg-sky-950/45'
                          : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3 align-top font-mono font-semibold text-slate-200 tabular-nums">
                        #{zone.rank}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-slate-100">{zone.sector_name}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                          <span>{zone.zone_id}</span>
                          <span aria-hidden="true">·</span>
                          <span>H3 {zone.h3_index.slice(0, 9)}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                          {zone.people_detected} people · {zone.mean_water_depth_m.toFixed(2)} m depth ·{' '}
                          {zone.flooded_area_km2.toFixed(2)} km²
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            style={{ color: scoreColor }}
                            className="font-mono text-sm font-semibold tabular-nums"
                          >
                            {zone.priority_score} / 100
                          </span>
                          <div className="h-1.5 w-20 overflow-hidden rounded-xs bg-slate-800">
                            <div
                              style={{
                                width: `${zone.priority_score}%`,
                                backgroundColor: scoreColor,
                              }}
                              className="h-full"
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        {zone.access_mode === 'boat_or_air' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-rose-300">
                            <Anchor className="h-3.5 w-3.5 text-rose-400" />
                            <span>boat_or_air</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                            <Navigation className="h-3.5 w-3.5 text-emerald-400" />
                            <span>road</span>
                          </span>
                        )}
                        <div className="mt-1 text-[11px] text-slate-400 max-w-[170px] truncate">
                          {zone.nearest_facility}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top whitespace-nowrap font-mono tabular-nums text-slate-200">
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex items-center gap-1.5">
                            <Anchor className="h-3 w-3 text-sky-400" />
                            {zone.assigned_resources.boats} boats
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Truck className="h-3 w-3 text-amber-400" />
                            {zone.assigned_resources.ambulances} ambulances
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Users className="h-3 w-3 text-emerald-400" />
                            {zone.assigned_resources.teams} teams
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top max-w-md">
                        <p className="leading-relaxed text-slate-300">{zone.justification}</p>
                        <button
                          type="button"
                          onClick={(e) => handleRegenerate(e, zone)}
                          disabled={regeneratingId === zone.zone_id}
                          className="mt-2 inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:border-sky-500/60 hover:text-sky-200 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${
                              regeneratingId === zone.zone_id ? 'animate-spin' : ''
                            }`}
                          />
                          <span>
                            {regeneratingId === zone.zone_id
                              ? 'Generating...'
                              : 'Refresh via Gemini'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
