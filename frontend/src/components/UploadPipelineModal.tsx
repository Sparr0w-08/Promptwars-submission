import React, { useState } from 'react';
import { X, Upload, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import type { LoadedMissionState } from '../types/mission';
import {
  normalizeDetectionsGeoJSON,
  normalizeFloodExtentGeoJSON,
  normalizeRecommendations,
} from '../utils/missionLoader';

interface UploadPipelineModalProps {
  isOpen: boolean;
  onClose: () => void;
  mission: LoadedMissionState;
  onApplyMission: (next: LoadedMissionState) => void;
  onResetToSample: () => void;
}

export const UploadPipelineModal: React.FC<UploadPipelineModalProps> = ({
  isOpen,
  onClose,
  mission,
  onApplyMission,
  onResetToSample,
}) => {
  const [detectionsFile, setDetectionsFile] = useState<File | null>(null);
  const [floodFile, setFloodFile] = useState<File | null>(null);
  const [recsFile, setRecsFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  if (!isOpen) return null;

  const handleBulkDrop = (files: FileList | null) => {
    if (!files) return;
    setError(null);
    Array.from(files).forEach((file) => {
      const lower = file.name.toLowerCase();
      if (lower.includes('detection')) {
        setDetectionsFile(file);
      } else if (lower.includes('flood')) {
        setFloodFile(file);
      } else if (lower.includes('recommend')) {
        setRecsFile(file);
      } else if (lower.endsWith('.mp4') || lower.endsWith('.webm')) {
        setVideoFile(file);
      }
    });
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detectionsFile && !floodFile && !recsFile && !videoFile) {
      setError('Select at least one pipeline output file to load.');
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      let nextDetections = mission.detections;
      let nextDetectionsSource = mission.sources.detections;
      if (detectionsFile) {
        const parsed = JSON.parse(await detectionsFile.text());
        nextDetections = normalizeDetectionsGeoJSON(parsed);
        nextDetectionsSource = 'uploaded';
      }

      let nextFlood = mission.floodExtent;
      let nextFloodSource = mission.sources.floodExtent;
      if (floodFile) {
        const parsed = JSON.parse(await floodFile.text());
        nextFlood = normalizeFloodExtentGeoJSON(parsed);
        nextFloodSource = 'uploaded';
      }

      let nextRecs = mission.recommendations;
      let nextRecsSource = mission.sources.recommendations;
      if (recsFile) {
        const parsed = JSON.parse(await recsFile.text());
        nextRecs = normalizeRecommendations(parsed);
        nextRecsSource = 'uploaded';
      }

      let nextVideoUrl = mission.videoUrl;
      let nextVideoSource = mission.sources.video;
      if (videoFile) {
        if (mission.videoUrl && mission.videoUrl.startsWith('blob:')) {
          URL.revokeObjectURL(mission.videoUrl);
        }
        nextVideoUrl = URL.createObjectURL(videoFile);
        nextVideoSource = 'uploaded';
      }

      onApplyMission({
        detections: nextDetections,
        floodExtent: nextFlood,
        recommendations: nextRecs,
        videoUrl: nextVideoUrl,
        sources: {
          detections: nextDetectionsSource,
          floodExtent: nextFloodSource,
          recommendations: nextRecsSource,
          video: nextVideoSource,
        },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse pipeline files.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 id="upload-modal-title" className="font-display text-lg font-semibold text-slate-50">
              Load Pipeline Outputs
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Import Python backend outputs or drop multiple files together.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleApply} className="space-y-4 p-6">
          {/* Multi-file dropzone */}
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-700 bg-[#0B111E] px-4 py-5 text-center hover:border-sky-500/70 transition-colors">
            <Upload className="h-5 w-5 text-sky-400" />
            <span className="mt-2 text-sm font-medium text-slate-200">
              Select multiple pipeline files at once
            </span>
            <span className="mt-1 text-xs text-slate-400">
              detections.geojson · flood_extent.geojson · recommendations.json · mission.mp4
            </span>
            <input
              type="file"
              multiple
              accept=".geojson,.json,.mp4,.webm"
              className="hidden"
              onChange={(e) => handleBulkDrop(e.target.files)}
            />
          </label>

          {/* Individual file slots */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0B111E] p-3 cursor-pointer hover:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-slate-200">
                  detections.geojson
                </span>
                {detectionsFile && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <span className="mt-1 truncate text-xs text-slate-400">
                {detectionsFile ? detectionsFile.name : 'UAV object detections'}
              </span>
              <input
                type="file"
                accept=".geojson,.json"
                className="hidden"
                onChange={(e) => setDetectionsFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <label className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0B111E] p-3 cursor-pointer hover:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-slate-200">
                  flood_extent.geojson
                </span>
                {floodFile && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <span className="mt-1 truncate text-xs text-slate-400">
                {floodFile ? floodFile.name : 'Sentinel-1 SAR polygons'}
              </span>
              <input
                type="file"
                accept=".geojson,.json"
                className="hidden"
                onChange={(e) => setFloodFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <label className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0B111E] p-3 cursor-pointer hover:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-slate-200">
                  recommendations.json
                </span>
                {recsFile && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <span className="mt-1 truncate text-xs text-slate-400">
                {recsFile ? recsFile.name : 'H3 zones & dispatch plan'}
              </span>
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => setRecsFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <label className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0B111E] p-3 cursor-pointer hover:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-slate-200">
                  mission.mp4 (Optional)
                </span>
                {videoFile && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <span className="mt-1 truncate text-xs text-slate-400">
                {videoFile ? videoFile.name : 'Synced UAV flight video'}
              </span>
              <input
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => {
                onResetToSample();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset to Built-in Chennai Demo</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessing}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
              >
                {isProcessing ? 'Loading...' : 'Apply Pipeline Data'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
