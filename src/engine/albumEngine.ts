import {
  createDefaultAdjustments,
  type AlbumSpread,
  type AlbumTheme,
  type CanvasElement,
  type PhotoAsset,
  type PhotoElement,
  type TextElement,
} from '../types/studio';
import { getLayoutById, SPREAD_LAYOUTS, type SpreadLayoutTemplate } from './themes';

export interface DpiCheckResult {
  effectiveDpi: number;
  status: 'optimal' | 'warning' | 'critical';
  printWidthInches: number;
  printHeightInches: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number; // percentage 0..100
  label?: string;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

function makeId(prefix: string, seed: number): string {
  return `${prefix}-${seed}-${Math.abs((seed * 2654435761) >>> 0).toString(36).slice(0, 5)}`;
}

/**
 * Computes orientation compatibility score between a photo and a layout slot.
 * Higher score = better natural match (no awkward cropping).
 */
export function scorePhotoSlotMatch(
  photo: PhotoAsset,
  slotPreferred: 'landscape' | 'portrait' | 'square' | 'any'
): number {
  if (slotPreferred === 'any') return 2;
  if (photo.orientation === slotPreferred) return 5;
  if (photo.orientation === 'square' || slotPreferred === 'square') return 3;
  return 1;
}

/**
 * Computes optimal crop offsets to keep smart focalPoint (e.g. detected face) centered.
 */
export function computeSmartFocalOffset(photo: PhotoAsset): { x: number; y: number } {
  const offsetX = Math.max(-0.35, Math.min(0.35, 0.5 - photo.focalPoint.x));
  const offsetY = Math.max(-0.35, Math.min(0.35, 0.5 - photo.focalPoint.y));
  return {
    x: Number(offsetX.toFixed(3)),
    y: Number(offsetY.toFixed(3)),
  };
}

/**
 * CapCut-style One-Click Auto-Album Generator.
 * Matches photos to theme-curated spreads respecting portrait/landscape orientations,
 * prioritizing non-blurry, non-duplicate favorites first, and applying smart focal centering.
 */
export function autoGenerateAlbum(
  photos: PhotoAsset[],
  theme: AlbumTheme,
  albumTitle: string = 'Charlotte & Oliver'
): AlbumSpread[] {
  // Filter out flagged duplicates/blurry photos when plenty of clean photos exist
  const cleanPhotos = photos.filter((p) => !p.isDuplicate && !p.isBlurry);
  const pool = [...(cleanPhotos.length >= 2 ? cleanPhotos : photos)];

  // Sort favorites first, then chronological capture order
  pool.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return a.capturedAt.localeCompare(b.capturedAt);
  });

  if (pool.length === 0) {
    return [createEmptySpread(0, theme, 'Spread 1 — Opening')];
  }

  const remaining = [...pool];
  const spreads: AlbumSpread[] = [];
  const preferredTemplates = theme.preferredLayouts.map((id) => getLayoutById(id));

  let spreadIndex = 0;
  let idCounter = 1;

  // Cap auto-generated initial spreads at 20 spreads (40 pages) even if 500+ photos are loaded
  const maxSpreads = 20;

  while (remaining.length > 0 && spreads.length < maxSpreads) {
    // Pick best matching template from theme's preferred layouts
    const template: SpreadLayoutTemplate =
      spreadIndex === 0
        ? preferredTemplates[0]
        : pickBestLayoutForRemaining(remaining, preferredTemplates, spreadIndex);

    const elements: CanvasElement[] = [];
    const marginScale = (100 - theme.marginPct * 2) / 92;

    template.slots.forEach((slot, slotIdx) => {
      // For multi-panel Karizma spreads, recycle clean pool photos if fewer photos remain than panels
      let chosen: PhotoAsset | undefined;
      if (remaining.length > 0) {
        const windowSize = Math.min(6, remaining.length);
        let bestIdx = 0;
        let bestScore = -1;
        for (let i = 0; i < windowSize; i++) {
          const score = scorePhotoSlotMatch(remaining[i], slot.preferredOrientation);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        [chosen] = remaining.splice(bestIdx, 1);
      } else if (template.preserveExactBounds && pool.length > 0) {
        chosen = pool[(spreadIndex * 3 + slotIdx) % pool.length];
      }
      if (!chosen) return;

      const focal = computeSmartFocalOffset(chosen);
      const adjustments = createDefaultAdjustments(theme.defaultLut);
      adjustments.cropOffsetX = focal.x;
      adjustments.cropOffsetY = focal.y;
      if (slot.maskShape) adjustments.maskShape = slot.maskShape;
      if (typeof slot.bottomFade === 'number') adjustments.bottomFade = slot.bottomFade;

      const x = template.preserveExactBounds
        ? slot.x
        : clampPct(theme.marginPct + (slot.x - 4) * marginScale, 1, 92);
      const y = template.preserveExactBounds
        ? slot.y
        : clampPct(theme.marginPct + (slot.y - 4) * marginScale, 2, 90);
      const width = template.preserveExactBounds
        ? slot.width
        : clampPct(slot.width * marginScale, 12, 96);
      const height = template.preserveExactBounds
        ? slot.height
        : clampPct(slot.height * marginScale, 12, 94);

      const photoEl: PhotoElement = {
        id: makeId('photo', idCounter++),
        type: 'photo',
        name: slot.slotLabel ? `${slot.slotLabel} · ${chosen.name}` : chosen.name,
        x,
        y,
        width,
        height,
        rotation: 0,
        opacity: 1,
        zIndex: slot.zIndex ?? slotIdx + 1,
        locked: false,
        visible: true,
        photoId: chosen.id,
        adjustments,
        frameStyle: slot.frameStyle ?? theme.defaultFrame,
        borderWidth: slot.borderWidth ?? theme.borderWidth,
        borderColor: slot.borderColor ?? theme.borderColor,
        borderRadius: slot.borderRadius ?? theme.borderRadius,
        shadowBlur:
          slot.frameStyle === 'none' ? 0 : theme.defaultFrame === 'polaroid' ? 18 : 8,
        shadowColor: 'rgba(0,0,0,0.35)',
        glowColor: slot.glowColor,
        glowIntensity: slot.glowIntensity,
      };
      elements.push(photoEl);
    });

    if (template.accentTexts && template.accentTexts.length > 0) {
      const coupleParts = albumTitle.split('&').map((s) => s.trim());
      template.accentTexts.forEach((at, tIdx) => {
        const formattedText =
          coupleParts.length >= 2
            ? at.text
                .replace(/Charlotte\nWeds\nOliver/g, `${coupleParts[0]}\nWeds\n${coupleParts[1]}`)
                .replace(/Charlotte &\nOliver/g, `${coupleParts[0]} &\n${coupleParts[1]}`)
            : at.text;
        const textEl: TextElement = {
          id: makeId('text', idCounter++ + tIdx * 7),
          type: 'text',
          name: `Calligraphy ${tIdx + 1}`,
          x: at.x,
          y: at.y,
          width: at.width,
          height: at.height,
          rotation: 0,
          opacity: 1,
          zIndex: elements.length + 12 + tIdx,
          locked: false,
          visible: true,
          text: formattedText,
          fontFamily: at.fontFamily,
          fontSize: at.fontSize,
          fontWeight: at.fontWeight,
          fontStyle: at.fontStyle,
          color: at.color,
          letterSpacing: at.letterSpacing ?? 1,
          textAlign: at.align,
        };
        elements.push(textEl);
      });
    } else if (template.hasTitleSlot && spreadIndex === 0) {
      const titleEl: TextElement = {
        id: makeId('text', idCounter++),
        type: 'text',
        name: 'Album Title',
        x: template.hasTitleSlot.x,
        y: template.hasTitleSlot.y,
        width: template.hasTitleSlot.width,
        height: template.hasTitleSlot.height,
        rotation: 0,
        opacity: 1,
        zIndex: elements.length + 2,
        locked: false,
        visible: true,
        text: albumTitle,
        fontFamily: theme.titleFont,
        fontSize: 42,
        fontWeight: 600,
        fontStyle: theme.titleFont === 'Cormorant Garamond' ? 'italic' : 'normal',
        color: theme.textColor,
        letterSpacing: 1.5,
        textAlign: template.hasTitleSlot.align,
      };
      elements.push(titleEl);
    }

    const spreadTitle =
      spreadIndex === 0
        ? 'Opening Spread'
        : `Spread ${spreadIndex + 1} · ${template.name}`;

    spreads.push({
      id: makeId('spread', spreadIndex + 1),
      title: spreadTitle,
      layoutId: template.id,
      backgroundColor: template.recommendedBackgroundColor ?? theme.backgroundColor,
      backgroundPattern: template.recommendedBackgroundPattern ?? theme.backgroundPattern,
      marginPct: theme.marginPct,
      gapPct: theme.gapPct,
      elements,
    });

    spreadIndex++;
  }

  return spreads;
}

