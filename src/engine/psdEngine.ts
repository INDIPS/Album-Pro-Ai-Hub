import { readPsd, writePsd, type BlendMode as PsdBlendMode, type Layer, type Psd } from 'ag-psd';
import type {
  AlbumSpread,
  BlendMode,
  CanvasElement,
  PhotoAsset,
  PhotoElement,
  StickerElement,
  TextElement,
} from '../types/studio';
import {
  getCachedImage,
  getProcessedPhotoCanvas,
  loadStudioImage,
  renderSpreadToCanvas,
} from './imageProcessor';
import { STUDIO_STICKERS } from './themes';

export interface PsdLayerSpec {
  id: string;
  name: string;
  type: 'background' | 'photo' | 'text' | 'sticker';
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  hidden: boolean;
  blendMode: PsdBlendMode;
}

export interface PsdExportOptions {
  dpi?: number;
  spreadWidthInches: number;
  spreadHeightInches: number;
  maxPixelWidth?: number; // Caps browser RAM while keeping 300 DPI metadata
}

export interface ImportedPsdResult {
  width: number;
  height: number;
  dpi: number;
  layerNames: string[];
  compositeDataUrl: string;
}

export function mapBlendModeToPsd(mode: BlendMode | undefined): PsdBlendMode {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'soft-light':
      return 'soft light';
    case 'luminosity':
      return 'luminosity';
    default:
      return 'normal';
  }
}

/**
 * Pure deterministic calculator for Photoshop PSD document dimensions and layer bounding boxes.
 */
export function buildPsdDocumentSpec(
  spread: AlbumSpread,
  options: PsdExportOptions
): {
  widthPx: number;
  heightPx: number;
  dpi: number;
  layers: PsdLayerSpec[];
} {
  const dpi = options.dpi ?? 300;
  const idealW = Math.round(options.spreadWidthInches * dpi);
  const idealH = Math.round(options.spreadHeightInches * dpi);
  const maxW = options.maxPixelWidth ?? 2800;
  const scale = idealW > maxW ? maxW / idealW : 1;
  const widthPx = Math.max(200, Math.round(idealW * scale));
  const heightPx = Math.max(100, Math.round(idealH * scale));

  const layers: PsdLayerSpec[] = [
    {
      id: `${spread.id}-bg`,
      name: `Spread Background (${spread.backgroundColor})`,
      type: 'background',
      left: 0,
      top: 0,
      width: widthPx,
      height: heightPx,
      opacity: 1,
      hidden: false,
      blendMode: 'normal',
    },
  ];

  const sorted = [...spread.elements].sort((a, b) => a.zIndex - b.zIndex);
  for (const el of sorted) {
    const left = Math.round((el.x / 100) * widthPx);
    const top = Math.round((el.y / 100) * heightPx);
    const width = Math.max(8, Math.round((el.width / 100) * widthPx));
    const height = Math.max(8, Math.round((el.height / 100) * heightPx));
    const blendMode =
      el.type === 'photo' ? mapBlendModeToPsd(el.adjustments.blendMode) : 'normal';

    layers.push({
      id: el.id,
      name: el.name || `${el.type} Layer`,
      type: el.type,
      left,
      top,
      width,
      height,
      opacity: Math.max(0, Math.min(1, el.opacity)),
      hidden: !el.visible,
      blendMode,
    });
  }

  return { widthPx, heightPx, dpi, layers };
}

/**
 * Generates a genuine multi-layer Adobe Photoshop (.psd) Blob for an entire spread,
 * preserving every photo, background, text overlay, and sticker as an editable Photoshop layer.
 */
