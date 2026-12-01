import React, { useState } from 'react';
import { Send, MessageSquare, AlertTriangle, Loader2 } from 'lucide-react';
import type { ChatMessage, LoadedMissionState } from '../types/mission';
import { computeMissionKpis } from '../utils/missionLoader';

interface CommanderQaSidebarProps {
  mission: LoadedMissionState;
}

const PRESET_QUESTIONS = [
  'Which zones are cut off by road and need boats?',
  'Where are the highest clusters of stranded people?',
  'Total boats, ambulances, and teams assigned across top 5 zones?',
];

export const CommanderQaSidebar: React.FC<CommanderQaSidebarProps> = ({ mission }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ready for mission briefing. Ask any operational question — answers are strictly grounded in the loaded recommendations.json, detections.geojson, and flood_extent.geojson.',
      timestamp: 'Standby',
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const buildMissionContext = () => {
    const computedKpis = computeMissionKpis(mission);
    const detectionsSummary = mission.detections.features.map((f) => ({
      id: f.properties.id,
      class: f.properties.class,
      count: f.properties.count ?? 1,
      zone_id: f.properties.zone_id,
      timestamp_s: f.properties.timestamp_s,
      confidence: f.properties.confidence,
      georef_error_m: f.properties.georef_error_m,
      label: f.properties.label,
      coordinates_lat_lng: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
    }));

    const floodPolygons = mission.floodExtent.features.map((f) => ({
      id: f.properties.id,
      severity: f.properties.severity,
      area_km2: f.properties.area_km2,
      estimated_depth_m: f.properties.estimated_depth_m,
      sector_name: f.properties.sector_name,
    }));

    const zones = mission.recommendations.zones.map((z) => ({
      rank: z.rank,
      zone_id: z.zone_id,
      h3_index: z.h3_index,
      sector_name: z.sector_name,
      priority_score: z.priority_score,
      access_mode: z.access_mode,
      assigned_resources: z.assigned_resources,
      people_detected: z.people_detected,
      vehicles_stranded: z.vehicles_stranded,
      flooded_buildings: z.flooded_buildings,
      flooded_area_km2: z.flooded_area_km2,
      mean_water_depth_m: z.mean_water_depth_m,
      nearest_facility: z.nearest_facility,
    }));

    return {
      sources: mission.sources,
      computed_kpis: computedKpis,
      metadata: mission.recommendations.metadata,
      zones,
      facilities: mission.recommendations.facilities,
      passable_routes: mission.recommendations.routes.map((r) => ({
        id: r.id,
        name: r.name,
        corridor_status: r.corridor_status,
        connects_zones: r.connects_zones,
      })),
      sar_flood_polygons: floodPolygons,
      detections_count: detectionsSummary.length,
      detections: detectionsSummary,
    };
  };

  const askQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/gemini/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          context: buildMissionContext(),
          history: nextHistory
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = (await res.json()) as { answer?: string; error?: string; model?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Unable to reach Gemini Q&A service.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.answer!,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          model: data.model,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Failed to query Gemini API.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      id="commander-qa"
      aria-label="Gemini Commander Q&A Sidebar"
      className="flex flex-col rounded-lg border border-slate-800 bg-[#111827]"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-sky-400" />
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Commander Q&amp;A
          </h2>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          gemini-3.8-flash · Grounded
        </span>
      </div>

      {/* Preset Quick Prompts */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800/80 px-3 py-2">
        {PRESET_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isLoading}
            onClick={() => askQuestion(q)}
            className="rounded-md border border-slate-700/80 bg-[#0B111E] px-2.5 py-1 text-left text-[11px] text-slate-300 hover:border-sky-500/60 hover:text-sky-200 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Message Thread */}
      <div className="h-[250px] space-y-3 overflow-y-auto px-4 py-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-lg px-3 py-2.5 text-xs leading-relaxed ${
              msg.role === 'user'
                ? 'ml-6 border border-sky-500/30 bg-sky-950/35 text-slate-100'
                : msg.role === 'error'
                ? 'border border-rose-500/40 bg-rose-950/35 text-rose-200'
                : 'mr-2 border border-slate-800 bg-[#0B111E] text-slate-200'
            }`}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-slate-400">
              <span className="font-medium text-slate-300">
                {msg.role === 'user'
                  ? 'Incident Commander'
                  : msg.role === 'error'
                  ? 'API Error'
                  : 'ISRO DMSP Analyst'}
              </span>
              <span className="font-mono tabular-nums">{msg.timestamp}</span>
            </div>
            {msg.role === 'error' && (
              <div className="mb-1 flex items-center gap-1.5 text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Request failed</span>
              </div>
            )}
            <div className="whitespace-pre-wrap">{msg.text}</div>
          </div>
        ))}

        {isLoading && (
          <div className="mr-2 flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B111E] px-3 py-2.5 text-xs text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
            <span>Querying loaded mission records...</span>
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(input);
        }}
        className="flex items-center gap-2 border-t border-slate-800 px-3 py-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about cut-off zones, boats, detections..."
          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#0B111E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Ask</span>
        </button>
      </form>
    </section>
  );
};