function pickBestLayoutForRemaining(
  remaining: PhotoAsset[],
  preferred: SpreadLayoutTemplate[],
  spreadIndex: number
): SpreadLayoutTemplate {
  if (remaining.length === 1) {
    return getLayoutById('full-bleed-panorama');
  }
  const candidate = preferred[spreadIndex % preferred.length];
  if (candidate.slotCount <= remaining.length && candidate.slotCount > 0) {
    return candidate;
  }
  // Fallback to a layout matching remaining photo count
  const fitting = SPREAD_LAYOUTS.find(
    (l) => l.slotCount > 0 && l.slotCount <= remaining.length
  );
  return fitting ?? getLayoutById('split-duet');
}

export function createEmptySpread(
  index: number,
  theme: AlbumTheme,
  title?: string
): AlbumSpread {
  return {
    id: `spread-custom-${Date.now()}-${index}`,
    title: title ?? `Spread ${index + 1} · Blank`,
    layoutId: 'blank-canvas',
    backgroundColor: theme.backgroundColor,
    backgroundPattern: theme.backgroundPattern,
    marginPct: theme.marginPct,
    gapPct: theme.gapPct,
    elements: [],
  };
}

/**
 * Applies any SpreadLayoutTemplate (including Karizma Smokey 5-Panel, Floral Wave, and Torn Botanical)
 * to a single spread, preserving all existing photos and auto-filling additional slots from the library.
 */
