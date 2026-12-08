import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  History,
  Layers,
  Lock,
  Replace,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Unlock,
  Wand2,
} from 'lucide-react';
import {
  createDefaultAdjustments,
  type AlbumSpread,
  type BgToolMode,
  type BlendMode,
  type CanvasElement,
  type FrameStyle,
  type MaskShape,
  type PhotoAdjustments,
  type PhotoAsset,
  type PhotoElement,
  type TextElement,
} from '../types/studio';
import { LUT_PRESETS } from '../engine/themes';
import { computeAutoEnhanceAdjustments } from '../engine/photoAnalysis';
import { calculateEffectiveDpi } from '../engine/albumEngine';
import type { HistoryState } from '../engine/history';
import { ToneCurveEditor } from './ToneCurveEditor';

interface RightInspectorProps {
  spread: AlbumSpread;
  photos: PhotoAsset[];
  spreadWidthInches: number;
  spreadHeightInches: number;
  selectedElement: CanvasElement | null;
  compareMode: boolean;
  healToolMode: 'none' | 'heal' | 'erase';
  healBrushRadius: number;
  history: HistoryState;
  onToggleCompare: () => void;
  onSetHealTool: (mode: 'none' | 'heal' | 'erase') => void;
  onSetHealRadius: (r: number) => void;
  onSelectElement: (id: string | null) => void;
  onUpdateElement: (elementId: string, patch: Partial<CanvasElement>, commitLabel?: string) => void;
  onUpdatePhotoAdjustments: (
    elementId: string,
    patch: Partial<PhotoAdjustments>,
    commitLabel?: string
  ) => void;
  onReorderLayer: (elementId: string, direction: 'up' | 'down') => void;
  onDuplicateElement: (elementId: string) => void;
  onDeleteElement: (elementId: string) => void;
  onJumpHistory: (index: number) => void;
  onOpenPhotoshop: () => void;
  onReplaceSlotWithFile: (slotId: string, file: File) => void;
}

type InspectorTab = 'adjust' | 'retouch' | 'layers';

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (val: number) => void;
  onCommit?: () => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
  onCommit,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <label htmlFor={id} className="text-[#A4B0C2]">
        {label}
      </label>
      <span className="font-mono tabular-nums text-[#E8ECF2]">
        {value > 0 && min < 0 ? `+${value}` : value}
        {suffix}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      onMouseUp={onCommit}
      onTouchEnd={onCommit}
      className="studio-slider"
    />
  </div>
);

