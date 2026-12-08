import type {
  AlbumSpread,
  CanvasElement,
  LutPreset,
  PhotoAdjustments,
  PhotoAsset,
  PhotoElement,
  PrintGuideSettings,
  StickerElement,
  TextElement,
} from '../types/studio';
import { buildToneCurveLut, computeDHashFromGray9x8, scoreBlurFromLuminance } from './photoAnalysis';
import { STUDIO_STICKERS } from './themes';

const imageCache = new Map<string, HTMLImageElement>();
const processedCache = new Map<string, HTMLCanvasElement>();
const MAX_PROCESSED_CACHE = 40;

export function loadStudioImage(src: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export function getCachedImage(src: string): HTMLImageElement | null {
  const img = imageCache.get(src);
  if (img && img.complete && img.naturalWidth > 0) return img;
  return null;
}

/**
 * Analyzes an HTMLImageElement in-browser for perceptual dHash, Laplacian blur score, and mean luminance.
 */
export function analyzeImageInBrowser(img: HTMLImageElement): {
  dHash: string;
  blurScore: number;
  isBlurry: boolean;
  meanLuminance: number;
} {
  // 1. 9x8 dHash canvas
  const hashCanvas = document.createElement('canvas');
  hashCanvas.width = 9;
  hashCanvas.height = 8;
  const hCtx = hashCanvas.getContext('2d', { willReadFrequently: true });
  let dHash = '0000000000000000';
  if (hCtx) {
    hCtx.drawImage(img, 0, 0, 9, 8);
    const data = hCtx.getImageData(0, 0, 9, 8).data;
    const gray = new Uint8Array(72);
    for (let i = 0; i < 72; i++) {
      gray[i] = Math.round(
        0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
      );
    }
    dHash = computeDHashFromGray9x8(gray);
  }

  // 2. 64x64 blur & luminance canvas
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = 64;
  blurCanvas.height = 64;
  const bCtx = blurCanvas.getContext('2d', { willReadFrequently: true });
  let blurScore = 120;
  let meanLuminance = 128;
  if (bCtx) {
    bCtx.drawImage(img, 0, 0, 64, 64);
    const data = bCtx.getImageData(0, 0, 64, 64).data;
    const gray = new Uint8Array(64 * 64);
    let lumSum = 0;
    for (let i = 0; i < 64 * 64; i++) {
      const lum = Math.round(
        0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
      );
      gray[i] = lum;
      lumSum += lum;
    }
    meanLuminance = Math.round(lumSum / (64 * 64));
    blurScore = scoreBlurFromLuminance(gray, 64, 64);
  }

  return {
    dHash,
    blurScore,
    isBlurry: blurScore < 42,
    meanLuminance,
  };
}

function applyLutColor(
  r: number,
  g: number,
  b: number,
  preset: LutPreset
): [number, number, number] {
  switch (preset) {
    case 'kodak-portra':
      return [
        Math.min(255, r * 1.04 + 6),
        Math.min(255, g * 1.01 + 2),
        Math.max(0, b * 0.94 + 4),
      ];
    case 'fuji-velvia':
      return [
        Math.min(255, r * 1.06),
        Math.min(255, g * 1.08),
        Math.min(255, b * 1.05),
      ];
    case 'leica-mono': {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const c = Math.max(0, Math.min(255, (lum - 128) * 1.18 + 128));
      return [c, c, c];
    }
    case 'warm-champagne':
      return [
        Math.min(255, r * 1.08 + 8),
        Math.min(255, g * 1.03 + 3),
        Math.max(0, b * 0.88),
      ];
    case 'cinematic-teal': {
      const lum = (r + g + b) / 3;
      const shadowMix = Math.max(0, 1 - lum / 140);
      const hiMix = Math.max(0, (lum - 115) / 140);
      return [
        Math.max(0, Math.min(255, r - shadowMix * 14 + hiMix * 16)),
        Math.max(0, Math.min(255, g + shadowMix * 5 + hiMix * 5)),
        Math.max(0, Math.min(255, b + shadowMix * 18 - hiMix * 12)),
      ];
    }
    case 'matte-editorial':
      return [
        Math.min(255, r * 0.9 + 18),
        Math.min(255, g * 0.9 + 17),
        Math.min(255, b * 0.9 + 15),
      ];
    case 'royal-gold':
      return [
        Math.min(255, (r - 128) * 1.1 + 136),
        Math.min(255, (g - 128) * 1.08 + 131),
        Math.max(0, (b - 128) * 1.04 + 116),
      ];
    default:
      return [r, g, b];
  }
}

function adjustmentsHavePixelOps(adj: PhotoAdjustments): boolean {
  const defaultCurve =
    adj.curvePoints.length === 5 &&
    adj.curvePoints.every((pt, idx) => pt.x === idx * 64 || (idx === 4 && pt.x === 255)) &&
    adj.curvePoints.every((pt) => pt.x === pt.y);

  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.exposure !== 0 ||
    adj.highlights !== 0 ||
    adj.shadows !== 0 ||
    adj.saturation !== 0 ||
    adj.vibrance !== 0 ||
    adj.temperature !== 0 ||
    adj.tint !== 0 ||
    adj.sharpen !== 0 ||
    adj.clarity !== 0 ||
    adj.denoise !== 0 ||
    adj.skinSmooth !== 0 ||
    adj.levelsBlack !== 0 ||
    adj.levelsMid !== 1 ||
    adj.levelsWhite !== 255 ||
    !defaultCurve ||
    adj.lutPreset !== 'none' ||
    adj.bgMode !== 'original' ||
    adj.healStrokes.length > 0
  );
}