export function applyLayoutTemplateToSpread(
  spread: AlbumSpread,
  template: SpreadLayoutTemplate,
  theme: AlbumTheme,
  allPhotos: PhotoAsset[] = [],
  albumTitle: string = 'Charlotte & Oliver'
): AlbumSpread {
  const existingPhotos = spread.elements.filter((e): e is PhotoElement => e.type === 'photo');
  const existingStickers = spread.elements.filter((e) => e.type === 'sticker');
  const existingTexts = spread.elements.filter((e) => e.type === 'text');
  const cleanLibrary = allPhotos.filter((p) => !p.isDuplicate && !p.isBlurry);
  const libraryPool = cleanLibrary.length > 0 ? cleanLibrary : allPhotos;

  const mappedSlots: PhotoElement[] = template.slots.map((slot, idx) => {
    const reuse = existingPhotos[idx];
    const fallbackAsset = libraryPool.length > 0 ? libraryPool[idx % libraryPool.length] : undefined;

    if (reuse) {
      return {
        ...reuse,
        name: slot.slotLabel && reuse.photoId ? `${slot.slotLabel}` : reuse.name,
        x: slot.x,
        y: slot.y,
        width: slot.width,
        height: slot.height,
        rotation: 0,
        zIndex: slot.zIndex ?? idx + 1,
        frameStyle: slot.frameStyle ?? reuse.frameStyle,
        borderColor: slot.borderColor ?? reuse.borderColor,
        borderWidth: slot.borderWidth ?? reuse.borderWidth,
        borderRadius: slot.borderRadius ?? reuse.borderRadius,
        shadowBlur: slot.frameStyle === 'none' ? 0 : reuse.shadowBlur,
        glowColor: slot.glowColor,
        glowIntensity: slot.glowIntensity,
        adjustments: {
          ...reuse.adjustments,
          maskShape: slot.maskShape ?? 'none',
          bottomFade: slot.bottomFade ?? 0,
        },
      };
    }

    const adj = createDefaultAdjustments(theme.defaultLut);
    if (slot.maskShape) adj.maskShape = slot.maskShape;
    if (typeof slot.bottomFade === 'number') adj.bottomFade = slot.bottomFade;
    if (fallbackAsset) {
      const focal = computeSmartFocalOffset(fallbackAsset);
      adj.cropOffsetX = focal.x;
      adj.cropOffsetY = focal.y;
    }

    return {
      id: `slot-${Date.now()}-${idx}`,
      type: 'photo',
      name: slot.slotLabel ?? (fallbackAsset ? fallbackAsset.name : `Photo Slot ${idx + 1}`),
      x: slot.x,
      y: slot.y,
      width: slot.width,
      height: slot.height,
      rotation: 0,
      opacity: 1,
      zIndex: slot.zIndex ?? idx + 1,
      locked: false,
      visible: true,
      photoId: fallbackAsset?.id ?? null,
      adjustments: adj,
      frameStyle: slot.frameStyle ?? theme.defaultFrame,
      borderWidth: slot.borderWidth ?? theme.borderWidth,
      borderColor: slot.borderColor ?? theme.borderColor,
      borderRadius: slot.borderRadius ?? theme.borderRadius,
      shadowBlur: slot.frameStyle === 'none' ? 0 : 8,
      shadowColor: 'rgba(0,0,0,0.35)',
      glowColor: slot.glowColor,
      glowIntensity: slot.glowIntensity,
    };
  });

  let nextTexts: CanvasElement[] = existingTexts;
  if (template.accentTexts && template.accentTexts.length > 0) {
    const coupleParts = albumTitle.split('&').map((s) => s.trim());
    nextTexts = template.accentTexts.map((at, tIdx) => {
      const formatted =
        coupleParts.length >= 2
          ? at.text
              .replace(/Charlotte\nWeds\nOliver/g, `${coupleParts[0]}\nWeds\n${coupleParts[1]}`)
              .replace(/Charlotte &\nOliver/g, `${coupleParts[0]} &\n${coupleParts[1]}`)
          : at.text;
      return {
        id: `accent-txt-${Date.now()}-${tIdx}`,
        type: 'text',
        name: `Calligraphy ${tIdx + 1}`,
        x: at.x,
        y: at.y,
        width: at.width,
        height: at.height,
        rotation: 0,
        opacity: 1,
        zIndex: mappedSlots.length + 12 + tIdx,
        locked: false,
        visible: true,
        text: formatted,
        fontFamily: at.fontFamily,
        fontSize: at.fontSize,
        fontWeight: at.fontWeight,
        fontStyle: at.fontStyle,
        color: at.color,
        letterSpacing: at.letterSpacing ?? 1,
        textAlign: at.align,
      } as TextElement;
    });
  } else if (template.recommendedBackgroundPattern === 'cinematic-smoke') {
    nextTexts = [];
  }

  return {
    ...spread,
    layoutId: template.id,
    title: `${spread.title.split('·')[0].trim()} · ${template.name}`,
    backgroundColor: template.recommendedBackgroundColor ?? spread.backgroundColor,
    backgroundPattern: template.recommendedBackgroundPattern ?? spread.backgroundPattern,
    elements: [...mappedSlots, ...existingStickers, ...nextTexts],
  };
}

