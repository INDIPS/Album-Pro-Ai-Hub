import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Crosshair,
  ImagePlus,
  Replace,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AlbumSpread,
  CanvasElement,
  CollaboratorPresence,
  PhotoAsset,
  PhotoElement,
  PrintGuideSettings,
} from '../types/studio';
import {
  calculateEffectiveDpi,
  snapElementPosition,
  type SnapGuide,
} from '../engine/albumEngine';
import { loadStudioImage, renderSpreadToCanvas } from '../engine/imageProcessor';

interface StudioCanvasProps {
  spread: AlbumSpread;
  photos: PhotoAsset[];
  spreadWidthInches: number;
  spreadHeightInches: number;
  selectedElementId: string | null;
  guides: PrintGuideSettings;
  zoomPct: number;
  compareMode: boolean;
  healToolMode: 'none' | 'heal' | 'erase';
  healBrushRadius: number;
  peers: CollaboratorPresence[];
  onSelectElement: (id: string | null) => void;
  onUpdateElement: (elementId: string, patch: Partial<CanvasElement>, commitLabel?: string) => void;
  onDropPhotoOnSlot: (slotId: string, photoId: string) => void;
  onDropPhotoAnywhere: (photoId: string, xPct: number, yPct: number) => void;
  onAddPhotoBoxAt: (xPct: number, yPct: number) => string | void;
  onReplaceSlotWithFile: (slotId: string, file: File) => void;
  onReorderLayer: (elementId: string, direction: 'up' | 'down') => void;
  onDeleteElement: (elementId: string) => void;
  onOpenPhotoshop: () => void;
  onAddHealStroke: (elementId: string, normX: number, normY: number) => void;
  onPointerSpreadMove: (xPct: number, yPct: number) => void;
}

const CANVAS_W = 1400;
const CANVAS_H = 700;