/**
 * Produces a processed offscreen canvas for a photo using Photoshop-grade pixel operations.
 */
export function getProcessedPhotoCanvas(
  img: HTMLImageElement,
  adj: PhotoAdjustments,
  maxDim: number = 720
): HTMLCanvasElement {
  const key = `${img.src}|${maxDim}|${JSON.stringify(adj)}`;
  const cached = processedCache.get(key);
  if (cached) return cached;

  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return off;

  ctx.drawImage(img, 0, 0, w, h);

  if (!adjustmentsHavePixelOps(adj)) {
    cacheProcessed(key, off);
    return off;
  }

  // Background blur/replace pre-pass
  let blurredBackup: Uint8ClampedArray | null = null;
  if (adj.bgMode === 'blur-backdrop') {
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = w;
    blurCanvas.height = h;
    const bCtx = blurCanvas.getContext('2d', { willReadFrequently: true });
    if (bCtx) {
      bCtx.filter = 'blur(10px)';
      bCtx.drawImage(img, 0, 0, w, h);
      blurredBackup = bCtx.getImageData(0, 0, w, h).data;
    }
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Sample border reference color for background matting
  const cornerIdx = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4,
  ];
  let bgRefR = 0;
  let bgRefG = 0;
  let bgRefB = 0;
  for (const idx of cornerIdx) {
    bgRefR += data[idx];
    bgRefG += data[idx + 1];
    bgRefB += data[idx + 2];
  }
  bgRefR /= 4;
  bgRefG /= 4;
  bgRefB /= 4;

  const replRgb = hexToRgb(adj.bgReplacementColor);
  const toneLut = buildToneCurveLut(
    adj.curvePoints,
    adj.levelsBlack,
    adj.levelsMid,
    adj.levelsWhite
  );

  const expMul = Math.pow(2, adj.exposure / 100);
  const brightAdd = adj.brightness * 1.4;
  const contrastFactor =
    (259 * (adj.contrast * 1.6 + 255)) / (255 * (259 - adj.contrast * 1.6));
  const satFactor = 1 + adj.saturation / 100;
  const vibFactor = adj.vibrance / 100;
  const tempShift = adj.temperature * 0.55;
  const tintShift = adj.tint * 0.45;
  const hiShift = adj.highlights * 0.55;
  const shShift = adj.shadows * 0.65;
  const bgTol = adj.bgTolerance * 2.4;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    let a = data[i + 3];

    // Background removal / replacement / backdrop blur (preserves central subject ellipse)
    if (adj.bgMode !== 'original') {
      const px = (i / 4) % w;
      const py = Math.floor(i / 4 / w);
      const nx = (px - w * 0.5) / (w * 0.42);
      const ny = (py - h * 0.48) / (h * 0.45);
      const centerDist = Math.sqrt(nx * nx + ny * ny);
      const colorDist = Math.sqrt(
        (r - bgRefR) * (r - bgRefR) +
          (g - bgRefG) * (g - bgRefG) +
          (b - bgRefB) * (b - bgRefB)
      );
      const isBackground = colorDist < bgTol || centerDist > 1.05;
      if (isBackground && centerDist > 0.62) {
        const edgeBlend = Math.min(1, Math.max(0, (centerDist - 0.62) / 0.35));
        if (adj.bgMode === 'remove-transparent') {
          a = Math.round(a * (1 - edgeBlend));
        } else if (adj.bgMode === 'replace-color') {
          r = r * (1 - edgeBlend) + replRgb[0] * edgeBlend;
          g = g * (1 - edgeBlend) + replRgb[1] * edgeBlend;
          b = b * (1 - edgeBlend) + replRgb[2] * edgeBlend;
        } else if (adj.bgMode === 'blur-backdrop' && blurredBackup) {
          r = r * (1 - edgeBlend) + blurredBackup[i] * edgeBlend;
          g = g * (1 - edgeBlend) + blurredBackup[i + 1] * edgeBlend;
          b = b * (1 - edgeBlend) + blurredBackup[i + 2] * edgeBlend;
        }
      }
    }

    // Exposure & Brightness
    r = r * expMul + brightAdd;
    g = g * expMul + brightAdd;
    b = b * expMul + brightAdd;

    // White Balance (Temperature + Tint)
    r += tempShift;
    b -= tempShift;
    g -= tintShift * 0.6;
    r += tintShift * 0.3;
    b += tintShift * 0.3;

    // Highlights & Shadows recovery
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (lum > 0.55 && hiShift !== 0) {
      const hiWeight = (lum - 0.55) / 0.45;
      r += hiShift * hiWeight;
      g += hiShift * hiWeight;
      b += hiShift * hiWeight;
    } else if (lum < 0.45 && shShift !== 0) {
      const shWeight = (0.45 - lum) / 0.45;
      r += shShift * shWeight;
      g += shShift * shWeight;
      b += shShift * shWeight;
    }

    // Contrast
    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    // Saturation & Vibrance (vibrance boosts muted pixels while protecting skin tones)
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const curSat = maxC > 0 ? (maxC - minC) / maxC : 0;
    const totalSat = Math.max(0, satFactor + vibFactor * (1 - curSat) * 0.85);
    r = gray + (r - gray) * totalSat;
    g = gray + (g - gray) * totalSat;
    b = gray + (b - gray) * totalSat;

    // Clamp & Tone Curve + Levels LUT
    r = toneLut[Math.max(0, Math.min(255, Math.round(r)))];
    g = toneLut[Math.max(0, Math.min(255, Math.round(g)))];
    b = toneLut[Math.max(0, Math.min(255, Math.round(b)))];

    // Studio LUT Color Preset
    if (adj.lutPreset !== 'none') {
      [r, g, b] = applyLutColor(r, g, b, adj.lutPreset);
    }

    data[i] = Math.max(0, Math.min(255, Math.round(r)));
    data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
    data[i + 3] = a;
  }

  // Sharpen / Clarity / Denoise / Skin Smooth spatial pass
  const sharpenAmt = (adj.sharpen + Math.max(0, adj.clarity) * 0.7) / 100;
  const smoothAmt = (adj.denoise + adj.skinSmooth * 0.9 + Math.max(0, -adj.clarity) * 0.6) / 100;

  if (sharpenAmt > 0.02 || smoothAmt > 0.02) {
    const src = new Uint8ClampedArray(data);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c];
          const avg =
            (src[idx - 4 + c] +
              src[idx + 4 + c] +
              src[idx - w * 4 + c] +
              src[idx + w * 4 + c]) *
            0.25;
          let out = center;
          if (smoothAmt > 0.02) {
            // Preserve strong edges during skin smoothing / denoise
            const diff = Math.abs(center - avg);
            const edgeFactor = diff < 32 ? Math.min(0.85, smoothAmt) : smoothAmt * 0.2;
            out = out * (1 - edgeFactor) + avg * edgeFactor;
          }
          if (sharpenAmt > 0.02) {
            out = out + (center - avg) * sharpenAmt * 1.4;
          }
          data[idx + c] = Math.max(0, Math.min(255, Math.round(out)));
        }
      }
    }
  }

  // Magic Eraser / Spot Healing Inpainting Strokes
  if (adj.healStrokes.length > 0) {
    const src = new Uint8ClampedArray(data);
    for (const stroke of adj.healStrokes) {
      const cx = Math.round(stroke.x * w);
      const cy = Math.round(stroke.y * h);
      const rad = Math.max(4, Math.round(stroke.radius * Math.min(w, h)));
      const radSq = rad * rad;

      // Sample average ring around spot to seamlessly blend surrounding texture
      let ringR = 0;
      let ringG = 0;
      let ringB = 0;
      let ringCount = 0;
      const sampleRad = Math.round(rad * 1.35);
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 10) {
        const sx = Math.max(0, Math.min(w - 1, Math.round(cx + Math.cos(angle) * sampleRad)));
        const sy = Math.max(0, Math.min(h - 1, Math.round(cy + Math.sin(angle) * sampleRad)));
        const sIdx = (sy * w + sx) * 4;
        ringR += src[sIdx];
        ringG += src[sIdx + 1];
        ringB += src[sIdx + 2];
        ringCount++;
      }
      if (ringCount === 0) continue;
      ringR /= ringCount;
      ringG /= ringCount;
      ringB /= ringCount;

      for (let dy = -rad; dy <= rad; dy++) {
        const py = cy + dy;
        if (py < 0 || py >= h) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const px = cx + dx;
          if (px < 0 || px >= w) continue;
          const distSq = dx * dx + dy * dy;
          if (distSq > radSq) continue;
          const t = 1 - Math.sqrt(distSq) / rad;
          const feather = t * t * (3 - 2 * t);
          const idx = (py * w + px) * 4;
          // Blend ring patch + slight mirrored texture offset for realistic spot healing
          const mirrorX = Math.max(0, Math.min(w - 1, cx + dx + Math.round(rad * 1.15)));
          const mirrorY = Math.max(0, Math.min(h - 1, cy + dy));
          const mIdx = (mirrorY * w + mirrorX) * 4;
          const targetR = stroke.mode === 'heal' ? ringR * 0.65 + src[mIdx] * 0.35 : ringR;
          const targetG = stroke.mode === 'heal' ? ringG * 0.65 + src[mIdx + 1] * 0.35 : ringG;
          const targetB = stroke.mode === 'heal' ? ringB * 0.65 + src[mIdx + 2] * 0.35 : ringB;

          data[idx] = Math.round(data[idx] * (1 - feather) + targetR * feather);
          data[idx + 1] = Math.round(data[idx + 1] * (1 - feather) + targetG * feather);
          data[idx + 2] = Math.round(data[idx + 2] * (1 - feather) + targetB * feather);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  cacheProcessed(key, off);
  return off;
}

function cacheProcessed(key: string, canvas: HTMLCanvasElement): void {
  if (processedCache.size >= MAX_PROCESSED_CACHE) {
    const firstKey = processedCache.keys().next().value;
    if (firstKey) processedCache.delete(firstKey);
  }
  processedCache.set(key, canvas);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [20, 23, 29];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export interface SpreadRenderOptions {
  guides?: PrintGuideSettings;
  selectedElementId?: string | null;
  compareSplitPct?: number | null; // 0..100 for before/after split-screen on selected photo
  highResExport?: boolean;
  includeTrimMarks?: boolean;
  isProofWatermark?: boolean;
}

/**
 * Renders a complete AlbumSpread onto an HTML5 Canvas at preview or 300 DPI print resolution.
 */
export function renderSpreadToCanvas(
  canvas: HTMLCanvasElement,
  spread: AlbumSpread,
  photosMap: Map<string, PhotoAsset>,
  options: SpreadRenderOptions = {}
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  ctx.save();
  ctx.clearRect(0, 0, W, H);

  // 1. Spread Paper Background
  ctx.fillStyle = spread.backgroundColor;
  ctx.fillRect(0, 0, W, H);
  drawSpreadPattern(ctx, W, H, spread.backgroundPattern, spread.backgroundColor);

  // Subtle realistic book crease in center spine
  const spineGrad = ctx.createLinearGradient(W * 0.47, 0, W * 0.53, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
  spineGrad.addColorStop(0.45, 'rgba(0,0,0,0.08)');
  spineGrad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  spineGrad.addColorStop(0.55, 'rgba(0,0,0,0.08)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(W * 0.47, 0, W * 0.06, H);

  // 2. Render sorted visible elements
  const sorted = [...spread.elements]
    .filter((el) => el.visible)
    .sort((a, b) => a.zIndex - b.zIndex);

  for (const el of sorted) {
    if (el.type === 'photo') {
      drawPhotoElement(ctx, W, H, el, photosMap, options);
    } else if (el.type === 'text') {
      drawTextElement(ctx, W, H, el);
    } else if (el.type === 'sticker') {
      drawStickerElement(ctx, W, H, el);
    }
  }

  // 3. Print Safety Guides (Bleed, Trim, Safe Zone, Spine Fold, Grid)
  if (options.guides && !options.highResExport) {
    drawPrintGuides(ctx, W, H, options.guides);
  }

  if (options.includeTrimMarks && options.highResExport) {
    drawPrintCropMarks(ctx, W, H);
  }

  ctx.restore();
}

function drawSpreadPattern(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  pattern: AlbumSpread['backgroundPattern'],
  bgHex: string
): void {
  const [r, g, b] = hexToRgb(bgHex);
  const isDark = 0.299 * r + 0.587 * g + 0.114 * b < 120;

  if (pattern === 'linen' || pattern === 'vellum') {
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
    ctx.lineWidth = 1;
    const step = Math.max(8, Math.round(W / 120));
    for (let x = 0; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
  } else if (pattern === 'royal-border') {
    const pad = W * 0.018;
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.35)';
    ctx.lineWidth = Math.max(1.5, W * 0.0014);
    ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.18)';
    ctx.strokeRect(pad * 1.5, pad * 1.5, W - pad * 3, H - pad * 3);
  } else if (pattern === 'charcoal-grain' || pattern === 'marble') {
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.1, W * 0.5, H * 0.5, W * 0.7);
    grad.addColorStop(0, isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, isDark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.06)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  } else if (pattern === 'cinematic-smoke') {
    // Rich warm mahogany-to-obsidian studio gradient
    const baseGrad = ctx.createRadialGradient(W * 0.5, H * 0.36, W * 0.04, W * 0.5, H * 0.5, W * 0.72);
    baseGrad.addColorStop(0, '#4A2512');
    baseGrad.addColorStop(0.42, '#221109');
    baseGrad.addColorStop(1, '#0A0604');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    // Golden center-stage spotlight glow
    const spot = ctx.createRadialGradient(W * 0.5, H * 0.66, W * 0.02, W * 0.5, H * 0.66, W * 0.34);
    spot.addColorStop(0, 'rgba(246, 198, 114, 0.38)');
    spot.addColorStop(0.45, 'rgba(210, 140, 62, 0.16)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, W, H);

    // Volumetric low-lying stage smoke puffs along lower third
    const smokePuffs = [
      [0.14, 0.86, 0.24, 'rgba(198, 184, 170, 0.15)'],
      [0.32, 0.82, 0.22, 'rgba(222, 196, 166, 0.16)'],
      [0.5, 0.9, 0.3, 'rgba(242, 210, 162, 0.18)'],
      [0.68, 0.83, 0.23, 'rgba(216, 194, 170, 0.16)'],
      [0.86, 0.87, 0.24, 'rgba(186, 174, 162, 0.14)'],
    ] as const;
    for (const [cx, cy, rad, col] of smokePuffs) {
      const puff = ctx.createRadialGradient(W * cx, H * cy, 0, W * cx, H * cy, W * rad);
      puff.addColorStop(0, col);
      puff.addColorStop(1, 'rgba(12, 7, 5, 0)');
      ctx.fillStyle = puff;
      ctx.fillRect(0, 0, W, H);
    }

    // Top-corner warm studio lens vignette
    const vig = ctx.createLinearGradient(0, 0, 0, H);
    vig.addColorStop(0, 'rgba(8, 4, 2, 0.32)');
    vig.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(8, 4, 2, 0.45)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  } else if (pattern === 'floral-blush') {
    const blush = ctx.createLinearGradient(0, 0, W, H);
    blush.addColorStop(0, '#FBF6F1');
    blush.addColorStop(0.55, '#F6ECE3');
    blush.addColorStop(1, '#EFE0D4');
    ctx.fillStyle = blush;
    ctx.fillRect(0, 0, W, H);

    // Subtle soft rose aura behind right-side typography
    const glow = ctx.createRadialGradient(W * 0.76, H * 0.48, 0, W * 0.76, H * 0.48, W * 0.32);
    glow.addColorStop(0, 'rgba(255, 252, 249, 0.75)');
    glow.addColorStop(1, 'rgba(235, 206, 186, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Watercolor champagne-rose floral clusters in corners & along upper wave
    drawFloralCornerCluster(ctx, W * 0.96, H * 0.08, W * 0.11, 2.4, '#C9A383', '#E3C7AE');
    drawFloralCornerCluster(ctx, W * 0.94, H * 0.92, W * 0.13, -2.2, '#C89F7E', '#E5CCB6');
    drawFloralCornerCluster(ctx, W * 0.56, H * 0.06, W * 0.09, 1.1, '#D2B093', '#EAD5C2');
  } else if (pattern === 'botanical-torn') {
    const paper = ctx.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, '#F6F4EC');
    paper.addColorStop(1, '#EAE7DC');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    // Delicate watercolor botanical greenery sprigs & cream blossoms
    drawBotanicalGreeneryCluster(ctx, W * 0.96, H * 0.08, W * 0.12, 2.5);
    drawBotanicalGreeneryCluster(ctx, W * 0.95, H * 0.92, W * 0.12, -2.3);
    drawBotanicalGreeneryCluster(ctx, W * 0.54, H * 0.92, W * 0.08, -0.8);
    drawBotanicalBlossom(ctx, W * 0.46, H * 0.13, W * 0.032, '#F3DFAA', '#D6A44B');
  }
}

function drawFloralCornerCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleOffset: number,
  petalDark: string,
  petalLight: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleOffset);
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.34;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(size * 0.25, -size * 0.28, size * 0.78, -size * 0.22, size * (0.85 + (i % 2) * 0.22), 0);
    ctx.bezierCurveTo(size * 0.78, size * 0.22, size * 0.25, size * 0.28, 0, 0);
    ctx.fillStyle = i % 2 === 0 ? petalLight : petalDark;
    ctx.globalAlpha = i % 2 === 0 ? 0.52 : 0.34;
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 108, 72, 0.28)';
    ctx.lineWidth = Math.max(1, size * 0.012);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBotanicalGreeneryCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleOffset: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleOffset);
  // Central botanical stem
  ctx.strokeStyle = 'rgba(92, 114, 78, 0.45)';
  ctx.lineWidth = Math.max(1.2, size * 0.015);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.45, -size * 0.12, size * 0.95, 0);
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const t = 0.22 + i * 0.1;
    const side = i % 2 === 0 ? -1 : 1;
    ctx.save();
    ctx.translate(size * t, 0);
    ctx.rotate(side * (0.55 + (i % 3) * 0.15));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(size * 0.12, -size * 0.09, size * 0.32, -size * 0.08, size * 0.42, 0);
    ctx.bezierCurveTo(size * 0.32, size * 0.08, size * 0.12, size * 0.09, 0, 0);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(110, 134, 90, 0.34)' : 'rgba(148, 168, 124, 0.28)';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawBotanicalBlossom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rad: number,
  petalColor: string,
  centerColor: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5);
    ctx.beginPath();
    ctx.ellipse(rad * 0.55, 0, rad * 0.55, rad * 0.28, 0, 0, Math.PI * 2);
    ctx.fillStyle = petalColor;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, rad * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = centerColor;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.restore();
}