/**
 * Instant Theme Switching: Restyles every spread's background, frames, borders,
 * LUT preset, and typography while preserving all placed photos and manual edits.
 * For designer sheet themes (Karizma Smoke, Floral Wave, Botanical Torn, Grand Wedding Mix),
 * when applySheetLayouts is true, applies that theme's signature sheet templates across every page!
 */
export function switchAlbumTheme(
  spreads: AlbumSpread[],
  newTheme: AlbumTheme,
  options?: {
    applySheetLayouts?: boolean;
    allPhotos?: PhotoAsset[];
    albumTitle?: string;
    targetSpreadId?: string;
  }
): AlbumSpread[] {
  const isSignatureSheetTheme =
    newTheme.id === 'indian-wedding-mix' ||
    newTheme.id === 'karizma-royal' ||
    newTheme.id === 'floral-wave' ||
    newTheme.id === 'botanical-torn';

  const shouldApplyLayouts = options?.applySheetLayouts ?? isSignatureSheetTheme;

  return spreads.map((spread, idx) => {
    if (options?.targetSpreadId && spread.id !== options.targetSpreadId) {
      return spread;
    }

    if (shouldApplyLayouts && newTheme.preferredLayouts.length > 0) {
      const templateId = newTheme.preferredLayouts[idx % newTheme.preferredLayouts.length];
      const template = getLayoutById(templateId);
      const layoutApplied = applyLayoutTemplateToSpread(
        spread,
        template,
        newTheme,
        options?.allPhotos ?? [],
        options?.albumTitle ?? 'Charlotte & Oliver'
      );
      return {
        ...layoutApplied,
        marginPct: newTheme.marginPct,
        gapPct: newTheme.gapPct,
        elements: layoutApplied.elements.map((el) =>
          el.type === 'photo'
            ? { ...el, adjustments: { ...el.adjustments, lutPreset: newTheme.defaultLut } }
            : el
        ),
      };
    }

    return {
      ...spread,
      backgroundColor: newTheme.backgroundColor,
      backgroundPattern: newTheme.backgroundPattern,
      marginPct: newTheme.marginPct,
      gapPct: newTheme.gapPct,
      elements: spread.elements.map((el) => {
        if (el.type === 'photo') {
          return {
            ...el,
            frameStyle: newTheme.defaultFrame,
            borderColor: newTheme.borderColor,
            borderWidth: newTheme.borderWidth,
            borderRadius: newTheme.borderRadius,
            shadowBlur: newTheme.defaultFrame === 'polaroid' ? 18 : 8,
            glowColor: undefined,
            glowIntensity: 0,
            adjustments: {
              ...el.adjustments,
              lutPreset: newTheme.defaultLut,
            },
          };
        }
        if (el.type === 'text') {
          return {
            ...el,
            fontFamily: newTheme.titleFont,
            color: newTheme.textColor,
            fontStyle: newTheme.titleFont === 'Cormorant Garamond' ? 'italic' : 'normal',
          };
        }
        if (el.type === 'sticker') {
          return {
            ...el,
            color: newTheme.accentColor,
          };
        }
        return el;
      }),
    };
  });
}