export async function exportSpreadToPsdBlob(
  spread: AlbumSpread,
  photosMap: Map<string, PhotoAsset>,
  options: PsdExportOptions
): Promise<{ blob: Blob; filename: string; layerCount: number; widthPx: number; heightPx: number }> {
  // Preload all images in this spread
  const srcs = new Set<string>();
  for (const el of spread.elements) {
    if (el.type === 'photo' && el.photoId) {
      const p = photosMap.get(el.photoId);
      if (p?.src) srcs.add(p.src);
    }
  }
  await Promise.all(Array.from(srcs).map((s) => loadStudioImage(s).catch(() => null)));

  const spec = buildPsdDocumentSpec(spread, options);
  const { widthPx, heightPx, dpi } = spec;

  // 1. Composite preview canvas (required by Photoshop / macOS QuickLook / Bridge)
  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = widthPx;
  compositeCanvas.height = heightPx;
  renderSpreadToCanvas(compositeCanvas, spread, photosMap, {
    highResExport: true,
    includeTrimMarks: false,
  });

  // 2. Background layer canvas (preserves cinematic smoke, floral watercolor, and botanical art)
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = widthPx;
  bgCanvas.height = heightPx;
  renderSpreadToCanvas(bgCanvas, { ...spread, elements: [] }, photosMap, {
    highResExport: true,
    includeTrimMarks: false,
  });

  const children: Layer[] = [
    {
      name: `Spread Paper (${spread.backgroundColor})`,
      left: 0,
      top: 0,
      canvas: bgCanvas,
      opacity: 1,
      blendMode: 'normal',
    },
  ];

  // 3. Individual editable Photoshop layers for every spread element
  const sorted = [...spread.elements].sort((a, b) => a.zIndex - b.zIndex);
  for (const el of sorted) {
    const layer = renderElementToPsdLayer(el, widthPx, heightPx, photosMap);
    if (layer) children.push(layer);
  }

  const psd: Psd = {
    width: widthPx,
    height: heightPx,
    channels: 3,
    bitsPerChannel: 8,
    canvas: compositeCanvas,
    children,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
  };

  const arrayBuffer = writePsd(psd, { generateThumbnail: true });
  const blob = new Blob([arrayBuffer], { type: 'image/vnd.adobe.photoshop' });
  const safeTitle = spread.title.replace(/[^a-zA-Z0-9_-]+/g, '_');

  return {
    blob,
    filename: `${safeTitle}_${dpi}DPI_Layered.psd`,
    layerCount: children.length,
    widthPx,
    heightPx,
  };
}

/**
 * Exports a single selected photo as a 2-layer editable Photoshop .PSD:
 * Layer 1: Original Camera Base, Layer 2: Lumina Non-Destructive Grade.
 */
export async function exportSinglePhotoToPsdBlob(
  photoEl: PhotoElement,
  photo: PhotoAsset,
  dpi: number = 300
): Promise<{ blob: Blob; filename: string; widthPx: number; heightPx: number }> {
  const img = await loadStudioImage(photo.src);
  const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const widthPx = Math.max(64, Math.round(img.naturalWidth * scale));
  const heightPx = Math.max(64, Math.round(img.naturalHeight * scale));

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = widthPx;
  baseCanvas.height = heightPx;
  const bCtx = baseCanvas.getContext('2d');
  if (bCtx) bCtx.drawImage(img, 0, 0, widthPx, heightPx);

  const gradedSource = getProcessedPhotoCanvas(img, photoEl.adjustments, 2400);
  const gradedCanvas = document.createElement('canvas');
  gradedCanvas.width = widthPx;
  gradedCanvas.height = heightPx;
  const gCtx = gradedCanvas.getContext('2d');
  if (gCtx) gCtx.drawImage(gradedSource, 0, 0, widthPx, heightPx);

  const psd: Psd = {
    width: widthPx,
    height: heightPx,
    channels: 3,
    bitsPerChannel: 8,
    canvas: gradedCanvas,
    children: [
      {
        name: 'Original Base Photo',
        left: 0,
        top: 0,
        canvas: baseCanvas,
        opacity: 1,
        blendMode: 'normal',
      },
      {
        name: `Lumina Grade (${photoEl.adjustments.lutPreset})`,
        left: 0,
        top: 0,
        canvas: gradedCanvas,
        opacity: photoEl.opacity,
        blendMode: mapBlendModeToPsd(photoEl.adjustments.blendMode),
      },
    ],
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
  };

  const arrayBuffer = writePsd(psd, { generateThumbnail: true });
  const blob = new Blob([arrayBuffer], { type: 'image/vnd.adobe.photoshop' });
  const stem = photo.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');

  return {
    blob,
    filename: `${stem}_Photoshop_Edit.psd`,
    widthPx,
    heightPx,
  };
}

