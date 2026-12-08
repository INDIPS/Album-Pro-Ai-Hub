import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type { AlbumSpread, PhotoAsset, PhotoElement } from '../types/studio';
import { calculateEffectiveDpi } from '../engine/albumEngine';
import { loadStudioImage, renderSpreadToCanvas } from '../engine/imageProcessor';

interface MiniSpreadThumbProps {
  spread: AlbumSpread;
  photosMap: Map<string, PhotoAsset>;
}

export const MiniSpreadThumb: React.FC<MiniSpreadThumbProps> = ({ spread, photosMap }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [loadedTick, setLoadedTick] = useState(0);

  useEffect(() => {
    let active = true;
    const srcs: string[] = [];
    for (const el of spread.elements) {
      if (el.type === 'photo' && el.photoId) {
        const asset = photosMap.get(el.photoId);
        if (asset?.src) srcs.push(asset.src);
      }
    }
    if (srcs.length === 0) return;
    Promise.all(srcs.map((s) => loadStudioImage(s).catch(() => null))).then(() => {
      if (active) setLoadedTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, [spread, photosMap]);

  useEffect(() => {
    if (!ref.current) return;
    renderSpreadToCanvas(ref.current, spread, photosMap, { highResExport: false });
  }, [spread, photosMap, loadedTick]);

  return (
    <canvas
      ref={ref}
      width={240}
      height={120}
      className="w-full h-full block rounded-[2px]"
    />
  );
};

interface TimelineStripProps {
  spreads: AlbumSpread[];
  activeSpreadId: string;
  photos: PhotoAsset[];
  spreadWidthInches: number;
  spreadHeightInches: number;
  onSelectSpread: (id: string) => void;
  onAddSpread: () => void;
  onDuplicateSpread: (id: string) => void;
  onDeleteSpread: (id: string) => void;
  onReorderSpread: (index: number, direction: -1 | 1) => void;
  onShuffleSpread: (id: string) => void;
}

export const TimelineStrip: React.FC<TimelineStripProps> = ({
  spreads,
  activeSpreadId,
  photos,
  spreadWidthInches,
  spreadHeightInches,
  onSelectSpread,
  onAddSpread,
  onDuplicateSpread,
  onDeleteSpread,
  onReorderSpread,
  onShuffleSpread,
}) => {
  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of photos) m.set(p.id, p);
    return m;
  }, [photos]);

  return (
    <section
      aria-label="Album Page Timeline Strip"
      className="h-[138px] shrink-0 bg-[#101319] border-t border-[#232833] px-4 py-2.5 flex items-center gap-3 overflow-x-auto select-none"
    >
      {spreads.map((spread, idx) => {
        const isActive = spread.id === activeSpreadId;
        const hasLowDpi = spread.elements
          .filter((e): e is PhotoElement => e.type === 'photo' && Boolean(e.photoId))
          .some((el) => {
            const dpi = calculateEffectiveDpi(
              el,
              photosMap.get(el.photoId!),
              spreadWidthInches,
              spreadHeightInches
            );
            return dpi.status !== 'optimal';
          });

        const pageStart = idx * 2 + 1;
        const pageEnd = pageStart + 1;

        return (
          <div
            key={spread.id}
            className={`group shrink-0 w-[166px] rounded-md border p-1.5 transition-colors flex flex-col gap-1.5 ${
              isActive
                ? 'bg-[#1A1F2B] border-[#E5A93C]'
                : 'bg-[#141820] border-[#232936] hover:border-[#374053]'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelectSpread(spread.id)}
              aria-label={`Select Spread ${idx + 1}, Pages ${pageStart} to ${pageEnd}`}
              className="relative w-full aspect-[2/1] overflow-hidden rounded-[2px] ring-1 ring-black/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93C]"
            >
              <MiniSpreadThumb spread={spread} photosMap={photosMap} />
              {hasLowDpi && (
                <span
                  title="Contains low-DPI photo"
                  className="absolute top-1 right-1 p-0.5 rounded bg-[#DC2626] text-white"
                >
                  <AlertTriangle className="w-2.5 h-2.5" />
                </span>
              )}
            </button>

            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="font-mono tabular-nums text-[#CBD5E1] font-medium whitespace-nowrap">
                P{pageStart}–{pageEnd}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onReorderSpread(idx, -1)}
                  aria-label={`Move Spread ${idx + 1} left`}
                  className="p-0.5 text-[#7A8599] hover:text-[#E8ECF2] disabled:opacity-30"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === spreads.length - 1}
                  onClick={() => onReorderSpread(idx, 1)}
                  aria-label={`Move Spread ${idx + 1} right`}
                  className="p-0.5 text-[#7A8599] hover:text-[#E8ECF2] disabled:opacity-30"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onShuffleSpread(spread.id)}
                  aria-label={`Shuffle layout on Spread ${idx + 1}`}
                  className="p-0.5 text-[#7A8599] hover:text-[#E5A93C]"
                >
                  <Shuffle className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateSpread(spread.id)}
                  aria-label={`Duplicate Spread ${idx + 1}`}
                  className="p-0.5 text-[#7A8599] hover:text-[#E8ECF2]"
                >
                  <Copy className="w-3 h-3" />
                </button>
                {spreads.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteSpread(spread.id)}
                    aria-label={`Delete Spread ${idx + 1}`}
                    className="p-0.5 text-[#7A8599] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* Add Blank Spread Button */}
      <button
        type="button"
        onClick={onAddSpread}
        className="shrink-0 w-[124px] h-[108px] rounded-md border border-dashed border-[#2F3747] hover:border-[#E5A93C] bg-[#13171F] hover:bg-[#191E2A] flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#E5A93C] transition-colors"
      >
        <Plus className="w-5 h-5" />
        <span>Add Spread</span>
      </button>
    </section>
  );
};