/**
 * Quick Layout Shuffler for a single spread: cycles through layouts that fit
 * the spread's photos without losing any assigned photos or non-destructive edits.
 */
export function shuffleSpreadLayout(
  spread: AlbumSpread,
  theme: AlbumTheme
): AlbumSpread {
  const photoElements = spread.elements.filter((e): e is PhotoElement => e.type === 'photo');
  const otherElements = spread.elements.filter((e) => e.type !== 'photo');
  const count = Math.max(1, photoElements.length);

  const compatible = SPREAD_LAYOUTS.filter(
    (l) => l.slotCount >= count && l.slotCount <= count + 2 && l.slotCount > 0
  );
  const pool = compatible.length > 0 ? compatible : SPREAD_LAYOUTS.filter((l) => l.slotCount > 0);
  const currentIdx = pool.findIndex((l) => l.id === spread.layoutId);
  const nextLayout = pool[(currentIdx + 1) % pool.length];

  const updatedPhotos: PhotoElement[] = nextLayout.slots.map((slot, idx) => {
    const existing = photoElements[idx];
    if (existing) {
      return {
        ...existing,
        x: slot.x,
        y: slot.y,
        width: slot.width,
        height: slot.height,
        rotation: 0,
      };
    }
    return {
      id: `photo-slot-${Date.now()}-${idx}`,
      type: 'photo',
      name: `Empty Photo Slot ${idx + 1}`,
      x: slot.x,
      y: slot.y,
      width: slot.width,
      height: slot.height,
      rotation: 0,
      opacity: 1,
      zIndex: idx + 1,
      locked: false,
      visible: true,
      photoId: null,
      adjustments: createDefaultAdjustments(theme.defaultLut),
      frameStyle: theme.defaultFrame,
      borderWidth: theme.borderWidth,
      borderColor: theme.borderColor,
      borderRadius: theme.borderRadius,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.35)',
    };
  });

  return {
    ...spread,
    layoutId: nextLayout.id,
    title: `${spread.title.split('·')[0].trim()} · ${nextLayout.name}`,
    elements: [...updatedPhotos, ...otherElements],
  };
}

/**
 * Applies margin and spacing adjustments dynamically to a spread's photo elements.
 */
export function applySpreadSpacing(
  spread: AlbumSpread,
  marginPct: number,
  gapPct: number
): AlbumSpread {
  const prevMargin = spread.marginPct || 4;
  const oldSpan = Math.max(20, 100 - prevMargin * 2);
  const newSpan = Math.max(20, 100 - marginPct * 2);
  const gapDelta = (gapPct - spread.gapPct) * 0.4;

  return {
    ...spread,
    marginPct,
    gapPct,
    elements: spread.elements.map((el) => {
      if (el.type !== 'photo') return el;
      const relX = (el.x - prevMargin) / oldSpan;
      const relY = (el.y - prevMargin) / oldSpan;
      const relW = el.width / oldSpan;
      const relH = el.height / oldSpan;

      const x = clampPct(marginPct + relX * newSpan + gapDelta * 0.5, 1, 94);
      const y = clampPct(marginPct + relY * newSpan + gapDelta * 0.5, 1, 94);
      const width = clampPct(relW * newSpan - gapDelta, 8, 98);
      const height = clampPct(relH * newSpan - gapDelta, 8, 98);
      return { ...el, x, y, width, height };
    }),
  };
}

/**
 * Calculates real effective Print DPI for a photo slot based on spread dimensions in inches.
 */