function drawPhotoElement(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  el: PhotoElement,
  photosMap: Map<string, PhotoAsset>,
  options: SpreadRenderOptions
): void {
  const x = (el.x / 100) * W;
  const y = (el.y / 100) * H;
  const w = (el.width / 100) * W;
  const h = (el.height / 100) * H;
  const scaleUnit = W / 1200;

  ctx.save();
  ctx.globalAlpha = el.opacity;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(((el.rotation + el.adjustments.rotation) * Math.PI) / 180);

  // Radial golden spotlight halo behind foreground cutouts / spotlight hero portraits
  if (el.glowIntensity && el.glowIntensity > 0) {
    const [gr, gg, gb] = hexToRgb(el.glowColor || '#F3C16B');
    const alpha = Math.min(0.85, (el.glowIntensity / 100) * 0.72);
    const haloRad = Math.max(w, h) * 0.72;
    const halo = ctx.createRadialGradient(0, -h * 0.04, Math.min(w, h) * 0.08, 0, 0, haloRad);
    halo.addColorStop(0, `rgba(${gr},${gg},${gb},${alpha})`);
    halo.addColorStop(0.45, `rgba(${gr},${gg},${gb},${(alpha * 0.42).toFixed(3)})`);
    halo.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, haloRad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Drop shadow (skip hard box shadow for soft cutout / organic wave / torn masks)
  const isOrganicMask =
    el.adjustments.maskShape === 'halo-cutout' ||
    el.adjustments.maskShape === 'wave-left' ||
    el.adjustments.maskShape === 'wave-right' ||
    el.adjustments.maskShape === 'torn-left' ||
    el.adjustments.maskShape === 'torn-right';
  if (el.shadowBlur > 0 && !isOrganicMask) {
    ctx.shadowColor = el.shadowColor || 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = el.shadowBlur * scaleUnit;
    ctx.shadowOffsetY = 4 * scaleUnit;
  }

  // Frame backing for Polaroid / Museum Mat / Gold Filigree
  const polaroidBottom = el.frameStyle === 'polaroid' ? Math.max(18, h * 0.12) : 0;
  const matPad =
    el.frameStyle === 'museum-mat'
      ? Math.max(10, Math.min(w, h) * 0.06)
      : el.frameStyle === 'polaroid'
        ? Math.max(8, Math.min(w, h) * 0.04)
        : 0;

  if (matPad > 0) {
    ctx.fillStyle = el.frameStyle === 'polaroid' ? '#FFFFFF' : '#F8F7F4';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  const innerX = -w / 2 + matPad;
  const innerY = -h / 2 + matPad;
  const innerW = Math.max(4, w - matPad * 2);
  const innerH = Math.max(4, h - matPad * 2 - polaroidBottom);

  const photo = el.photoId ? photosMap.get(el.photoId) : undefined;
  const img = photo ? getCachedImage(photo.src) : null;

  ctx.save();
  applyMaskPath(ctx, innerX, innerY, innerW, innerH, el.adjustments.maskShape, el.borderRadius * scaleUnit);
  ctx.clip();

  if (img) {
    const maxDim = options.highResExport ? 2400 : 720;
    const processed = getProcessedPhotoCanvas(img, el.adjustments, maxDim);

    ctx.globalCompositeOperation = el.adjustments.blendMode || 'source-over';

    const drawFitted = (source: CanvasImageSource, sw: number, sh: number) => {
      ctx.save();
      if (el.adjustments.flipH || el.adjustments.flipV) {
        ctx.scale(el.adjustments.flipH ? -1 : 1, el.adjustments.flipV ? -1 : 1);
      }
      const zoom = Math.max(1, el.adjustments.cropZoom || 1);
      const scale = Math.max(innerW / sw, innerH / sh) * zoom;
      const drawW = sw * scale;
      const drawH = sh * scale;
      const maxOffsetX = Math.max(0, (drawW - innerW) / 2);
      const maxOffsetY = Math.max(0, (drawH - innerH) / 2);
      const rawOffsetX = (el.adjustments.cropOffsetX || 0) * drawW;
      const rawOffsetY = (el.adjustments.cropOffsetY || 0) * drawH;
      const offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, rawOffsetX));
      const offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, rawOffsetY));
      ctx.drawImage(source, -drawW / 2 + offsetX, -drawH / 2 + offsetY, drawW, drawH);
      ctx.restore();
    };

    const showSplit =
      !options.highResExport &&
      options.selectedElementId === el.id &&
      typeof options.compareSplitPct === 'number';

    const bottomFadePct = el.adjustments.bottomFade ?? 0;
    const needsAlphaFeather =
      !showSplit && (bottomFadePct > 0 || el.adjustments.maskShape === 'halo-cutout');

    if (needsAlphaFeather) {
      // Render to a scratch canvas so bottom mist fade and halo cutout edges blend transparently
      const scratch = document.createElement('canvas');
      const sw = Math.max(8, Math.round(innerW));
      const sh = Math.max(8, Math.round(innerH));
      scratch.width = sw;
      scratch.height = sh;
      const sCtx = scratch.getContext('2d');
      if (sCtx) {
        sCtx.save();
        sCtx.translate(sw / 2, sh / 2);
        if (el.adjustments.flipH || el.adjustments.flipV) {
          sCtx.scale(el.adjustments.flipH ? -1 : 1, el.adjustments.flipV ? -1 : 1);
        }
        const zoom = Math.max(1, el.adjustments.cropZoom || 1);
        const sc = Math.max(sw / processed.width, sh / processed.height) * zoom;
        const dw = processed.width * sc;
        const dh = processed.height * sc;
        const maxOx = Math.max(0, (dw - sw) / 2);
        const maxOy = Math.max(0, (dh - sh) / 2);
        const ox = Math.max(-maxOx, Math.min(maxOx, (el.adjustments.cropOffsetX || 0) * dw));
        const oy = Math.max(-maxOy, Math.min(maxOy, (el.adjustments.cropOffsetY || 0) * dh));
        sCtx.drawImage(processed, -dw / 2 + ox, -dh / 2 + oy, dw, dh);
        sCtx.restore();

        // Real alpha fade mask along the bottom edge (melts cleanly into dark smoke or paper)
        if (bottomFadePct > 0) {
          sCtx.save();
          sCtx.globalCompositeOperation = 'destination-in';
          const fadeStart = Math.max(0.12, 1 - bottomFadePct / 100);
          const fadeGrad = sCtx.createLinearGradient(0, 0, 0, sh);
          fadeGrad.addColorStop(0, 'rgba(0,0,0,1)');
          fadeGrad.addColorStop(fadeStart, 'rgba(0,0,0,1)');
          fadeGrad.addColorStop(1, 'rgba(0,0,0,0)');
          sCtx.fillStyle = fadeGrad;
          sCtx.fillRect(0, 0, sw, sh);
          sCtx.restore();
        }

        // Soft feathered portrait silhouette edges for halo-cutout hero layer
        if (el.adjustments.maskShape === 'halo-cutout') {
          sCtx.save();
          sCtx.globalCompositeOperation = 'destination-in';
          const radGrad = sCtx.createRadialGradient(
            sw * 0.5,
            sh * 0.45,
            Math.min(sw, sh) * 0.28,
            sw * 0.5,
            sh * 0.48,
            Math.max(sw, sh) * 0.54
          );
          radGrad.addColorStop(0, 'rgba(0,0,0,1)');
          radGrad.addColorStop(0.68, 'rgba(0,0,0,0.96)');
          radGrad.addColorStop(0.88, 'rgba(0,0,0,0.48)');
          radGrad.addColorStop(1, 'rgba(0,0,0,0)');
          sCtx.fillStyle = radGrad;
          sCtx.fillRect(0, 0, sw, sh);
          sCtx.restore();
        }

        ctx.drawImage(scratch, innerX, innerY, innerW, innerH);
      } else {
        drawFitted(processed, processed.width, processed.height);
      }
    } else if (showSplit) {
      const splitPx = innerX + (innerW * (options.compareSplitPct ?? 50)) / 100;
      // Left side: Original (Before)
      ctx.save();
      ctx.beginPath();
      ctx.rect(innerX, innerY, splitPx - innerX, innerH);
      ctx.clip();
      drawFitted(img, img.naturalWidth, img.naturalHeight);
      ctx.restore();

      // Right side: Edited (After)
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitPx, innerY, innerX + innerW - splitPx, innerH);
      ctx.clip();
      drawFitted(processed, processed.width, processed.height);
      ctx.restore();

      // Split divider line & labels
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#E5A93C';
      ctx.lineWidth = Math.max(2, 2 * scaleUnit);
      ctx.beginPath();
      ctx.moveTo(splitPx, innerY);
      ctx.lineTo(splitPx, innerY + innerH);
      ctx.stroke();

      ctx.fillStyle = 'rgba(11,13,16,0.78)';
      ctx.fillRect(innerX + 8, innerY + 8, 56 * scaleUnit, 22 * scaleUnit);
      ctx.fillRect(innerX + innerW - 60 * scaleUnit, innerY + 8, 52 * scaleUnit, 22 * scaleUnit);
      ctx.fillStyle = '#E8ECF2';
      ctx.font = `600 ${Math.round(11 * scaleUnit)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('BEFORE', innerX + 14, innerY + 23 * scaleUnit);
      ctx.fillText('AFTER', innerX + innerW - 52 * scaleUnit, innerY + 23 * scaleUnit);
    } else {
      drawFitted(processed, processed.width, processed.height);
    }

    // Soft edge feather / vignette mask overlay
    if (el.adjustments.feather > 0 || el.adjustments.maskShape === 'vignette') {
      ctx.globalCompositeOperation = 'source-over';
      const featherPx = Math.max(
        el.adjustments.feather * scaleUnit * 1.4,
        el.adjustments.maskShape === 'vignette' ? Math.min(innerW, innerH) * 0.22 : 0
      );
      const grad = ctx.createRadialGradient(
        0,
        0,
        Math.max(4, Math.min(innerW, innerH) * 0.5 - featherPx),
        0,
        0,
        Math.max(innerW, innerH) * 0.62
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(11,13,16,0.72)');
      ctx.fillStyle = grad;
      ctx.fillRect(innerX, innerY, innerW, innerH);
    }
  } else {
    // Empty slot placeholder (clean studio matte)
    ctx.fillStyle = '#1E232D';
    ctx.fillRect(innerX, innerY, innerW, innerH);
    ctx.strokeStyle = '#384152';
    ctx.setLineDash([6 * scaleUnit, 6 * scaleUnit]);
    ctx.strokeRect(innerX + 4, innerY + 4, innerW - 8, innerH - 8);
    ctx.setLineDash([]);
    ctx.fillStyle = '#8A95A5';
    ctx.font = `500 ${Math.round(13 * scaleUnit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Click or drop photo here', 0, 4 * scaleUnit);
  }
  ctx.restore();

  // Outer Frame Stroke
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if (el.borderWidth > 0 && el.frameStyle !== 'none') {
    if (el.adjustments.maskShape === 'tall-pill' && (el.adjustments.bottomFade ?? 0) > 0) {
      // Elegant glass-gold frame stroke that dissolves softly into the lower mist
      const [br, bg, bb] = hexToRgb(el.borderColor || '#C59A5B');
      const strokeGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      strokeGrad.addColorStop(0, `rgba(${br},${bg},${bb},0.78)`);
      strokeGrad.addColorStop(0.6, `rgba(${br},${bg},${bb},0.48)`);
      strokeGrad.addColorStop(1, `rgba(${br},${bg},${bb},0.06)`);
      ctx.strokeStyle = strokeGrad;
    } else {
      ctx.strokeStyle = el.borderColor || '#D6CBB8';
    }
    ctx.lineWidth = el.borderWidth * scaleUnit;
    applyMaskPath(ctx, -w / 2, -h / 2, w, h, el.adjustments.maskShape, el.borderRadius * scaleUnit);
    ctx.stroke();

    if (el.frameStyle === 'gold-filigree') {
      ctx.strokeStyle = 'rgba(212,163,89,0.55)';
      ctx.lineWidth = Math.max(1, 1.2 * scaleUnit);
      ctx.strokeRect(-w / 2 + 6 * scaleUnit, -h / 2 + 6 * scaleUnit, w - 12 * scaleUnit, h - 12 * scaleUnit);
    } else if (el.frameStyle === 'film-border') {
      ctx.strokeStyle = '#090A0D';
      ctx.lineWidth = 4 * scaleUnit;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
  }

  ctx.restore();
}

function applyMaskPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: PhotoAdjustments['maskShape'],
  radius: number
): void {
  ctx.beginPath();
  if (shape === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  if (shape === 'oval' || shape === 'halo-cutout') {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  if (shape === 'arch') {
    const archR = w / 2;
    const topY = y + Math.min(archR, h * 0.5);
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, topY);
    ctx.arc(x + w / 2, topY, archR, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    return;
  }
  if (shape === 'tall-pill') {
    const pillR = Math.min(w * 0.22, h * 0.12, Math.max(18, radius));
    ctx.roundRect(x, y, w, h, pillR);
    ctx.closePath();
    return;
  }
  if (shape === 'wave-left') {
    // Organic Karizma S-curve wave flowing down the right edge
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.96, y);
    ctx.bezierCurveTo(
      x + w * 0.72,
      y + h * 0.28,
      x + w * 0.66,
      y + h * 0.52,
      x + w * 0.84,
      y + h * 0.78
    );
    ctx.quadraticCurveTo(x + w * 0.92, y + h * 0.9, x + w * 0.88, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }
  if (shape === 'wave-right') {
    // Mirrored organic S-curve wave on the left edge
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w * 0.04, y);
    ctx.bezierCurveTo(
      x + w * 0.28,
      y + h * 0.28,
      x + w * 0.34,
      y + h * 0.52,
      x + w * 0.16,
      y + h * 0.78
    );
    ctx.quadraticCurveTo(x + w * 0.08, y + h * 0.9, x + w * 0.12, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    return;
  }
  if (shape === 'torn-left') {
    // Deterministic hand-torn fine-art deckle edge along the right side
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.81, y);
    const steps = 150;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const py = y + t * h;
      const macroCurve = Math.sin(t * Math.PI * 0.95) * 0.055 + t * 0.035;
      const organicTear =
        Math.sin(i * 0.34) * 0.015 +
        Math.sin(i * 1.13 + 0.7) * 0.009 +
        Math.cos(i * 2.71 + 1.9) * 0.006 +
        Math.sin(i * 5.83) * 0.0035;
      const px = x + w * (0.81 + macroCurve + organicTear);
      ctx.lineTo(px, py);
    }
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }
  if (shape === 'torn-right') {
    // Deterministic hand-torn deckle edge along the left side
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w * 0.19, y);
    const steps = 150;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const py = y + t * h;
      const macroCurve = Math.sin(t * Math.PI * 0.95) * 0.055 + t * 0.035;
      const organicTear =
        Math.sin(i * 0.34) * 0.015 +
        Math.sin(i * 1.13 + 0.7) * 0.009 +
        Math.cos(i * 2.71 + 1.9) * 0.006 +
        Math.sin(i * 5.83) * 0.0035;
      const px = x + w * (0.19 - (macroCurve + organicTear));
      ctx.lineTo(px, py);
    }
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    return;
  }
  const r = shape === 'rounded' ? Math.max(16, Math.min(w, h) * 0.1) : Math.max(0, radius);
  if (r > 0) {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
}