export const RightInspector: React.FC<RightInspectorProps> = ({
  spread,
  photos,
  spreadWidthInches,
  spreadHeightInches,
  selectedElement,
  compareMode,
  healToolMode,
  healBrushRadius,
  history,
  onToggleCompare,
  onSetHealTool,
  onSetHealRadius,
  onSelectElement,
  onUpdateElement,
  onUpdatePhotoAdjustments,
  onReorderLayer,
  onDuplicateElement,
  onDeleteElement,
  onJumpHistory,
  onOpenPhotoshop,
  onReplaceSlotWithFile,
}) => {
  const [tab, setTab] = useState<InspectorTab>('adjust');
  const slotFileRef = React.useRef<HTMLInputElement | null>(null);

  const photoEl = selectedElement?.type === 'photo' ? (selectedElement as PhotoElement) : null;
  const textEl = selectedElement?.type === 'text' ? (selectedElement as TextElement) : null;
  const assignedPhoto = photoEl?.photoId
    ? photos.find((p) => p.id === photoEl.photoId)
    : undefined;
  const dpiInfo =
    photoEl && assignedPhoto
      ? calculateEffectiveDpi(photoEl, assignedPhoto, spreadWidthInches, spreadHeightInches)
      : null;

  const sortedLayers = [...spread.elements].sort((a, b) => b.zIndex - a.zIndex);

  return (
    <aside
      aria-label="Photo Editing and Layers Inspector"
      className="w-[312px] shrink-0 bg-[#12151B] border-l border-[#232833] flex flex-col h-full select-none"
    >
      {/* Inspector Tabs */}
      <div
        role="tablist"
        aria-label="Editing panels"
        className="grid grid-cols-3 border-b border-[#232833] bg-[#0F1217]"
      >
        <button
          role="tab"
          aria-selected={tab === 'adjust'}
          onClick={() => setTab('adjust')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'adjust'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Adjust</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'retouch'}
          onClick={() => setTab('retouch')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'retouch'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>Retouch</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'layers'}
          onClick={() => setTab('layers')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'layers'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Layers</span>
        </button>
      </div>

      {/* PANEL 1: PHOTOSHOP CORE ADJUSTMENTS, CURVES, LEVELS & LUTs */}
      {tab === 'adjust' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {!photoEl ? (
            <div className="py-10 px-4 text-center border border-dashed border-[#252B37] rounded-lg space-y-2">
              <p className="text-xs font-medium text-[#CBD5E1]">No Photo Selected</p>
              <p className="text-[11px] text-[#7A8599] leading-relaxed">
                Click any photo slot on the canvas to access Exposure, Curves, Levels, LUTs, and
                Skin Retouching.
              </p>
            </div>
          ) : (
            <>
              {/* Selected Photo Metadata & Quick Actions */}
              <div className="space-y-2.5 pb-3 border-b border-[#232833]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E8ECF2] truncate">
                    {photoEl.name}
                  </span>
                  {dpiInfo && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        dpiInfo.status === 'critical'
                          ? 'text-[#EF4444]'
                          : dpiInfo.status === 'warning'
                            ? 'text-[#F59E0B]'
                            : 'text-[#22C55E]'
                      }`}
                    >
                      {dpiInfo.effectiveDpi} DPI
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        computeAutoEnhanceAdjustments(photoEl.adjustments),
                        'Auto-Enhance Photo'
                      )
                    }
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-[11px] font-semibold transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Auto</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleCompare}
                    aria-pressed={compareMode}
                    className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      compareMode
                        ? 'bg-[#262D3C] border-[#E5A93C] text-[#E5A93C]'
                        : 'bg-[#181C24] border-[#272D3B] text-[#CBD5E1] hover:bg-[#202633]'
                    }`}
                  >
                    <SplitSquareHorizontal className="w-3 h-3" />
                    <span>Split</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        createDefaultAdjustments('none'),
                        'Reset Photo Adjustments'
                      )
                    }
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#181C24] hover:bg-[#202633] border border-[#272D3B] text-[11px] font-medium text-[#CBD5E1] transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  <input
                    ref={slotFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file && photoEl) {
                        onReplaceSlotWithFile(photoEl.id, file);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => slotFileRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-1.5 px-2.5 rounded bg-[#1B212E] hover:bg-[#252D3E] border border-[#E5A93C]/50 text-[11px] font-semibold text-[#F6E2B3] transition-colors whitespace-nowrap"
                  >
                    <Replace className="w-3.5 h-3.5 text-[#E5A93C]" />
                    <span>Replace Photo in This Slot (Upload)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPhotoshop}
                    className="w-full flex items-center justify-center gap-2 py-1.5 px-2.5 rounded bg-[#0C2136] hover:bg-[#102C47] border border-[#31A8FF]/45 text-[11px] font-semibold text-[#7DD3FC] transition-colors whitespace-nowrap"
                  >
                    <span className="font-bold text-[#31A8FF]">Ps</span>
                    <span>Edit Photo in Adobe Photoshop (.PSD)</span>
                  </button>
                </div>
              </div>

              {/* Filters / Studio LUTs */}
              <section className="space-y-2 pb-3 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">Studio LUTs &amp; Film</h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {LUT_PRESETS.map((lut) => {
                    const active = photoEl.adjustments.lutPreset === lut.id;
                    return (
                      <button
                        key={lut.id}
                        type="button"
                        onClick={() =>
                          onUpdatePhotoAdjustments(
                            photoEl.id,
                            { lutPreset: lut.id },
                            `Apply ${lut.name} LUT`
                          )
                        }
                        className={`flex items-center gap-2 p-1.5 rounded border text-left transition-colors ${
                          active
                            ? 'bg-[#1E2430] border-[#E5A93C] text-[#E8ECF2]'
                            : 'bg-[#151921] border-[#242A36] text-[#94A3B8] hover:border-[#363F52]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/15"
                          style={{ backgroundColor: lut.swatch }}
                        />
                        <span className="text-[11px] font-medium truncate">{lut.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Light & Tone */}
              <section className="space-y-2.5 pb-3 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">Light &amp; Exposure</h3>
                <SliderRow
                  id="adj-exposure"
                  label="Exposure"
                  value={photoEl.adjustments.exposure}
                  min={-150}
                  max={150}
                  onChange={(exposure) => onUpdatePhotoAdjustments(photoEl.id, { exposure })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Exposure')}
                />
                <SliderRow
                  id="adj-brightness"
                  label="Brightness"
                  value={photoEl.adjustments.brightness}
                  min={-80}
                  max={80}
                  onChange={(brightness) => onUpdatePhotoAdjustments(photoEl.id, { brightness })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Brightness')}
                />
                <SliderRow
                  id="adj-contrast"
                  label="Contrast"
                  value={photoEl.adjustments.contrast}
                  min={-80}
                  max={80}
                  onChange={(contrast) => onUpdatePhotoAdjustments(photoEl.id, { contrast })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Contrast')}
                />
                <SliderRow
                  id="adj-highlights"
                  label="Highlights"
                  value={photoEl.adjustments.highlights}
                  min={-100}
                  max={100}
                  onChange={(highlights) => onUpdatePhotoAdjustments(photoEl.id, { highlights })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Highlights')}
                />
                <SliderRow
                  id="adj-shadows"
                  label="Shadows"
                  value={photoEl.adjustments.shadows}
                  min={-100}
                  max={100}
                  onChange={(shadows) => onUpdatePhotoAdjustments(photoEl.id, { shadows })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Shadows')}
                />
              </section>

              {/* Color & White Balance */}
              <section className="space-y-2.5 pb-3 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">Color &amp; White Balance</h3>
                <SliderRow
                  id="adj-temp"
                  label="Temperature"
                  value={photoEl.adjustments.temperature}
                  min={-100}
                  max={100}
                  onChange={(temperature) => onUpdatePhotoAdjustments(photoEl.id, { temperature })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Temperature')}
                />
                <SliderRow
                  id="adj-tint"
                  label="Tint"
                  value={photoEl.adjustments.tint}
                  min={-100}
                  max={100}
                  onChange={(tint) => onUpdatePhotoAdjustments(photoEl.id, { tint })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Tint')}
                />
                <SliderRow
                  id="adj-vibrance"
                  label="Vibrance"
                  value={photoEl.adjustments.vibrance}
                  min={-100}
                  max={100}
                  onChange={(vibrance) => onUpdatePhotoAdjustments(photoEl.id, { vibrance })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Vibrance')}
                />
                <SliderRow
                  id="adj-saturation"
                  label="Saturation"
                  value={photoEl.adjustments.saturation}
                  min={-100}
                  max={100}
                  onChange={(saturation) => onUpdatePhotoAdjustments(photoEl.id, { saturation })}
                  onCommit={() => onUpdatePhotoAdjustments(photoEl.id, {}, 'Adjust Saturation')}
                />
              </section>

              {/* Tone Curve & Levels */}
              <section className="space-y-3 pb-3 border-b border-[#232833]">
                <ToneCurveEditor
                  points={photoEl.adjustments.curvePoints}
                  onChange={(curvePoints) =>
                    onUpdatePhotoAdjustments(photoEl.id, { curvePoints })
                  }
                  onReset={() =>
                    onUpdatePhotoAdjustments(
                      photoEl.id,
                      {
                        curvePoints: [
                          { x: 0, y: 0 },
                          { x: 64, y: 64 },
                          { x: 128, y: 128 },
                          { x: 192, y: 192 },
                          { x: 255, y: 255 },
                        ],
                      },
                      'Reset Tone Curve'
                    )
                  }
                />

                <div className="space-y-2 pt-1">
                  <h4 className="text-[11px] font-semibold text-[#CBD5E1]">Levels</h4>
                  <SliderRow
                    id="adj-lvl-black"
                    label="Black Point"
                    value={photoEl.adjustments.levelsBlack}
                    min={0}
                    max={100}
                    onChange={(levelsBlack) => onUpdatePhotoAdjustments(photoEl.id, { levelsBlack })}
                  />
                  <SliderRow
                    id="adj-lvl-mid"
                    label="Midtone Gamma"
                    value={photoEl.adjustments.levelsMid}
                    min={0.4}
                    max={2.2}
                    step={0.05}
                    onChange={(levelsMid) => onUpdatePhotoAdjustments(photoEl.id, { levelsMid })}
                  />
                  <SliderRow
                    id="adj-lvl-white"
                    label="White Point"
                    value={photoEl.adjustments.levelsWhite}
                    min={155}
                    max={255}
                    onChange={(levelsWhite) => onUpdatePhotoAdjustments(photoEl.id, { levelsWhite })}
                  />
                </div>
              </section>

              {/* Detail & Portrait Enhancement */}
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                  Detail &amp; Portrait Retouch
                </h3>
                <SliderRow
                  id="adj-sharpen"
                  label="Sharpen"
                  value={photoEl.adjustments.sharpen}
                  min={0}
                  max={100}
                  onChange={(sharpen) => onUpdatePhotoAdjustments(photoEl.id, { sharpen })}
                />
                <SliderRow
                  id="adj-clarity"
                  label="Clarity"
                  value={photoEl.adjustments.clarity}
                  min={-100}
                  max={100}
                  onChange={(clarity) => onUpdatePhotoAdjustments(photoEl.id, { clarity })}
                />
                <SliderRow
                  id="adj-denoise"
                  label="Denoise"
                  value={photoEl.adjustments.denoise}
                  min={0}
                  max={100}
                  onChange={(denoise) => onUpdatePhotoAdjustments(photoEl.id, { denoise })}
                />
                <SliderRow
                  id="adj-skin"
                  label="Skin Smoothing"
                  value={photoEl.adjustments.skinSmooth}
                  min={0}
                  max={100}
                  onChange={(skinSmooth) => onUpdatePhotoAdjustments(photoEl.id, { skinSmooth })}
                />
              </section>
            </>
          )}
        </div>
      )}

      {/* PANEL 2: OBJECT HEALING, BACKGROUND REMOVAL, MASKS, BLENDING, CROP & FRAMES */}
      {tab === 'retouch' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {!photoEl ? (
            <div className="py-10 px-4 text-center border border-dashed border-[#252B37] rounded-lg space-y-2">
              <p className="text-xs font-medium text-[#CBD5E1]">Select a Photo Slot</p>
              <p className="text-[11px] text-[#7A8599]">
                Choose a photo on the spread to use Spot Healing, Background Removal, Masks,
                Blending Modes, Crop, and Frames.
              </p>
            </div>
          ) : (
            <>
              {/* Magic Eraser / Spot Healing */}
              <section className="space-y-2.5 pb-3.5 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                  Object Removal &amp; Spot Healing
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSetHealTool(healToolMode === 'heal' ? 'none' : 'heal')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded border text-xs font-medium transition-colors ${
                      healToolMode === 'heal'
                        ? 'bg-[#E5A93C] border-[#E5A93C] text-[#0B0D10] font-semibold'
                        : 'bg-[#181C24] border-[#272D3B] text-[#CBD5E1] hover:bg-[#202633]'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Spot Heal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetHealTool(healToolMode === 'erase' ? 'none' : 'erase')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded border text-xs font-medium transition-colors ${
                      healToolMode === 'erase'
                        ? 'bg-[#E5A93C] border-[#E5A93C] text-[#0B0D10] font-semibold'
                        : 'bg-[#181C24] border-[#272D3B] text-[#CBD5E1] hover:bg-[#202633]'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Magic Eraser</span>
                  </button>
                </div>

                <SliderRow
                  id="heal-radius"
                  label="Brush Radius"
                  value={Math.round(healBrushRadius * 100)}
                  min={2}
                  max={12}
                  suffix="%"
                  onChange={(v) => onSetHealRadius(v / 100)}
                />

                {photoEl.adjustments.healStrokes.length > 0 && (
                  <div className="flex items-center justify-between text-[11px] pt-1">
                    <span className="text-[#8A95A5] font-mono tabular-nums">
                      {photoEl.adjustments.healStrokes.length} retouch strokes
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePhotoAdjustments(
                          photoEl.id,
                          { healStrokes: [] },
                          'Clear Retouch Strokes'
                        )
                      }
                      className="text-[#EF4444] hover:underline"
                    >
                      Clear Strokes
                    </button>
                  </div>
                )}
              </section>

              {/* Background Removal & Replacement */}
              <section className="space-y-2.5 pb-3.5 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                  Background Removal &amp; Backdrop
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['original', 'Original'],
                      ['remove-transparent', 'Cutout'],
                      ['replace-color', 'Studio Backdrop'],
                      ['blur-backdrop', 'Bokeh Blur'],
                    ] as Array<[BgToolMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onUpdatePhotoAdjustments(
                          photoEl.id,
                          { bgMode: mode },
                          `Background: ${label}`
                        )
                      }
                      className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                        photoEl.adjustments.bgMode === mode
                          ? 'bg-[#1F2533] border-[#E5A93C] text-[#E5A93C]'
                          : 'bg-[#151921] border-[#252B37] text-[#94A3B8] hover:text-[#E8ECF2]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {photoEl.adjustments.bgMode !== 'original' && (
                  <>
                    <SliderRow
                      id="bg-tol"
                      label="Edge Tolerance"
                      value={photoEl.adjustments.bgTolerance}
                      min={10}
                      max={85}
                      onChange={(bgTolerance) =>
                        onUpdatePhotoAdjustments(photoEl.id, { bgTolerance })
                      }
                    />
                    {photoEl.adjustments.bgMode === 'replace-color' && (
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="bg-repl-color" className="text-[#A4B0C2]">
                          Backdrop Color
                        </label>
                        <input
                          id="bg-repl-color"
                          type="color"
                          value={photoEl.adjustments.bgReplacementColor}
                          onChange={(e) =>
                            onUpdatePhotoAdjustments(photoEl.id, {
                              bgReplacementColor: e.target.value,
                            })
                          }
                          className="w-8 h-6 bg-transparent border border-[#2F3747] rounded cursor-pointer"
                        />
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* Masks, Feathering, Bottom Mist Fade, Halo Glow & Blending Modes */}
              <section className="space-y-2.5 pb-3.5 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                  Karizma Masks, Mist Fade &amp; Halo Glow
                </h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['none', 'Rect'],
                      ['rounded', 'Rounded'],
                      ['tall-pill', 'Tall Pill'],
                      ['arch', 'Arch'],
                      ['wave-left', 'Wave L'],
                      ['wave-right', 'Wave R'],
                      ['torn-left', 'Torn L'],
                      ['torn-right', 'Torn R'],
                      ['halo-cutout', 'Halo Cut'],
                      ['circle', 'Circle'],
                      ['oval', 'Oval'],
                      ['vignette', 'Vignette'],
                    ] as Array<[MaskShape, string]>
                  ).map(([shape, label]) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() =>
                        onUpdatePhotoAdjustments(
                          photoEl.id,
                          { maskShape: shape },
                          `Apply ${label} Mask`
                        )
                      }
                      className={`py-1.5 px-1.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                        photoEl.adjustments.maskShape === shape
                          ? 'bg-[#1F2533] border-[#E5A93C] text-[#E5A93C]'
                          : 'bg-[#151921] border-[#252B37] text-[#94A3B8]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <SliderRow
                  id="adj-bottom-fade"
                  label="Bottom Smoke Mist Fade"
                  value={photoEl.adjustments.bottomFade ?? 0}
                  min={0}
                  max={85}
                  suffix="%"
                  onChange={(bottomFade) => onUpdatePhotoAdjustments(photoEl.id, { bottomFade })}
                />

                <SliderRow
                  id="adj-halo-glow"
                  label="Spotlight Halo Glow"
                  value={photoEl.glowIntensity ?? 0}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(glowIntensity) =>
                    onUpdateElement(photoEl.id, {
                      glowIntensity,
                      glowColor: photoEl.glowColor || '#F3C16B',
                    })
                  }
                />

                <SliderRow
                  id="adj-feather"
                  label="Edge Feathering"
                  value={photoEl.adjustments.feather}
                  min={0}
                  max={40}
                  suffix="px"
                  onChange={(feather) => onUpdatePhotoAdjustments(photoEl.id, { feather })}
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label htmlFor="blend-mode-select" className="text-[11px] text-[#A4B0C2]">
                    Blend Mode
                  </label>
                  <select
                    id="blend-mode-select"
                    value={photoEl.adjustments.blendMode}
                    onChange={(e) =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        { blendMode: e.target.value as BlendMode },
                        'Change Blend Mode'
                      )
                    }
                    className="bg-[#0D1015] border border-[#252B37] rounded px-2 py-1 text-xs text-[#E8ECF2] focus:outline-none focus:border-[#E5A93C]"
                  >
                    <option value="source-over">Normal</option>
                    <option value="multiply">Multiply</option>
                    <option value="screen">Screen</option>
                    <option value="overlay">Overlay</option>
                    <option value="soft-light">Soft Light</option>
                    <option value="luminosity">Luminosity</option>
                  </select>
                </div>
              </section>

              {/* Crop, Rotate & Flip */}
              <section className="space-y-2.5 pb-3.5 border-b border-[#232833]">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">Crop, Rotate &amp; Flip</h3>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        { rotation: (photoEl.adjustments.rotation + 90) % 360 },
                        'Rotate Photo 90°'
                      )
                    }
                    className="flex items-center justify-center gap-1 py-1.5 rounded bg-[#181C24] hover:bg-[#202633] border border-[#272D3B] text-[11px] text-[#CBD5E1]"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        { flipH: !photoEl.adjustments.flipH },
                        'Flip Horizontal'
                      )
                    }
                    className={`flex items-center justify-center gap-1 py-1.5 rounded border text-[11px] ${
                      photoEl.adjustments.flipH
                        ? 'bg-[#1F2533] border-[#E5A93C] text-[#E5A93C]'
                        : 'bg-[#181C24] border-[#272D3B] text-[#CBD5E1]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>Flip H</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePhotoAdjustments(
                        photoEl.id,
                        { flipV: !photoEl.adjustments.flipV },
                        'Flip Vertical'
                      )
                    }
                    className={`flex items-center justify-center gap-1 py-1.5 rounded border text-[11px] ${
                      photoEl.adjustments.flipV
                        ? 'bg-[#1F2533] border-[#E5A93C] text-[#E5A93C]'
                        : 'bg-[#181C24] border-[#272D3B] text-[#CBD5E1]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    <span>Flip V</span>
                  </button>
                </div>
                <SliderRow
                  id="crop-zoom"
                  label="Crop Zoom"
                  value={photoEl.adjustments.cropZoom}
                  min={1}
                  max={2.6}
                  step={0.05}
                  suffix="×"
                  onChange={(cropZoom) => onUpdatePhotoAdjustments(photoEl.id, { cropZoom })}
                />
                <SliderRow
                  id="crop-pan-x"
                  label="Horizontal Pan"
                  value={Math.round(photoEl.adjustments.cropOffsetX * 100)}
                  min={-40}
                  max={40}
                  suffix="%"
                  onChange={(v) => onUpdatePhotoAdjustments(photoEl.id, { cropOffsetX: v / 100 })}
                />
                <SliderRow
                  id="crop-pan-y"
                  label="Vertical Pan"
                  value={Math.round(photoEl.adjustments.cropOffsetY * 100)}
                  min={-40}
                  max={40}
                  suffix="%"
                  onChange={(v) => onUpdatePhotoAdjustments(photoEl.id, { cropOffsetY: v / 100 })}
                />
              </section>

              {/* Borders, Frames & Drop Shadows */}
              <section className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                  Frames, Borders &amp; Shadows
                </h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['none', 'None'],
                      ['hairline', 'Hairline'],
                      ['museum-mat', 'Mat'],
                      ['gold-filigree', 'Gold'],
                      ['polaroid', 'Polaroid'],
                      ['film-border', 'Film'],
                    ] as Array<[FrameStyle, string]>
                  ).map(([frame, label]) => (
                    <button
                      key={frame}
                      type="button"
                      onClick={() =>
                        onUpdateElement(
                          photoEl.id,
                          {
                            frameStyle: frame,
                            borderWidth: frame === 'none' ? 0 : Math.max(2, photoEl.borderWidth),
                          },
                          `Apply ${label} Frame`
                        )
                      }
                      className={`py-1.5 px-1.5 rounded border text-[11px] font-medium ${
                        photoEl.frameStyle === frame
                          ? 'bg-[#1F2533] border-[#E5A93C] text-[#E5A93C]'
                          : 'bg-[#151921] border-[#252B37] text-[#94A3B8]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <SliderRow
                  id="frame-shadow"
                  label="Drop Shadow"
                  value={photoEl.shadowBlur}
                  min={0}
                  max={36}
                  suffix="px"
                  onChange={(shadowBlur) => onUpdateElement(photoEl.id, { shadowBlur })}
                />
                <SliderRow
                  id="frame-radius"
                  label="Corner Radius"
                  value={photoEl.borderRadius}
                  min={0}
                  max={40}
                  suffix="px"
                  onChange={(borderRadius) => onUpdateElement(photoEl.id, { borderRadius })}
                />
              </section>
            </>
          )}
        </div>
      )}

      {/* PANEL 3: LAYERS STACK, TEXT PROPERTIES & UNDO/REDO HISTORY */}
      {tab === 'layers' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Selected Layer Properties (Opacity & Text controls) */}
          {selectedElement && (
            <section className="space-y-2.5 pb-3.5 border-b border-[#232833]">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold text-[#E8ECF2] truncate">
                  {selectedElement.name}
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDuplicateElement(selectedElement.id)}
                    aria-label="Duplicate selected layer"
                    className="p-1 rounded hover:bg-[#232938] text-[#94A3B8] hover:text-[#E8ECF2]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteElement(selectedElement.id)}
                    aria-label="Delete selected layer"
                    className="p-1 rounded hover:bg-[#2D1A1E] text-[#94A3B8] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <SliderRow
                id="layer-opacity"
                label="Opacity"
                value={Math.round(selectedElement.opacity * 100)}
                min={10}
                max={100}
                suffix="%"
                onChange={(v) => onUpdateElement(selectedElement.id, { opacity: v / 100 })}
              />

              {textEl && (
                <div className="space-y-2 pt-2 border-t border-[#1E232E]">
                  <label htmlFor="text-content-input" className="text-[11px] text-[#A4B0C2] block">
                    Text Content
                  </label>
                  <textarea
                    id="text-content-input"
                    rows={2}
                    value={textEl.text}
                    onChange={(e) =>
                      onUpdateElement(textEl.id, { text: e.target.value }, 'Edit Text')
                    }
                    className="w-full bg-[#0D1015] border border-[#252B37] rounded px-2 py-1.5 text-xs text-[#E8ECF2] focus:outline-none focus:border-[#E5A93C]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="text-font-select" className="text-[10px] text-[#8A95A5]">
                        Typeface
                      </label>
                      <select
                        id="text-font-select"
                        value={textEl.fontFamily}
                        onChange={(e) =>
                          onUpdateElement(textEl.id, { fontFamily: e.target.value }, 'Change Font')
                        }
                        className="w-full mt-0.5 bg-[#0D1015] border border-[#252B37] rounded px-1.5 py-1 text-xs text-[#E8ECF2]"
                      >
                        <option value="Cormorant Garamond">Cormorant Serif</option>
                        <option value="Plus Jakarta Sans">Jakarta Sans</option>
                        <option value="JetBrains Mono">Mono Editorial</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="text-color-input" className="text-[10px] text-[#8A95A5]">
                        Color
                      </label>
                      <input
                        id="text-color-input"
                        type="color"
                        value={textEl.color}
                        onChange={(e) => onUpdateElement(textEl.id, { color: e.target.value })}
                        className="w-full h-7 mt-0.5 bg-[#0D1015] border border-[#252B37] rounded cursor-pointer"
                      />
                    </div>
                  </div>
                  <SliderRow
                    id="text-size-slider"
                    label="Font Size"
                    value={textEl.fontSize}
                    min={16}
                    max={96}
                    suffix="pt"
                    onChange={(fontSize) => onUpdateElement(textEl.id, { fontSize })}
                  />
                </div>
              )}
            </section>
          )}

          {/* Layer Stack */}
          <section className="space-y-2 pb-4 border-b border-[#232833]">
            <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
              Spread Layers ({sortedLayers.length})
            </h3>
            <div className="space-y-1">
              {sortedLayers.map((el) => {
                const isSelected = el.id === selectedElement?.id;
                return (
                  <div
                    key={el.id}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded border text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1D2330] border-[#E5A93C] text-[#E8ECF2]'
                        : 'bg-[#151921] border-[#232936] text-[#A4B0C2] hover:border-[#343D4E]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectElement(el.id)}
                      className="flex-1 text-left truncate font-medium"
                    >
                      {el.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorderLayer(el.id, 'up')}
                      aria-label={`Bring ${el.name} forward`}
                      className="p-0.5 text-[#7A8599] hover:text-[#E8ECF2]"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorderLayer(el.id, 'down')}
                      aria-label={`Send ${el.name} backward`}
                      className="p-0.5 text-[#7A8599] hover:text-[#E8ECF2]"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateElement(el.id, { locked: !el.locked })}
                      aria-label={el.locked ? `Unlock ${el.name}` : `Lock ${el.name}`}
                      className={`p-0.5 ${el.locked ? 'text-[#E5A93C]' : 'text-[#7A8599] hover:text-[#E8ECF2]'}`}
                    >
                      {el.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateElement(el.id, { visible: !el.visible })}
                      aria-label={el.visible ? `Hide ${el.name}` : `Show ${el.name}`}
                      className={`p-0.5 ${!el.visible ? 'text-[#EF4444]' : 'text-[#7A8599] hover:text-[#E8ECF2]'}`}
                    >
                      {el.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Multi-Step Undo / Redo History Panel */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#E5A93C]" />
              <h3 className="text-[11px] font-semibold text-[#CBD5E1]">
                Edit History ({history.entries.length})
              </h3>
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
              {history.entries.map((entry, idx) => {
                const isCurrent = idx === history.index;
                const isFuture = idx > history.index;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onJumpHistory(idx)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-[11px] transition-colors ${
                      isCurrent
                        ? 'bg-[#222938] text-[#E5A93C] font-semibold'
                        : isFuture
                          ? 'text-[#5A6475] hover:bg-[#171B24]'
                          : 'text-[#A4B0C2] hover:bg-[#171B24]'
                    }`}
                  >
                    <span className="truncate">{entry.label}</span>
                    <span className="font-mono tabular-nums text-[10px] shrink-0">#{idx + 1}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </aside>
  );
};
