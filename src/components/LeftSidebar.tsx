import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Grid2x2,
  ImagePlus,
  LayoutTemplate,
  Palette,
  Search,
  Sparkles,
  Star,
  Type,
  Upload,
} from 'lucide-react';
import type {
  AlbumSpread,
  AlbumTheme,
  OrganizerMode,
  PhotoAsset,
  ThemeCategory,
} from '../types/studio';
import { ALBUM_THEMES, SPREAD_LAYOUTS, STUDIO_STICKERS } from '../engine/themes';
import { groupPhotosByMode } from '../engine/photoAnalysis';

interface LeftSidebarProps {
  photos: PhotoAsset[];
  activeThemeId: ThemeCategory;
  activeSpread: AlbumSpread;
  onOpenUploadModal: () => void;
  onToggleFavorite: (photoId: string) => void;
  onPlacePhotoOnSpread: (photoId: string) => void;
  onSwitchTheme: (theme: AlbumTheme) => void;
  onSwitchThemeSinglePage: (theme: AlbumTheme) => void;
  onAutoGenerateWithTheme: (theme: AlbumTheme) => void;
  onApplyLayoutTemplate: (layoutId: string) => void;
  onApplyLayoutToAllPages: (layoutId: string) => void;
  onChangeSpreadSpacing: (marginPct: number, gapPct: number) => void;
  onAddTextOverlay: (preset: 'title' | 'subtitle' | 'caption') => void;
  onAddSticker: (stickerId: string) => void;
}

type SidebarTab = 'photos' | 'themes' | 'layouts';