function drawTextElement(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  el: TextElement
): void {
  const x = (el.x / 100) * W;
  const y = (el.y / 100) * H;
  const w = (el.width / 100) * W;
  const h = (el.height / 100) * H;
  const scaleUnit = W / 1600;

  ctx.save();
  ctx.globalAlpha = el.opacity;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((el.rotation * Math.PI) / 180);

  const pxSize = Math.max(12, Math.round(el.fontSize * scaleUnit));
  ctx.font = `${el.fontStyle} ${el.fontWeight} ${pxSize}px "${el.fontFamily}", serif`;
  ctx.fillStyle = el.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = el.textAlign;

  const anchorX = el.textAlign === 'left' ? -w / 2 : el.textAlign === 'right' ? w / 2 : 0;
  const lines = el.text.split('\n');
  const lineH = pxSize * 1.25;
  const startY = -((lines.length - 1) * lineH) / 2;

  lines.forEach((line, i) => {
    ctx.fillText(line, anchorX, startY + i * lineH, w);
  });

  ctx.restore();
}

function drawStickerElement(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  el: StickerElement
): void {
  const def = STUDIO_STICKERS.find((s) => s.id === el.stickerId);
  if (!def) return;

  const x = (el.x / 100) * W;
  const y = (el.y / 100) * H;
  const w = (el.width / 100) * W;
  const h = (el.height / 100) * H;
  const [, , vbW, vbH] = def.viewBox.split(' ').map(Number);

  ctx.save();
  ctx.globalAlpha = el.opacity;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((el.rotation * Math.PI) / 180);
  const scale = Math.min(w / vbW, h / vbH);
  ctx.scale(scale, scale);
  ctx.translate(-vbW / 2, -vbH / 2);

  const path = new Path2D(def.svgPath);
  ctx.strokeStyle = el.color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(path);
  ctx.restore();
}

