import React from 'react';
import { Upload, MapPin } from 'lucide-react';

interface TopBarProps {
  onOpenUpload: () => void;
  mapEngine: 'google' | 'leaflet';
  onToggleMapConfig: () => void;
  hasGoogleKey: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenUpload,
  mapEngine,
  onToggleMapConfig,
  hasGoogleKey,
}) => {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#0B111E]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-6 px-4 py-3 sm:px-6">
        {/* Zone 1: Single-line Wordmark */}
        <a
          href="#top"
          className="font-display text-base font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0 sm:text-lg"
        >
          ISRO DMSP · Chennai Flood Command
        </a>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav
          aria-label="Workspace sections"
          className="hidden items-center gap-6 text-sm font-medium text-slate-400 lg:flex"
        >
          <a
            href="#tactical-map"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Tactical Map
          </a>
          <a
            href="#uav-feed"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            UAV Feed
          </a>
          <a
            href="#commander-qa"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Commander Q&amp;A
          </a>
          <a
            href="#dispatch-table"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Dispatch Table
          </a>
        </nav>

        {/* Zone 3: Primary action + Map Config */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleMapConfig}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MapPin className="h-3.5 w-3.5 text-sky-400" />
            <span>
              {mapEngine === 'google' && hasGoogleKey ? 'Google Maps' : 'Leaflet Map'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Load Pipeline Outputs</span>
          </button>
        </div>
      </div>
    </header>
  );
};