export const StudioCanvas: React.FC<StudioCanvasProps> = ({
  spread,
  photos,
  spreadWidthInches,
  spreadHeightInches,
  selectedElementId,
  guides,
  zoomPct,
  compareMode,
  healToolMode,
  healBrushRadius,
  peers,
  onSelectElement,
  onUpdateElement,
  onDropPhotoOnSlot,
  onDropPhotoAnywhere,
  onAddPhotoBoxAt,
  onReplaceSlotWithFile,
  onReorderLayer,
  onDeleteElement,
  onOpenPhotoshop,
  onAddHealStroke,
  onPointerSpreadMove,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileReplaceInputRef = useRef<HTMLInputElement | null>(null);
  const [imagesTick, setImagesTick] = useState(0);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [compareSplitPct, setCompareSplitPct] = useState(50);
  const [dragOverSlotId, setDragOverSlotId] = useState<string | null>(null);
  const [stageDragOver, setStageDragOver] = useState(false);
  const [placeAnywhereMode, setPlaceAnywhereMode] = useState(false);
  const [replacePickerSlotId, setReplacePickerSlotId] = useState<string | null>(null);

  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of photos) m.set(p.id, p);
    return m;
  }, [photos]);

  const selectedPhotoEl = useMemo(() => {
    const found = spread.elements.find((e) => e.id === selectedElementId);
    return found?.type === 'photo' ? (found as PhotoElement) : null;
  }, [spread.elements, selectedElementId]);

  // Close replace picker if selected element changes or spread changes
  useEffect(() => {
    if (replacePickerSlotId && replacePickerSlotId !== selectedElementId) {
      setReplacePickerSlotId(null);
    }
  }, [selectedElementId, replacePickerSlotId]);

  // Preload all images referenced by current spread
  useEffect(() => {
    let active = true;
    const srcs = new Set<string>();
    for (const el of spread.elements) {
      if (el.type === 'photo' && el.photoId) {
        const asset = photosMap.get(el.photoId);
        if (asset?.src) srcs.add(asset.src);
      }
    }
    Promise.all(Array.from(srcs).map((src) => loadStudioImage(src).catch(() => null))).then(() => {
      if (active) setImagesTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, [spread, photosMap]);

  // Render spread onto HTML5 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderSpreadToCanvas(canvas, spread, photosMap, {
      guides,
      selectedElementId,
      compareSplitPct: compareMode ? compareSplitPct : null,
      highResExport: false,
    });
  }, [spread, photosMap, guides, selectedElementId, compareMode, compareSplitPct, imagesTick]);

  // Interactive Drag / Resize / Rotate handler
  const startTransform = (
    e: React.PointerEvent,
    el: CanvasElement,
    action: 'move' | 'resize-se' | 'rotate'
  ) => {
    if (el.locked || placeAnywhereMode) return;
    e.stopPropagation();
    onSelectElement(el.id);

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startEl = { ...el };
    const siblings = spread.elements.filter((other) => other.id !== el.id);

    const handleMove = (ev: PointerEvent) => {
      const dxPct = ((ev.clientX - startClientX) / rect.width) * 100;
      const dyPct = ((ev.clientY - startClientY) / rect.height) * 100;

      if (action === 'move') {
        const rawX = Math.max(-10, Math.min(95, startEl.x + dxPct));
        const rawY = Math.max(-10, Math.min(95, startEl.y + dyPct));
        const snapped = snapElementPosition(
          { x: rawX, y: rawY, width: startEl.width, height: startEl.height },
          siblings,
          guides.snapToGrid
        );
        setSnapGuides(snapped.guides);
        onUpdateElement(el.id, { x: snapped.x, y: snapped.y });
      } else if (action === 'resize-se') {
        const nextW = Math.max(6, Math.min(100 - startEl.x, startEl.width + dxPct));
        const nextH = Math.max(6, Math.min(100 - startEl.y, startEl.height + dyPct));
        onUpdateElement(el.id, {
          width: Number(nextW.toFixed(2)),
          height: Number(nextH.toFixed(2)),
        });
      } else if (action === 'rotate') {
        const cx = rect.left + ((startEl.x + startEl.width / 2) / 100) * rect.width;
        const cy = rect.top + ((startEl.y + startEl.height / 2) / 100) * rect.height;
        const angleRad = Math.atan2(ev.clientY - cy, ev.clientX - cx);
        const deg = Math.round((angleRad * 180) / Math.PI + 90);
        onUpdateElement(el.id, { rotation: deg });
      }
    };

    const handleUp = () => {
      setSnapGuides([]);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      onUpdateElement(
        el.id,
        {},
        action === 'move'
          ? `Move ${el.name}`
          : action === 'resize-se'
            ? `Resize ${el.name}`
            : `Rotate ${el.name}`
      );
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Spot healing / Magic Eraser brush click on selected photo
  const handleHealClick = (e: React.MouseEvent, el: PhotoElement) => {
    if (healToolMode === 'none') return;
    e.stopPropagation();
    const targetRect = e.currentTarget.getBoundingClientRect();
    const normX = Math.max(0.02, Math.min(0.98, (e.clientX - targetRect.left) / targetRect.width));
    const normY = Math.max(0.02, Math.min(0.98, (e.clientY - targetRect.top) / targetRect.height));
    onAddHealStroke(el.id, normX, normY);
  };

  // Click anywhere on spread when Place Photo Anywhere mode is active
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placeAnywhereMode) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
    const yPct = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
    const createdId = onAddPhotoBoxAt(xPct, yPct);
    setPlaceAnywhereMode(false);
    if (typeof createdId === 'string') {
      setReplacePickerSlotId(createdId);
    }
  };

  // Drag-and-drop photo onto empty area of spread canvas
  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setStageDragOver(false);
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
    const yPct = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));

    const photoId = e.dataTransfer.getData('text/photo-id');
    if (photoId) {
      onDropPhotoAnywhere(photoId, xPct, yPct);
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const createdId = onAddPhotoBoxAt(xPct, yPct);
      if (typeof createdId === 'string') {
        onReplaceSlotWithFile(createdId, file);
      }
    }
  };

  const activePeersOnSpread = peers.filter((p) => p.spreadId === spread.id);

  return (
    <main
      aria-label="Interactive Album Spread Canvas"
      className="flex-1 bg-[#0B0D10] relative overflow-auto flex flex-col items-center justify-center p-5"
      onClick={() => {
        setReplacePickerSlotId(null);
        onSelectElement(null);
      }}
    >
      {/* Hidden local file input for instant 1-click slot replacement */}
      <input
        ref={fileReplaceInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = replacePickerSlotId || selectedPhotoEl?.id;
          if (file && targetId) {
            onReplaceSlotWithFile(targetId, file);
            setReplacePickerSlotId(null);
          }
          e.target.value = '';
        }}
      />

      {/* Spread header ruler metadata & Quick Place-Anywhere / Slot Replace Action Strip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mb-2.5 w-full max-w-[980px] flex flex-wrap items-center justify-between gap-2 text-[11px]"
      >
        <div className="flex items-center gap-3 font-mono tabular-nums text-[#7C879B]">
          <span className="text-[#CBD5E1] font-sans font-medium">{spread.title}</span>
          <span aria-hidden="true">·</span>
          <span>
            {spreadWidthInches}&quot; × {spreadHeightInches}&quot; (300 DPI)
          </span>
          {healToolMode !== 'none' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E5A93C] font-sans font-semibold">
                {healToolMode === 'heal' ? 'Spot Healing' : 'Magic Eraser'} ({Math.round(healBrushRadius * 100)}%)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Place Photo Anywhere on Page */}
          <button
            type="button"
            onClick={() => {
              setReplacePickerSlotId(null);
              setPlaceAnywhereMode((v) => !v);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
              placeAnywhereMode
                ? 'bg-[#E5A93C] border-[#E5A93C] text-[#0B0D10] font-semibold'
                : 'bg-[#141820] hover:bg-[#1D2330] border-[#283040] text-[#CBD5E1]'
            }`}
          >
            <Crosshair className="w-3 h-3" />
            <span>{placeAnywhereMode ? 'Click Anywhere on Page...' : 'Place Photo Anywhere'}</span>
          </button>

          {/* Direct Specific Slot Quick Actions when a photo slot is selected */}
          {selectedPhotoEl && (
            <>
              <button
                type="button"
                onClick={() =>
                  setReplacePickerSlotId((curr) =>
                    curr === selectedPhotoEl.id ? null : selectedPhotoEl.id
                  )
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1E2432] hover:bg-[#273044] border border-[#E5A93C]/65 text-[11px] font-semibold text-[#F6E2B3] transition-colors whitespace-nowrap"
              >
                <Replace className="w-3 h-3 text-[#E5A93C]" />
                <span>Replace This Slot</span>
              </button>

              <button
                type="button"
                onClick={() => onReorderLayer(selectedPhotoEl.id, 'up')}
                title="Bring photo forward (above other layers)"
                aria-label="Bring selected photo forward"
                className="p-1 rounded bg-[#141820] hover:bg-[#1D2330] border border-[#283040] text-[#CBD5E1]"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onReorderLayer(selectedPhotoEl.id, 'down')}
                title="Send photo backward (under other layers)"
                aria-label="Send selected photo backward"
                className="p-1 rounded bg-[#141820] hover:bg-[#1D2330] border border-[#283040] text-[#CBD5E1]"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteElement(selectedPhotoEl.id)}
                title="Remove this photo slot"
                aria-label="Delete selected photo slot"
                className="p-1 rounded bg-[#141820] hover:bg-[#2B171B] border border-[#283040] text-[#94A3B8] hover:text-[#EF4444]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Interactive Spread Stage */}
      <div
        ref={stageRef}
        style={{
          width: `min(92%, ${Math.round(980 * (zoomPct / 100))}px)`,
          aspectRatio: '2 / 1',
          cursor: placeAnywhereMode ? 'crosshair' : undefined,
        }}
        onClick={handleStageClick}
        onDragOver={(e) => {
          e.preventDefault();
          setStageDragOver(true);
        }}
        onDragLeave={() => setStageDragOver(false)}
        onDrop={handleStageDrop}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const xp = Number((((e.clientX - r.left) / r.width) * 100).toFixed(1));
          const yp = Number((((e.clientY - r.top) / r.height) * 100).toFixed(1));
          onPointerSpreadMove(xp, yp);
        }}
        className={`relative shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 select-none shrink-0 transition-shadow ${
          placeAnywhereMode
            ? 'ring-2 ring-[#E5A93C]'
            : stageDragOver
              ? 'ring-2 ring-[#38BDF8]'
              : 'ring-[#2B313F]'
        }`}
      >
        {/* Main HTML5 Canvas */}
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          data-testid="studio-spread-canvas"
          className="w-full h-full block"
        />

        {/* Interactive Overlay Layer for Selection, Drag/Drop, Transform Handles & DPI Badges */}
        <div className="absolute inset-0">
          {spread.elements
            .filter((el) => el.visible)
            .sort((a, b) => a.zIndex - b.zIndex)
            .map((el) => {
              const isSelected = el.id === selectedElementId;
              const isPhoto = el.type === 'photo';
              const dpi =
                isPhoto && el.photoId
                  ? calculateEffectiveDpi(
                      el,
                      photosMap.get(el.photoId),
                      spreadWidthInches,
                      spreadHeightInches
                    )
                  : null;

              const isHealTarget = isPhoto && isSelected && healToolMode !== 'none';

              return (
                <div
                  key={el.id}
                  data-testid={`canvas-el-${el.id}`}
                  onPointerDown={(e) => {
                    if (isHealTarget || placeAnywhereMode) return;
                    startTransform(e, el, 'move');
                  }}
                  onClick={(e) => {
                    if (placeAnywhereMode) return;
                    e.stopPropagation();
                    if (isHealTarget && isPhoto) {
                      handleHealClick(e, el);
                    } else {
                      onSelectElement(el.id);
                    }
                  }}
                  onDoubleClick={(e) => {
                    if (!isPhoto || placeAnywhereMode) return;
                    e.stopPropagation();
                    onSelectElement(el.id);
                    setReplacePickerSlotId(el.id);
                  }}
                  onDragOver={(e) => {
                    if (!isPhoto) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlotId(el.id);
                    setStageDragOver(false);
                  }}
                  onDragLeave={() => setDragOverSlotId(null)}
                  onDrop={(e) => {
                    if (!isPhoto) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlotId(null);
                    setStageDragOver(false);
                    const photoId = e.dataTransfer.getData('text/photo-id');
                    if (photoId) {
                      onDropPhotoOnSlot(el.id, photoId);
                      return;
                    }
                    const file = e.dataTransfer.files?.[0];
                    if (file && file.type.startsWith('image/')) {
                      onReplaceSlotWithFile(el.id, file);
                    }
                  }}
                  style={{
                    left: `${el.x}%`,
                    top: `${el.y}%`,
                    width: `${el.width}%`,
                    height: `${el.height}%`,
                    zIndex: el.zIndex,
                    transform: `rotate(${el.rotation}deg)`,
                    cursor: placeAnywhereMode
                      ? 'crosshair'
                      : isHealTarget
                        ? 'crosshair'
                        : el.locked
                          ? 'not-allowed'
                          : 'move',
                  }}
                  className={`absolute transition-shadow ${
                    isSelected
                      ? 'ring-2 ring-[#E5A93C]'
                      : dragOverSlotId === el.id
                        ? 'ring-2 ring-[#38BDF8] bg-[#38BDF8]/20'
                        : 'hover:ring-1 hover:ring-white/40'
                  }`}
                >
                  {/* Drop Target Callout */}
                  {dragOverSlotId === el.id && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="px-2.5 py-1 rounded bg-[#0B0D10]/90 border border-[#38BDF8] text-[11px] font-semibold text-[#7DD3FC]">
                        Drop to Replace Slot
                      </span>
                    </div>
                  )}

                  {/* Low-DPI Print Safety Warning */}
                  {guides.showDpiWarnings && dpi && dpi.status !== 'optimal' && (
                    <div
                      title={`Effective print resolution is ${dpi.effectiveDpi} DPI at ${dpi.printWidthInches}" x ${dpi.printHeightInches}"`}
                      className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold flex items-center gap-1 pointer-events-none ${
                        dpi.status === 'critical'
                          ? 'bg-[#DC2626] text-white'
                          : 'bg-[#D97706] text-[#0B0D10]'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3" />
                      <span>{dpi.effectiveDpi} DPI</span>
                    </div>
                  )}

                  {/* Selected Element Transform Handles */}
                  {isSelected && !el.locked && (
                    <>
                      {/* Rotate handle */}
                      <button
                        type="button"
                        aria-label={`Rotate ${el.name}`}
                        onPointerDown={(e) => startTransform(e, el, 'rotate')}
                        className={`absolute ${el.y < 5 ? 'top-2' : '-top-7'} left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#141820] border border-[#E5A93C] text-[#E5A93C] flex items-center justify-center cursor-grab active:cursor-grabbing z-20`}
                      >
                        <RotateCw className="w-2.5 h-2.5" />
                      </button>

                      {/* SE Resize Handle */}
                      <button
                        type="button"
                        aria-label={`Resize ${el.name}`}
                        onPointerDown={(e) => startTransform(e, el, 'resize-se')}
                        className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-[#E5A93C] border border-[#0B0D10] cursor-nwse-resize z-20"
                      />

                      {/* Before/After Split-Screen Scrub Slider */}
                      {compareMode && isPhoto && (
                        <div
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-[#0B0D10]/90 border border-[#2C3342] rounded-md px-2.5 py-1 flex items-center gap-2 z-20"
                        >
                          <span className="text-[10px] font-medium text-[#CBD5E1] whitespace-nowrap">
                            Split
                          </span>
                          <input
                            type="range"
                            min={5}
                            max={95}
                            value={compareSplitPct}
                            onChange={(e) => setCompareSplitPct(Number(e.target.value))}
                            aria-label="Before and after split position"
                            className="w-24 studio-slider"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}

          {/* Inline Replace Photo in Specific Slot Popover */}
          {replacePickerSlotId && (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-3 left-1/2 -translate-x-1/2 w-[420px] max-w-[92%] bg-[#141821] border border-[#E5A93C]/70 rounded-xl shadow-[0_24px_64px_rgba(0,0,0,0.8)] p-3.5 z-50 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#F1F5F9]">
                    Replace Photo in Selected Slot
                  </h3>
                  <p className="text-[11px] text-[#8D98AA]">
                    Pick any studio photo or upload directly from your computer. Mask &amp; frame
                    stay intact.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplacePickerSlotId(null)}
                  aria-label="Close slot photo picker"
                  className="p-1 rounded hover:bg-[#232A38] text-[#94A3B8] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileReplaceInputRef.current?.click()}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photo from Computer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplacePickerSlotId(null);
                    onOpenPhotoshop();
                  }}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md bg-[#0C2136] hover:bg-[#122F4D] border border-[#31A8FF]/45 text-[#7DD3FC] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span className="font-bold text-[#31A8FF]">Ps</span>
                  <span>Edit in Ps</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto pr-1">
                {photos.slice(0, 24).map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => {
                      onDropPhotoOnSlot(replacePickerSlotId, photo.id);
                      setReplacePickerSlotId(null);
                    }}
                    className="group relative rounded overflow-hidden border border-[#262E3D] hover:border-[#E5A93C] aspect-[4/3] bg-[#0B0D10]"
                    title={photo.name}
                  >
                    <img
                      src={photo.thumbSrc}
                      alt={photo.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Dynamic Snap-to-Grid Alignment Guides */}
          {snapGuides.map((g, idx) =>
            g.axis === 'x' ? (
              <div
                key={`gx-${idx}`}
                style={{ left: `${g.position}%` }}
                className="absolute inset-y-0 w-px bg-[#E5A93C] pointer-events-none z-30"
              />
            ) : (
              <div
                key={`gy-${idx}`}
                style={{ top: `${g.position}%` }}
                className="absolute inset-x-0 h-px bg-[#E5A93C] pointer-events-none z-30"
              />
            )
          )}

          {/* Real-Time Multi-User Live Cursors */}
          {activePeersOnSpread.map((peer) => (
            <div
              key={peer.clientId}
              style={{
                left: `${peer.cursorX}%`,
                top: `${peer.cursorY}%`,
              }}
              className="absolute pointer-events-none z-40 transition-transform duration-75"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill={peer.color}>
                <path d="M1 1 L14 6 L8 8.5 L5.5 14.5 Z" />
              </svg>
              <span
                style={{ backgroundColor: peer.color }}
                className="ml-2 -mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold text-[#0B0D10] whitespace-nowrap"
              >
                {peer.name}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Print guide legend & manual editing hint footer */}
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4 text-[11px] text-[#838FA2]">
        <span className="flex items-center gap-1 text-[#94A3B8]">
          <ImagePlus className="w-3 h-3 text-[#E5A93C]" />
          <span>Double-click any photo to replace · Drag any photo anywhere on page</span>
        </span>
        {guides.showBleed && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#EF4444]" /> Bleed
          </span>
        )}
        {guides.showTrim && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#38BDF8]" /> Trim
          </span>
        )}
        {guides.showSpineFold && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#E5A93C]" /> Spine Fold
          </span>
        )}
      </div>
    </main>
  );
};