/**
 * Reads an edited Adobe Photoshop (.psd) file back into Lumina Atelier,
 * returning its flattened high-res composite image and layer inventory.
 */
export function importEditedPsdBuffer(arrayBuffer: ArrayBuffer): ImportedPsdResult {
  const psd = readPsd(arrayBuffer, { useImageData: false });
  const width = psd.width || 1400;
  const height = psd.height || 700;
  const dpi = Math.round(psd.imageResources?.resolutionInfo?.horizontalResolution || 300);

  const layerNames: string[] = [];
  const collectNames = (layers?: Layer[]) => {
    if (!layers) return;
    for (const l of layers) {
      if (l.name) layerNames.push(l.name);
      if (l.children) collectNames(l.children);
    }
  };
  collectNames(psd.children);

  let compositeDataUrl = '';
  if (psd.canvas) {
    compositeDataUrl = psd.canvas.toDataURL('image/png');
  } else {
    // Reconstruct composite from visible child layers if PSD was saved without Maximize Compatibility
    const fallback = document.createElement('canvas');
    fallback.width = width;
    fallback.height = height;
    const ctx = fallback.getContext('2d');
    if (ctx && psd.children) {
      for (const layer of psd.children) {
        if (!layer.hidden && layer.canvas) {
          ctx.save();
          ctx.globalAlpha = layer.opacity ?? 1;
          ctx.drawImage(layer.canvas, layer.left ?? 0, layer.top ?? 0);
          ctx.restore();
        }
      }
    }
    compositeDataUrl = fallback.toDataURL('image/png');
  }

  return {
    width,
    height,
    dpi,
    layerNames,
    compositeDataUrl,
  };
}

function renderElementToPsdLayer(
  el: CanvasElement,
  spreadW: number,
  spreadH: number,
  photosMap: Map<string, PhotoAsset>
): Layer | null {
  const left = Math.round((el.x / 100) * spreadW);
  const top = Math.round((el.y / 100) * spreadH);
  const w = Math.max(8, Math.round((el.width / 100) * spreadW));
  const h = Math.max(8, Math.round((el.height / 100) * spreadH));

  const layerCanvas = document.createElement('canvas');
  layerCanvas.width = w;
  layerCanvas.height = h;
  const ctx = layerCanvas.getContext('2d');
  if (!ctx) return null;

  if (el.type === 'photo') {
    const photo = el.photoId ? photosMap.get(el.photoId) : undefined;
    const img = photo ? getCachedImage(photo.src) : null;
    if (img) {
      const processed = getProcessedPhotoCanvas(img, el.adjustments, 2000);
      const zoom = Math.max(1, el.adjustments.cropZoom || 1);
      const scale = Math.max(w / processed.width, h / processed.height) * zoom;
      const drawW = processed.width * scale;
      const drawH = processed.height * scale;
      const maxOx = Math.max(0, (drawW - w) / 2);
      const maxOy = Math.max(0, (drawH - h) / 2);
      const ox = Math.max(-maxOx, Math.min(maxOx, (el.adjustments.cropOffsetX || 0) * drawW));
      const oy = Math.max(-maxOy, Math.min(maxOy, (el.adjustments.cropOffsetY || 0) * drawH));

      ctx.save();
      ctx.translate(w / 2, h / 2);
      if (el.adjustments.flipH || el.adjustments.flipV) {
        ctx.scale(el.adjustments.flipH ? -1 : 1, el.adjustments.flipV ? -1 : 1);
      }
      ctx.drawImage(processed, -drawW / 2 + ox, -drawH / 2 + oy, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#1E232D';
      ctx.fillRect(0, 0, w, h);
    }

    if (el.borderWidth > 0 && el.frameStyle !== 'none') {
      ctx.strokeStyle = el.borderColor || '#D6CBB8';
      ctx.lineWidth = Math.max(2, el.borderWidth * (spreadW / 1200));
      ctx.strokeRect(0, 0, w, h);
    }

    return {
      name: el.name || 'Photo Layer',
      left,
      top,
      canvas: layerCanvas,
      opacity: el.opacity,
      hidden: !el.visible,
      blendMode: mapBlendModeToPsd(el.adjustments.blendMode),
    };
  }

  if (el.type === 'text') {
    const tEl = el as TextElement;
    const pxSize = Math.max(14, Math.round(tEl.fontSize * (spreadW / 1600)));
    ctx.font = `${tEl.fontStyle} ${tEl.fontWeight} ${pxSize}px "${tEl.fontFamily}", serif`;
    ctx.fillStyle = tEl.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = tEl.textAlign;
    const anchorX = tEl.textAlign === 'left' ? 4 : tEl.textAlign === 'right' ? w - 4 : w / 2;
    ctx.fillText(tEl.text, anchorX, h / 2, w - 8);

    return {
      name: `Text · ${tEl.text.slice(0, 24)}`,
      left,
      top,
      canvas: layerCanvas,
      opacity: tEl.opacity,
      hidden: !tEl.visible,
      blendMode: 'normal',
    };
  }

  if (el.type === 'sticker') {
    const sEl = el as StickerElement;
    const def = STUDIO_STICKERS.find((s) => s.id === sEl.stickerId);
    if (def) {
      const [, , vbW, vbH] = def.viewBox.split(' ').map(Number);
      const scale = Math.min(w / vbW, h / vbH);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-vbW / 2, -vbH / 2);
      ctx.strokeStyle = sEl.color;
      ctx.lineWidth = 2.4;
      ctx.stroke(new Path2D(def.svgPath));
      ctx.restore();
    }
    return {
      name: sEl.name,
      left,
      top,
      canvas: layerCanvas,
      opacity: sEl.opacity,
      hidden: !sEl.visible,
      blendMode: 'normal',
    };
  }

  return null;
}

