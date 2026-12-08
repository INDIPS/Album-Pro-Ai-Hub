import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { AlbumSpread, PhotoAsset } from '../types/studio';
import { loadStudioImage, renderSpreadToCanvas } from '../engine/imageProcessor';

interface FlipbookPreviewProps {
  spreads: AlbumSpread[];
  photos: PhotoAsset[];
  projectName: string;
  albumFormat: string;
}

export const FlipbookPreview: React.FC<FlipbookPreviewProps> = ({
  spreads,
  photos,
  projectName,
  albumFormat,
}) => {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [flipDirection, setFlipDirection] = useState<'idle' | 'next' | 'prev'>('idle');
  const [isPlaying, setIsPlaying] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);

  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of photos) m.set(p.id, p);
    return m;
  }, [photos]);

  const timerRef = useRef<number | null>(null);

  // Render each spread to an offscreen snapshot URL for crisp 3D CSS perspective page-turning
  useEffect(() => {
    let active = true;
    const renderAll = async () => {
      const srcs = new Set<string>();
      for (const sp of spreads) {
        for (const el of sp.elements) {
          if (el.type === 'photo' && el.photoId) {
            const p = photosMap.get(el.photoId);
            if (p?.src) srcs.add(p.src);
          }
        }
      }
      await Promise.all(Array.from(srcs).map((s) => loadStudioImage(s).catch(() => null)));
      if (!active) return;

      const urls = spreads.map((sp) => {
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = 600;
        renderSpreadToCanvas(c, sp, photosMap, { highResExport: false });
        return c.toDataURL('image/jpeg', 0.9);
      });
      if (active) setImageUrls(urls);
    };
    void renderAll();
    return () => {
      active = false;
    };
  }, [spreads, photosMap]);

  const turnPage = (dir: 'next' | 'prev') => {
    if (dir === 'next' && currentIdx < spreads.length - 1) {
      setFlipDirection('next');
      window.setTimeout(() => {
        setCurrentIdx((i) => Math.min(spreads.length - 1, i + 1));
        setFlipDirection('idle');
      }, 360);
    } else if (dir === 'prev' && currentIdx > 0) {
      setFlipDirection('prev');
      window.setTimeout(() => {
        setCurrentIdx((i) => Math.max(0, i - 1));
        setFlipDirection('idle');
      }, 360);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') turnPage('next');
      if (e.key === 'ArrowLeft') turnPage('prev');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      setCurrentIdx((prev) => (prev + 1 >= spreads.length ? 0 : prev + 1));
    }, 2800);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isPlaying, spreads.length]);

  const activeUrl = imageUrls[currentIdx];
  const nextUrl = imageUrls[Math.min(spreads.length - 1, currentIdx + 1)];
  const currentSpread = spreads[currentIdx] ?? spreads[0];

  return (
    <div className="flex-1 bg-[#0B0D10] flex flex-col items-center justify-center p-8 overflow-hidden select-none">
      <div className="mb-6 text-center space-y-1">
        <h1 className="font-serif italic text-2xl text-[#E8ECF2]">{projectName}</h1>
        <p className="text-xs font-mono tabular-nums text-[#8A95A5]">
          {albumFormat} · Spread {currentIdx + 1} of {spreads.length} (Pages {currentIdx * 2 + 1}–
          {currentIdx * 2 + 2})
        </p>
      </div>

      {/* 3D Layflat Book Stage */}
      <div className="flipbook-stage relative w-full max-w-[960px] aspect-[2/1] flex items-center justify-center">
        {/* Leather book cover backing */}
        <div className="relative w-full h-full rounded-md bg-[#181B22] p-2.5 shadow-[0_36px_80px_rgba(0,0,0,0.85)] ring-1 ring-[#2E3545]">
          <div className="relative w-full h-full overflow-hidden rounded-[2px] bg-[#101319]">
            {/* Underlying next spread preview */}
            {nextUrl && (
              <img
                src={nextUrl}
                alt="Next spread"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

            {/* Current spread left half */}
            {activeUrl && (
              <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                <img
                  src={activeUrl}
                  alt={`Spread ${currentIdx + 1} left page`}
                  className="w-[200%] max-w-none h-full object-cover object-left"
                />
              </div>
            )}

            {/* Turning Right Leaf with 3D Perspective Rotation */}
            {activeUrl && (
              <div
                style={{
                  transformOrigin: 'left center',
                  transform:
                    flipDirection === 'next'
                      ? 'rotateY(-165deg)'
                      : flipDirection === 'prev'
                        ? 'rotateY(18deg)'
                        : 'rotateY(0deg)',
                }}
                className="flipbook-leaf absolute inset-y-0 right-0 w-1/2 overflow-hidden shadow-[-8px_0_24px_rgba(0,0,0,0.45)]"
              >
                <div className="flipbook-face w-full h-full">
                  <img
                    src={activeUrl}
                    alt={`Spread ${currentIdx + 1} right page`}
                    className="w-[200%] max-w-none h-full object-cover -translate-x-1/2"
                  />
                </div>
              </div>
            )}

            {/* Realistic Center Layflat Spine Shadow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-12 bg-gradient-to-r from-transparent via-black/35 to-transparent"
            />
          </div>
        </div>
      </div>

      {/* Flipbook Controls */}
      <div className="mt-7 flex items-center gap-3">
        <button
          type="button"
          onClick={() => turnPage('prev')}
          disabled={currentIdx === 0}
          aria-label="Previous spread"
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#161A22] hover:bg-[#1F2532] border border-[#2A3140] text-xs font-medium text-[#E8ECF2] disabled:opacity-35 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Previous</span>
        </button>

        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          aria-label={isPlaying ? 'Pause slideshow' : 'Auto-play flipbook'}
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold transition-colors"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isPlaying ? 'Pause' : 'Play Flipbook'}</span>
        </button>

        <button
          type="button"
          onClick={() => turnPage('next')}
          disabled={currentIdx >= spreads.length - 1}
          aria-label="Next spread"
          className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#161A22] hover:bg-[#1F2532] border border-[#2A3140] text-xs font-medium text-[#E8ECF2] disabled:opacity-35 transition-colors"
        >
          <span>Next</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <p className="mt-3 text-[11px] text-[#6E7A8E]">
        {currentSpread?.title} · Use Left / Right arrow keys to turn spreads
      </p>
    </div>
  );
};