export function calculateEffectiveDpi(
  element: PhotoElement,
  photo: PhotoAsset | undefined,
  spreadWidthInches: number,
  spreadHeightInches: number
): DpiCheckResult {
  const printWidthInches = Math.max(0.25, (element.width / 100) * spreadWidthInches);
  const printHeightInches = Math.max(0.25, (element.height / 100) * spreadHeightInches);

  if (!photo) {
    return {
      effectiveDpi: 300,
      status: 'optimal',
      printWidthInches: Number(printWidthInches.toFixed(2)),
      printHeightInches: Number(printHeightInches.toFixed(2)),
    };
  }

  const zoom = Math.max(1, element.adjustments.cropZoom || 1);
  const dpiX = photo.width / zoom / printWidthInches;
  const dpiY = photo.height / zoom / printHeightInches;
  const effectiveDpi = Math.round(Math.min(dpiX, dpiY));

  let status: DpiCheckResult['status'] = 'optimal';
  if (effectiveDpi < 150) status = 'critical';
  else if (effectiveDpi < 220) status = 'warning';

  return {
    effectiveDpi,
    status,
    printWidthInches: Number(printWidthInches.toFixed(2)),
    printHeightInches: Number(printHeightInches.toFixed(2)),
  };
}

/**
 * Snap-to-grid and smart alignment guide calculation for interactive manual editing.
 */
export function snapElementPosition(
  target: { x: number; y: number; width: number; height: number },
  siblings: CanvasElement[],
  enabled: boolean,
  threshold: number = 1.2
): SnapResult {
  if (!enabled) {
    return { x: target.x, y: target.y, guides: [] };
  }

  let snappedX = target.x;
  let snappedY = target.y;
  const guides: SnapGuide[] = [];

  const xAnchors: Array<{ pos: number; label: string }> = [
    { pos: 4, label: 'Safe Left' },
    { pos: 25, label: 'Left Page Center' },
    { pos: 50, label: 'Spine Center' },
    { pos: 75, label: 'Right Page Center' },
    { pos: 96, label: 'Safe Right' },
  ];

  const yAnchors: Array<{ pos: number; label: string }> = [
    { pos: 6, label: 'Safe Top' },
    { pos: 50, label: 'Horizontal Center' },
    { pos: 94, label: 'Safe Bottom' },
  ];

  for (const sib of siblings) {
    xAnchors.push({ pos: sib.x, label: 'Align Left' });
    xAnchors.push({ pos: sib.x + sib.width / 2, label: 'Align Center' });
    xAnchors.push({ pos: sib.x + sib.width, label: 'Align Right' });

    yAnchors.push({ pos: sib.y, label: 'Align Top' });
    yAnchors.push({ pos: sib.y + sib.height / 2, label: 'Align Middle' });
    yAnchors.push({ pos: sib.y + sib.height, label: 'Align Bottom' });
  }

  // Check left, center, right of target against X anchors
  for (const anchor of xAnchors) {
    if (Math.abs(target.x - anchor.pos) <= threshold) {
      snappedX = anchor.pos;
      guides.push({ axis: 'x', position: anchor.pos, label: anchor.label });
      break;
    }
    if (Math.abs(target.x + target.width / 2 - anchor.pos) <= threshold) {
      snappedX = anchor.pos - target.width / 2;
      guides.push({ axis: 'x', position: anchor.pos, label: anchor.label });
      break;
    }
    if (Math.abs(target.x + target.width - anchor.pos) <= threshold) {
      snappedX = anchor.pos - target.width;
      guides.push({ axis: 'x', position: anchor.pos, label: anchor.label });
      break;
    }
  }

  // Check top, middle, bottom of target against Y anchors
  for (const anchor of yAnchors) {
    if (Math.abs(target.y - anchor.pos) <= threshold) {
      snappedY = anchor.pos;
      guides.push({ axis: 'y', position: anchor.pos, label: anchor.label });
      break;
    }
    if (Math.abs(target.y + target.height / 2 - anchor.pos) <= threshold) {
      snappedY = anchor.pos - target.height / 2;
      guides.push({ axis: 'y', position: anchor.pos, label: anchor.label });
      break;
    }
    if (Math.abs(target.y + target.height - anchor.pos) <= threshold) {
      snappedY = anchor.pos - target.height;
      guides.push({ axis: 'y', position: anchor.pos, label: anchor.label });
      break;
    }
  }

  return {
    x: Number(snappedX.toFixed(2)),
    y: Number(snappedY.toFixed(2)),
    guides,
  };
}

function clampPct(val: number, min: number, max: number): number {
  return Number(Math.max(min, Math.min(max, val)).toFixed(2));
}