/**
 * Generates a pre-configured local Node.js Photoshop Auto-Bridge daemon script
 * tailored to this studio server URL and project ID.
 */
export function generatePhotoshopBridgeScript(serverUrl: string, projectId: string): string {
  return `#!/usr/bin/env node
/**
 * Lumina Atelier <-> Adobe Photoshop Live Desktop Bridge (Windows, Linux & macOS)
 * -------------------------------------------------------------------------------
 * Automatically pulls layered 300 DPI .PSD files sent from Lumina Atelier,
 * opens them in Adobe Photoshop (or GIMP/Krita/default PSD editor on Linux),
 * watches for Ctrl+S / Cmd+S saves (including atomic Photoshop temp-file saves),
 * and pushes your manually edited artwork straight back into Lumina Atelier!
 *
 * Usage (Windows PowerShell / CMD or Linux / macOS Terminal):
 *   node lumina-ps-bridge.mjs
 *
 * Optional custom editor override:
 *   Windows PowerShell: $env:PHOTOSHOP_PATH="C:\\Program Files\\Adobe\\Adobe Photoshop 2025\\Photoshop.exe"; node lumina-ps-bridge.mjs
 *   Linux / macOS:      PHOTOSHOP_PATH="/usr/bin/gimp" node lumina-ps-bridge.mjs
 *
 * Requirements: Node.js 18+ (Windows 10/11, Linux, or macOS).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const SERVER_URL = ${JSON.stringify(serverUrl)};
const PROJECT_ID = ${JSON.stringify(projectId)};
const WORK_DIR = path.join(os.homedir(), 'LuminaAtelier_Photoshop_Bridge');

fs.mkdirSync(WORK_DIR, { recursive: true });
console.log('[Lumina PS Bridge] OS Platform:   ', process.platform);
console.log('[Lumina PS Bridge] Connected to:  ', SERVER_URL);
console.log('[Lumina PS Bridge] Project ID:    ', PROJECT_ID);
console.log('[Lumina PS Bridge] Working folder:', WORK_DIR);

const trackedFiles = new Map(); // fileName -> { jobId, filePath, targetType, spreadId, elementId, lastMtimeMs, syncing, timer }

function findWindowsPhotoshopExe() {
  if (process.env.PHOTOSHOP_PATH && fs.existsSync(process.env.PHOTOSHOP_PATH)) {
    return process.env.PHOTOSHOP_PATH;
  }
  const roots = [
    process.env.ProgramFiles || 'C:\\\\Program Files',
    process.env['ProgramFiles(x86)'] || 'C:\\\\Program Files (x86)',
  ];
  const years = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', 'CC 2019', 'CC 2018'];
  for (const root of roots) {
    const adobeDir = path.join(root, 'Adobe');
    if (!fs.existsSync(adobeDir)) continue;
    for (const yr of years) {
      const candidate = path.join(adobeDir, \`Adobe Photoshop \${yr}\`, 'Photoshop.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
    // Scan any other Adobe Photoshop folder
    try {
      for (const entry of fs.readdirSync(adobeDir)) {
        if (/photoshop/i.test(entry)) {
          const candidate = path.join(adobeDir, entry, 'Photoshop.exe');
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    } catch {
      // ignore permission errors
    }
  }
  return null;
}

function launchDetached(command, args, onError) {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.on('error', (err) => {
    if (onError) onError(err);
  });
  child.unref();
}

function openInPhotoshop(filePath) {
  const customExe = process.env.PHOTOSHOP_PATH;
  if (customExe && fs.existsSync(customExe)) {
    launchDetached(customExe, [filePath]);
    console.log('[Lumina PS Bridge] Launched custom editor:', customExe);
    return;
  }

  if (process.platform === 'win32') {
    const psExe = findWindowsPhotoshopExe();
    if (psExe) {
      launchDetached(psExe, [filePath]);
      console.log('[Lumina PS Bridge] Launched Adobe Photoshop:', psExe);
      return;
    }
    // Fallback to Windows default .psd handler
    launchDetached('cmd.exe', ['/c', 'start', '', filePath]);
    console.log('[Lumina PS Bridge] Opened via Windows default .PSD association:', path.basename(filePath));
    return;
  }

  if (process.platform === 'darwin') {
    launchDetached('open', ['-a', 'Adobe Photoshop 2025', filePath], () => {
      launchDetached('open', ['-a', 'Adobe Photoshop 2024', filePath], () => {
        launchDetached('open', [filePath]);
      });
    });
    console.log('[Lumina PS Bridge] Launched in macOS Photoshop / default PSD app:', path.basename(filePath));
    return;
  }

  // Linux: prefer default desktop PSD handler (xdg-open), fallback to GIMP / Krita
  launchDetached('xdg-open', [filePath], () => {
    launchDetached('gimp', [filePath], () => {
      launchDetached('krita', [filePath], () => {
        console.log('[Lumina PS Bridge] Saved .PSD ready to open manually:', filePath);
      });
    });
  });
  console.log('[Lumina PS Bridge] Opened via Linux PSD handler:', path.basename(filePath));
}

async function readFileWithRetry(filePath, retries = 6) {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const buf = fs.readFileSync(filePath);
      if (buf.length > 0) return buf;
    } catch (err) {
      if (attempt === retries - 1) throw err;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return fs.readFileSync(filePath);
}

async function syncTrackedFile(entry) {
  if (entry.syncing || !fs.existsSync(entry.filePath)) return;
  entry.syncing = true;
  try {
    const stat = fs.statSync(entry.filePath);
    if (stat.mtimeMs <= entry.lastMtimeMs) return;
    const bytes = await readFileWithRetry(entry.filePath);
    entry.lastMtimeMs = fs.statSync(entry.filePath).mtimeMs;
    const res = await fetch(\`\${SERVER_URL}/api/photoshop/return\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: PROJECT_ID,
        jobId: entry.jobId,
        fileName: path.basename(entry.filePath),
        targetType: entry.targetType,
        spreadId: entry.spreadId,
        elementId: entry.elementId,
        psdBase64: bytes.toString('base64'),
      }),
    });
    if (res.ok) {
      console.log('[Lumina PS Bridge] Synced edited .PSD back to Lumina Atelier:', path.basename(entry.filePath));
    }
  } catch (e) {
    console.error('[Lumina PS Bridge] Sync error:', e.message);
  } finally {
    entry.syncing = false;
  }
}

function scheduleSync(entry) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    void syncTrackedFile(entry);
  }, 900);
}

// Watch the working directory so atomic Photoshop saves (temp file + rename) work on BOTH Windows and Linux!
try {
  fs.watch(WORK_DIR, (_eventType, changedName) => {
    if (!changedName) return;
    const entry = trackedFiles.get(changedName);
    if (entry) scheduleSync(entry);
  });
} catch {
  // Fallback polling below handles filesystems where fs.watch is unavailable
}

// Cross-platform mtime polling fallback (catches Wine / network share / atomic saves)
setInterval(() => {
  for (const entry of trackedFiles.values()) {
    try {
      if (!fs.existsSync(entry.filePath)) continue;
      const mtimeMs = fs.statSync(entry.filePath).mtimeMs;
      if (mtimeMs > entry.lastMtimeMs + 50) {
        scheduleSync(entry);
      }
    } catch {
      // ignore transient lock while Photoshop saves
    }
  }
}, 1500);

function trackAndWatch(jobId, filePath, targetType, spreadId, elementId) {
  const fileName = path.basename(filePath);
  const initialMtime = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : Date.now();
  trackedFiles.set(fileName, {
    jobId,
    filePath,
    targetType,
    spreadId,
    elementId,
    lastMtimeMs: initialMtime,
    syncing: false,
    timer: null,
  });
}

async function pollQueue() {
  try {
    const res = await fetch(\`\${SERVER_URL}/api/photoshop/pending/\${encodeURIComponent(PROJECT_ID)}\`);
    if (!res.ok) return;
    const { jobs } = await res.json();
    for (const job of jobs || []) {
      const dlRes = await fetch(\`\${SERVER_URL}/api/photoshop/download/\${encodeURIComponent(job.jobId)}\`);
      if (!dlRes.ok) continue;
      const buf = Buffer.from(await dlRes.arrayBuffer());
      const outPath = path.join(WORK_DIR, job.fileName);
      fs.writeFileSync(outPath, buf);
      trackAndWatch(job.jobId, outPath, job.targetType, job.spreadId, job.elementId);
      openInPhotoshop(outPath);
    }
  } catch {
    // Retry on next interval
  }
}

console.log('[Lumina PS Bridge] Waiting for "Send to Photoshop" jobs...');
setInterval(pollQueue, 2000);
pollQueue();
`;
}

