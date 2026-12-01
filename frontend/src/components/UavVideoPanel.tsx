import React, { useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, Crosshair } from 'lucide-react';
import type { DetectionFeature, DroneFrame } from '../types/mission';

interface UavVideoPanelProps {
  videoUrl: string | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackSpeed: number;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onCycleSpeed: () => void;
  activeFrame: DroneFrame;
  activeDetections: DetectionFeature[];
  allDetections: DetectionFeature[];
  onSelectDetection: (det: DetectionFeature) => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  person: '#F43F5E',
  vehicle: '#F59E0B',
  flooded_building: '#38BDF8',
};

export const UavVideoPanel: React.FC<UavVideoPanelProps> = ({
  videoUrl,
  currentTime,
  duration,
  isPlaying,
  playbackSpeed,
  onTogglePlay,
  onSeek,
  onCycleSpeed,
  activeFrame,
  activeDetections,
  allDetections,
  onSelectDetection,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync HTML5 video element when real mission.mp4 is loaded
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    vid.playbackRate = playbackSpeed;
    if (Math.abs(vid.currentTime - currentTime) > 0.45) {
      vid.currentTime = currentTime;
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [videoUrl, currentTime, isPlaying, playbackSpeed]);

  // Draw crisp synthetic aerial EO/SAR HUD frame when no .mp4 is present
  useEffect(() => {
    if (videoUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Base aerial water/urban terrain synthesis synced to frame lat/lng
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#0E1B2E');
    grad.addColorStop(0.55, '#13283F');
    grad.addColorStop(1, '#091423');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Simulated floodwater sheen patches moving smoothly with timestamp t
    const shiftX = (currentTime * 11) % w;
    const shiftY = (currentTime * 6) % h;
    ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
    ctx.beginPath();
    ctx.ellipse((w * 0.42 - shiftX * 0.25 + w) % w, h * 0.55, 160, 75, 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(239, 68, 68, 0.10)';
    ctx.beginPath();
    ctx.ellipse((w * 0.65 - shiftX * 0.15 + w) % w, h * 0.38, 120, 58, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Urban street grid / rooftop geometry drifting under UAV camera
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    const gridStep = 48;
    const offX = -(shiftX % gridStep);
    const offY = -(shiftY % gridStep);
    for (let x = offX; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = offY; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Subtle rooftop polygons for visual spatial grounding
    ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
    for (let i = 0; i < 7; i++) {
      const rx = ((i * 117 + w - shiftX * 0.8) % (w + 80)) - 40;
      const ry = ((i * 67 + 42) % (h - 70)) + 20;
      ctx.fillRect(rx, ry, 54, 34);
      ctx.strokeRect(rx, ry, 54, 34);
    }

    // Center reticle
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, h / 2);
    ctx.lineTo(w / 2 + 14, h / 2);
    ctx.moveTo(w / 2, h / 2 - 14);
    ctx.lineTo(w / 2, h / 2 + 14);
    ctx.stroke();
  }, [videoUrl, currentTime]);

  return (
    <section
      id="uav-feed"
      aria-label="Synced UAV Video and Timeline Scrubber"
      className="flex flex-col rounded-lg border border-slate-800 bg-[#111827]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Crosshair className="h-4 w-4 text-sky-400" />
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Synced UAV Feed · {activeFrame.frame_id}
          </h2>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
          <span>ALT {activeFrame.altitude_m.toFixed(0)} m</span>
          <span aria-hidden="true">·</span>
          <span>HDG {activeFrame.heading_deg.toFixed(0)}°</span>
        </div>
      </div>

      {/* Video / Synthetic Aerial Frame Viewport */}
      <div className="relative aspect-video w-full overflow-hidden bg-[#070B14]">
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            muted
            playsInline
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (isPlaying) onSeek(Math.min(duration, v.currentTime));
            }}
            className="h-full w-full object-cover"
          />
        ) : (
          <canvas ref={canvasRef} width={640} height={360} className="h-full w-full object-cover" />
        )}

        {/* Active Detections Bounding-Box Overlay */}
        <div className="pointer-events-none absolute inset-0">
          {activeDetections.map((det) => {
            const box = det.properties.bbox ?? [0.35, 0.35, 0.14, 0.14];
            const color = CATEGORY_COLORS[det.properties.class] ?? '#38BDF8';
            return (
              <button
                key={det.properties.id}
                type="button"
                onClick={() => onSelectDetection(det)}
                style={{
                  left: `${box[0] * 100}%`,
                  top: `${box[1] * 100}%`,
                  width: `${box[2] * 100}%`,
                  height: `${box[3] * 100}%`,
                  borderColor: color,
                }}
                className="pointer-events-auto absolute border-2 bg-black/15 text-left transition-transform hover:scale-[1.03] cursor-pointer"
                title={det.properties.label || det.properties.class}
              >
                <span
                  style={{ backgroundColor: color }}
                  className="absolute -top-5 left-0 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-950 whitespace-nowrap"
                >
                  {det.properties.class} {(det.properties.confidence * 100).toFixed(0)}%
                </span>
              </button>
            );
          })}
        </div>

        {/* Bottom Scrim Telemetry Readout */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 py-2 font-mono text-[11px] text-slate-200 tabular-nums">
          <span>
            {activeFrame.lat.toFixed(5)}°N, {activeFrame.lng.toFixed(5)}°E
          </span>
          <span>
            {activeDetections.length} active detection{activeDetections.length === 1 ? '' : 's'} · err{' '}
            {activeFrame.georef_error_m.toFixed(1)} m
          </span>
        </div>
      </div>

      {/* Controls & 0-60s Scrubber */}
      <div className="space-y-2.5 border-t border-slate-800 px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => onSeek(0)}
              className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Restart timeline"
              title="Restart timeline"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              className="rounded-md border border-slate-700 px-2.5 py-1 font-mono text-xs text-slate-200 hover:bg-slate-800 cursor-pointer tabular-nums"
            >
              {playbackSpeed}x
            </button>
          </div>

          <div className="font-mono text-xs text-slate-300 tabular-nums">
            t = {currentTime.toFixed(1)}s / {duration}s
          </div>
        </div>

        {/* Scrubber Track with Detection Tick Marks */}
        <div className="relative pt-1">
          <div className="relative h-2 w-full">
            {allDetections.map((d) => {
              const pct = Math.min(100, Math.max(0, (d.properties.timestamp_s / duration) * 100));
              const col = CATEGORY_COLORS[d.properties.class] ?? '#38BDF8';
              return (
                <span
                  key={d.properties.id}
                  style={{ left: `${pct}%`, backgroundColor: col }}
                  className="pointer-events-none absolute top-0 h-2 w-1 -translate-x-1/2 rounded-xs opacity-80"
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.5}
            value={currentTime}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="UAV mission timeline scrubber"
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>
      </div>
    </section>
  );
};