const PAGE_WINDOW_SIZE = 48;

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  photos,
  activeThemeId,
  activeSpread,
  onOpenUploadModal,
  onToggleFavorite,
  onPlacePhotoOnSpread,
  onSwitchTheme,
  onSwitchThemeSinglePage,
  onAutoGenerateWithTheme,
  onApplyLayoutTemplate,
  onApplyLayoutToAllPages,
  onChangeSpreadSpacing,
  onAddTextOverlay,
  onAddSticker,
}) => {
  const [tab, setTab] = useState<SidebarTab>('photos');
  const [organizerMode, setOrganizerMode] = useState<OrganizerMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_WINDOW_SIZE);

  const issueCount = useMemo(
    () => photos.filter((p) => p.isDuplicate || p.isBlurry).length,
    [photos]
  );

  const groups = useMemo(
    () => groupPhotosByMode(photos, organizerMode, searchQuery),
    [photos, organizerMode, searchQuery]
  );

  return (
    <aside
      aria-label="Studio Assets and Templates"
      className="w-[292px] shrink-0 bg-[#12151B] border-r border-[#232833] flex flex-col h-full select-none"
    >
      {/* Top Sidebar Tabs */}
      <div
        role="tablist"
        aria-label="Asset browser tabs"
        className="grid grid-cols-3 border-b border-[#232833] bg-[#0F1217]"
      >
        <button
          role="tab"
          aria-selected={tab === 'photos'}
          onClick={() => setTab('photos')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'photos'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <ImagePlus className="w-3.5 h-3.5" />
          <span>Photos</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'themes'}
          onClick={() => setTab('themes')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'themes'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span>Themes</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'layouts'}
          onClick={() => setTab('layouts')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
            tab === 'layouts'
              ? 'text-[#E5A93C] border-b-2 border-[#E5A93C] bg-[#161A22]'
              : 'text-[#8D98AA] hover:text-[#E8ECF2]'
          }`}
        >
          <LayoutTemplate className="w-3.5 h-3.5" />
          <span>Layouts</span>
        </button>
      </div>

      {/* TAB 1: BULK PHOTOS & SMART ORGANIZER */}
      {tab === 'photos' && (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="p-3 border-b border-[#232833] space-y-2.5">
            <button
              onClick={onOpenUploadModal}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md bg-[#1D222D] hover:bg-[#262D3B] border border-[#2F3747] text-xs font-semibold text-[#E8ECF2] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#E5A93C]" />
              <span>Bulk Import (500+ Photos)</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6D7789] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(PAGE_WINDOW_SIZE);
                }}
                aria-label="Filter photos by name, folder, or camera"
                placeholder="Search filename, event, camera..."
                className="w-full bg-[#0D1015] border border-[#252B37] rounded-md pl-8 pr-2.5 py-1.5 text-xs text-[#E8ECF2] placeholder:text-[#5F697A] focus:outline-none focus:border-[#E5A93C]"
              />
            </div>

            {/* Organizer segmented bar */}
            <div className="grid grid-cols-5 gap-0.5 p-0.5 bg-[#0C0E13] rounded-md border border-[#1E232D]">
              {(
                [
                  ['all', 'All'],
                  ['event', 'Event'],
                  ['timestamp', 'Time'],
                  ['favorites', 'Star'],
                  ['issues', 'QA'],
                ] as Array<[OrganizerMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => {
                    setOrganizerMode(mode);
                    setVisibleLimit(PAGE_WINDOW_SIZE);
                  }}
                  className={`py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    organizerMode === mode
                      ? 'bg-[#222836] text-[#E8ECF2]'
                      : 'text-[#7A8599] hover:text-[#CBD5E1]'
                  }`}
                >
                  {label}
                  {mode === 'issues' && issueCount > 0 ? ` (${issueCount})` : ''}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#7A8599] font-mono tabular-nums">
              <span>{photos.length} assets loaded</span>
              <span>Drag to slot or click</span>
            </div>
          </div>

          {/* Virtualized / Windowed Thumbnail Feed */}
          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            {groups.map((group) => {
              const sliced = group.photos.slice(0, visibleLimit);
              const remainingCount = group.photos.length - sliced.length;

              return (
                <section key={group.key} className="space-y-2">
                  <h3 className="text-[11px] font-semibold text-[#94A3B8] tracking-wide truncate">
                    {group.label}
                  </h3>
                  {sliced.length === 0 ? (
                    <p className="text-xs text-[#64748B] py-3 text-center border border-dashed border-[#242A36] rounded-md">
                      No matching photos in this view
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {sliced.map((photo) => (
                        <div
                          key={photo.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/photo-id', photo.id);
                            e.dataTransfer.effectAllowed = 'copy';
                          }}
                          className="group relative rounded-md overflow-hidden bg-[#191D26] border border-[#252B37] hover:border-[#E5A93C]/80 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onPlacePhotoOnSpread(photo.id)}
                            aria-label={`Place ${photo.name} on spread`}
                            className="block w-full aspect-[4/3] overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93C]"
                          >
                            <img
                              src={photo.thumbSrc}
                              alt={photo.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          </button>

                          {/* Favorite button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(photo.id);
                            }}
                            aria-label={
                              photo.favorite
                                ? `Remove ${photo.name} from favorites`
                                : `Star ${photo.name}`
                            }
                            className={`absolute top-1.5 right-1.5 p-1 rounded bg-[#0B0D10]/75 transition-colors ${
                              photo.favorite
                                ? 'text-[#E5A93C]'
                                : 'text-[#94A3B8] opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <Star
                              className="w-3 h-3"
                              fill={photo.favorite ? '#E5A93C' : 'none'}
                            />
                          </button>

                          {/* Duplicate / Blur indicator */}
                          {(photo.isDuplicate || photo.isBlurry) && (
                            <div className="absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0B0D10]/85 text-[10px] font-medium text-[#F59E0B]">
                              {photo.isDuplicate ? (
                                <>
                                  <Copy className="w-2.5 h-2.5" />
                                  <span>Dup</span>
                                </>
                              ) : (
                                <>
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  <span>Soft</span>
                                </>
                              )}
                            </div>
                          )}

                          <div className="px-1.5 py-1 bg-[#141820] flex items-center justify-between gap-1 text-[10px] text-[#94A3B8]">
                            <span className="truncate">{photo.name}</span>
                            <span className="font-mono tabular-nums shrink-0 text-[#64748B]">
                              {photo.orientation === 'portrait'
                                ? '3:4'
                                : photo.orientation === 'square'
                                  ? '1:1'
                                  : '16:9'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {remainingCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((v) => v + PAGE_WINDOW_SIZE)}
                      className="w-full py-1.5 text-xs font-medium text-[#E5A93C] bg-[#181C24] hover:bg-[#1F2530] rounded-md border border-[#272D3B] transition-colors"
                    >
                      Load more ({remainingCount} remaining)
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: CAPCUT-STYLE STUDIO ALBUM THEMES */}
      {tab === 'themes' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          <div className="pb-2 border-b border-[#232833]">
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Apply Karizma Smokey, Floral Wave, or Botanical Torn styles to{' '}
              <strong className="text-[#E8ECF2]">Every Page</strong> or just{' '}
              <strong className="text-[#E8ECF2]">This Page</strong> without losing photos.
            </p>
          </div>
          {ALBUM_THEMES.map((theme) => {
            const isActive = theme.id === activeThemeId;
            return (
              <div
                key={theme.id}
                className={`rounded-lg border p-2.5 transition-colors ${
                  isActive
                    ? 'bg-[#1B202A] border-[#E5A93C]'
                    : 'bg-[#151921] border-[#242A36] hover:border-[#363E4F]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-[#E8ECF2] truncate">{theme.name}</h4>
                    <p className="text-[11px] text-[#838FA2] leading-snug mt-0.5">
                      {theme.subtitle}
                    </p>
                  </div>
                  {/* Swatch preview */}
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <span
                      className="w-4 h-4 rounded border border-white/15"
                      style={{ backgroundColor: theme.backgroundColor }}
                      title="Page Background"
                    />
                    <span
                      className="w-4 h-4 rounded border border-white/15"
                      style={{ backgroundColor: theme.accentColor }}
                      title="Theme Accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => onSwitchTheme(theme)}
                    className={`py-1.5 px-1.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#E5A93C] text-[#0B0D10]'
                        : 'bg-[#202634] hover:bg-[#2A3244] text-[#E8ECF2]'
                    }`}
                  >
                    Every Page
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchThemeSinglePage(theme)}
                    className="py-1.5 px-1.5 rounded bg-[#181D27] hover:bg-[#232A38] border border-[#2C3445] text-[10px] font-medium text-[#CBD5E1] transition-colors whitespace-nowrap"
                  >
                    This Page
                  </button>
                  <button
                    type="button"
                    onClick={() => onAutoGenerateWithTheme(theme)}
                    aria-label={`Auto-generate album with ${theme.name}`}
                    className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded bg-[#1B1F27] hover:bg-[#272E3D] border border-[#2F3747] text-[10px] font-medium text-[#CBD5E1] transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-2.5 h-2.5 text-[#E5A93C]" />
                    <span>Auto</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: LAYOUT GRIDS, TYPOGRAPHY & STICKERS */}
      {tab === 'layouts' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {/* Margin & Gap Spacing Controls */}
          <section className="space-y-3 pb-4 border-b border-[#232833]">
            <h3 className="text-xs font-semibold text-[#E8ECF2]">Spread Grid Spacing</h3>
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="spread-margin-slider">Page Margin</label>
                <span className="font-mono tabular-nums">{activeSpread.marginPct.toFixed(1)}%</span>
              </div>
              <input
                id="spread-margin-slider"
                type="range"
                min={1}
                max={10}
                step={0.5}
                value={activeSpread.marginPct}
                onChange={(e) =>
                  onChangeSpreadSpacing(parseFloat(e.target.value), activeSpread.gapPct)
                }
                className="studio-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="spread-gap-slider">Photo Gutter</label>
                <span className="font-mono tabular-nums">{activeSpread.gapPct.toFixed(1)}%</span>
              </div>
              <input
                id="spread-gap-slider"
                type="range"
                min={0.5}
                max={8}
                step={0.5}
                value={activeSpread.gapPct}
                onChange={(e) =>
                  onChangeSpreadSpacing(activeSpread.marginPct, parseFloat(e.target.value))
                }
                className="studio-slider"
              />
            </div>
          </section>

          {/* Layout Templates */}
          <section className="space-y-2.5 pb-4 border-b border-[#232833]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Grid2x2 className="w-3.5 h-3.5 text-[#E5A93C]" />
                <h3 className="text-xs font-semibold text-[#E8ECF2]">Sheet &amp; Grid Layouts</h3>
              </div>
              <button
                type="button"
                onClick={() => onApplyLayoutToAllPages(activeSpread.layoutId)}
                className="text-[10px] font-medium text-[#E5A93C] hover:underline whitespace-nowrap"
                title="Apply the currently selected layout to every spread in this album"
              >
                Apply to All Pages
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {SPREAD_LAYOUTS.map((layout) => {
                const isSelected = activeSpread.layoutId === layout.id;
                const previewBg = layout.recommendedBackgroundColor ?? '#0D1015';
                return (
                  <button
                    key={layout.id}
                    type="button"
                    onClick={() => onApplyLayoutTemplate(layout.id)}
                    className={`p-2 rounded-md border text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1D2330] border-[#E5A93C]'
                        : 'bg-[#151921] border-[#252B37] hover:border-[#3A4354]'
                    }`}
                  >
                    <div
                      className="w-full aspect-[2/1] rounded-sm relative overflow-hidden mb-1.5 border border-[#232833]"
                      style={{ backgroundColor: previewBg }}
                    >
                      <div className="absolute inset-y-0 left-1/2 w-px bg-white/15" />
                      {layout.slots.map((slot, i) => (
                        <div
                          key={i}
                          className="absolute"
                          style={{
                            left: `${slot.x}%`,
                            top: `${slot.y}%`,
                            width: `${slot.width}%`,
                            height: `${slot.height}%`,
                            backgroundColor:
                              slot.maskShape === 'halo-cutout'
                                ? '#E5A93C'
                                : layout.recommendedBackgroundPattern === 'floral-blush' ||
                                    layout.recommendedBackgroundPattern === 'botanical-torn'
                                  ? '#8E7866'
                                  : '#4F5A6E',
                            borderRadius:
                              slot.maskShape === 'tall-pill' || slot.maskShape === 'arch'
                                ? '4px'
                                : slot.maskShape === 'halo-cutout'
                                  ? '9999px'
                                  : slot.maskShape === 'wave-left'
                                    ? '0 40% 25% 0'
                                    : '1px',
                            border:
                              slot.borderWidth && slot.borderColor
                                ? `1px solid ${slot.borderColor}`
                                : undefined,
                          }}
                        />
                      ))}
                    </div>
                    <div className="text-[11px] font-medium text-[#CBD5E1] truncate">
                      {layout.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Typography Presets */}
          <section className="space-y-2 pb-4 border-b border-[#232833]">
            <div className="flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-[#E5A93C]" />
              <h3 className="text-xs font-semibold text-[#E8ECF2]">Typography Overlays</h3>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => onAddTextOverlay('title')}
                className="w-full py-2 px-3 rounded-md bg-[#161A22] hover:bg-[#1E2430] border border-[#252B37] text-left"
              >
                <div className="font-serif italic text-base text-[#E8ECF2]">
                  Add Editorial Heading
                </div>
              </button>
              <button
                type="button"
                onClick={() => onAddTextOverlay('subtitle')}
                className="w-full py-2 px-3 rounded-md bg-[#161A22] hover:bg-[#1E2430] border border-[#252B37] text-left"
              >
                <div className="text-xs font-semibold tracking-wider text-[#CBD5E1]">
                  Add Chapter Date &amp; Venue
                </div>
              </button>
              <button
                type="button"
                onClick={() => onAddTextOverlay('caption')}
                className="w-full py-2 px-3 rounded-md bg-[#161A22] hover:bg-[#1E2430] border border-[#252B37] text-left"
              >
                <div className="text-xs text-[#94A3B8]">Add Story Caption</div>
              </button>
            </div>
          </section>

          {/* Clipart & Studio Stickers */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-[#E8ECF2]">Studio Clipart &amp; Flourishes</h3>
            <div className="grid grid-cols-2 gap-2">
              {STUDIO_STICKERS.map((sticker) => (
                <button
                  key={sticker.id}
                  type="button"
                  onClick={() => onAddSticker(sticker.id)}
                  className="p-2 rounded-md bg-[#151921] hover:bg-[#1D2330] border border-[#252B37] flex flex-col items-center gap-1.5 transition-colors"
                >
                  <svg
                    viewBox={sticker.viewBox}
                    className="w-14 h-8 text-[#E5A93C]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={sticker.svgPath} />
                  </svg>
                  <span className="text-[11px] text-[#94A3B8]">{sticker.name}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </aside>
  );
};