/**
 * Generates an Adobe Photoshop ExtendScript (.jsx) menu action script
 * for File > Scripts > Browse inside Adobe Photoshop (Windows & macOS).
 */
export function generatePhotoshopExtendScript(projectName: string): string {
  return `// Lumina Atelier — Adobe Photoshop Print Setup & Round-Trip Script (.jsx)
// Run inside Adobe Photoshop via: File > Scripts > Browse...
#target photoshop

if (app.documents.length > 0) {
  var doc = app.activeDocument;
  // Ensure 300 DPI print resolution & RGB/CMYK compatibility before saving back to Lumina Atelier
  if (doc.resolution < 299) {
    doc.resizeImage(undefined, undefined, 300, ResampleMethod.NONE);
  }
  var psdOpts = new PhotoshopSaveOptions();
  psdOpts.layers = true;
  psdOpts.embedColorProfile = true;
  psdOpts.alphaChannels = true;

  var saveFile = new File(doc.path.fsName + "/" + doc.name);
  doc.saveAs(saveFile, psdOpts, false, Extension.LOWERCASE);
  alert("Saved layered 300 DPI PSD for ${projectName.replace(/"/g, '')}.\\nLumina Atelier Bridge will automatically sync your edits!");
} else {
  alert("Open a layered .PSD exported from Lumina Atelier first.");
}
`;
}