function drawPrintGuides(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  guides: PrintGuideSettings
): void {
  ctx.save();

  if (guides.showGrid) {
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    const cols = 12;
    const rows = 6;
    for (let c = 1; c < cols; c++) {
      ctx.beginPath();
      ctx.moveTo((W * c) / cols, 0);
      ctx.lineTo((W * c) / cols, H);
      ctx.stroke();
    }
    for (let r = 1; r < rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, (H * r) / rows);
      ctx.lineTo(W, (H * r) / rows);
      ctx.stroke();
    }
  }

  if (guides.showBleed) {
    const bleed = Math.round(W * 0.012);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(bleed, bleed, W - bleed * 2, H - bleed * 2);
  }

  if (guides.showTrim) {
    const trim = Math.round(W * 0.022);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(trim, trim, W - trim * 2, H - trim * 2);
  }

  if (guides.showSafeZone) {
    const safe = Math.round(W * 0.04);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.75)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.strokeRect(safe, safe, W - safe * 2, H - safe * 2);
  }

  if (guides.showSpineFold) {
    ctx.strokeStyle = 'rgba(229, 169, 60, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPrintCropMarks(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const m = Math.round(W * 0.018);
  const len = Math.round(W * 0.014);
  ctx.save();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, W * 0.0008);

  const corners = [
    [m, m, -1, -1],
    [W - m, m, 1, -1],
    [m, H - m, -1, 1],
    [W - m, H - m, 1, 1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 4, cy);
    ctx.lineTo(cx + dx * (4 + len), cy);
    ctx.moveTo(cx, cy + dy * 4);
    ctx.lineTo(cx, cy + dy * (4 + len));
    ctx.stroke();
  }
  ctx.restore();
}
