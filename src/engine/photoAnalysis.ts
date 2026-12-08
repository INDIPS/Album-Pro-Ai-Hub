import type {
  CurvePoint,
  OrganizerMode,
  PhotoAdjustments,
  PhotoAsset,
  PhotoOrientation,
} from '../types/studio';

export interface PhotoGroup {
  key: string;
  label: string;
  photos: PhotoAsset[];
}

export function classifyOrientation(width: number, height: number): PhotoOrientation {
  const ratio = width / Math.max(1, height);
  if (ratio > 1.12) return 'landscape';
  if (ratio < 0.89) return 'portrait';
  return 'square';
}

/**
 * Computes Hamming distance between two 64-bit hex perceptual hashes (dHash).
 */
export function hammingDistance(hexA: string, hexB: string): number {
  const len = Math.min(hexA.length, hexB.length);
  let dist = 0;
  for (let i = 0; i < len; i++) {
    const a = parseInt(hexA[i], 16) || 0;
    const b = parseInt(hexB[i], 16) || 0;
    let xor = a ^ b;
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist + Math.abs(hexA.length - hexB.length) * 4;
}

/**
 * Computes a 64-bit difference hash (dHash) from a 9x8 grayscale luminance buffer.
 */
export function computeDHashFromGray9x8(gray: Uint8Array | number[]): string {
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = gray[y * 9 + x] ?? 0;
      const right = gray[y * 9 + x + 1] ?? 0;
      bits += left > right ? '1' : '0';
    }
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/**
 * Computes Laplacian variance blur score from a grayscale buffer.
 * Higher variance indicates sharper edges; values < 45 indicate motion/focus blur.
 */
export function scoreBlurFromLuminance(
  gray: Uint8Array | number[],
  width: number,
  height: number
): number {
  if (width < 3 || height < 3) return 100;
  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap =
        4 * gray[idx] -
        gray[idx - 1] -
        gray[idx + 1] -
        gray[idx - width] -
        gray[idx + width];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 100;
  const mean = sum / count;
  const variance = sumSq / count - mean * mean;
  return Number(Math.max(0, variance).toFixed(1));
}

/**
 * Marks near-duplicate photos based on dHash Hamming distance threshold.
 */
export function detectDuplicates(
  photos: PhotoAsset[],
  maxHammingDistance: number = 6
): PhotoAsset[] {
  const canonical: PhotoAsset[] = [];
  return photos.map((photo) => {
    const match = canonical.find(
      (c) => hammingDistance(c.dHash, photo.dHash) <= maxHammingDistance
    );
    if (match) {
      return {
        ...photo,
        isDuplicate: true,
        duplicateOfId: match.id,
      };
    }
    canonical.push(photo);
    return {
      ...photo,
      isDuplicate: false,
      duplicateOfId: undefined,
    };
  });
}

/**
 * Smart Photo Organizer: groups photos by event folder, capture hour/date, favorites, or QA issues.
 */
export function groupPhotosByMode(
  photos: PhotoAsset[],
  mode: OrganizerMode,
  searchQuery: string = ''
): PhotoGroup[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? photos.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.eventFolder.toLowerCase().includes(q) ||
          (p.cameraMeta && p.cameraMeta.toLowerCase().includes(q))
      )
    : photos;

  if (mode === 'all') {
    return [{ key: 'all', label: `All Photos (${filtered.length})`, photos: filtered }];
  }

  if (mode === 'favorites') {
    const favs = filtered.filter((p) => p.favorite);
    return [{ key: 'favorites', label: `Starred Selects (${favs.length})`, photos: favs }];
  }

  if (mode === 'issues') {
    const dupes = filtered.filter((p) => p.isDuplicate);
    const blurry = filtered.filter((p) => p.isBlurry);
    const groups: PhotoGroup[] = [];
    if (dupes.length > 0) {
      groups.push({ key: 'duplicates', label: `Near Duplicates (${dupes.length})`, photos: dupes });
    }
    if (blurry.length > 0) {
      groups.push({ key: 'blurry', label: `Soft / Blurry Focus (${blurry.length})`, photos: blurry });
    }
    if (groups.length === 0) {
      groups.push({ key: 'clean', label: 'No Duplicate or Blur Issues', photos: [] });
    }
    return groups;
  }

  if (mode === 'event') {
    const map = new Map<string, PhotoAsset[]>();
    for (const photo of filtered) {
      const folder = photo.eventFolder || 'Unsorted';
      const arr = map.get(folder) ?? [];
      arr.push(photo);
      map.set(folder, arr);
    }
    return Array.from(map.entries()).map(([folder, items]) => ({
      key: folder,
      label: `${folder} (${items.length})`,
      photos: items,
    }));
  }

  // timestamp grouping by date + time-of-day block
  const map = new Map<string, PhotoAsset[]>();
  const sorted = [...filtered].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  for (const photo of sorted) {
    const d = new Date(photo.capturedAt);
    const datePart = Number.isNaN(d.getTime())
      ? 'Undated'
      : d.toISOString().slice(0, 10);
    const hour = Number.isNaN(d.getTime()) ? 12 : d.getUTCHours();
    const block =
      hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
    const label = `${datePart} · ${block}`;
    const arr = map.get(label) ?? [];
    arr.push(photo);
    map.set(label, arr);
  }
  return Array.from(map.entries()).map(([label, items]) => ({
    key: label,
    label: `${label} (${items.length})`,
    photos: items,
  }));
}

/**
 * Builds a 256-entry Tone Curve + Levels LUT for Photoshop-grade non-destructive grading.
 */
export function buildToneCurveLut(
  curvePoints: CurvePoint[],
  levelsBlack: number,
  levelsMid: number,
  levelsWhite: number
): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const sorted = [...curvePoints].sort((a, b) => a.x - b.x);
  const black = Math.max(0, Math.min(200, levelsBlack));
  const white = Math.max(black + 10, Math.min(255, levelsWhite));
  const invGamma = 1 / Math.max(0.25, Math.min(3, levelsMid));

  for (let i = 0; i < 256; i++) {
    // 1. Levels input black/white/gamma
    const normalized = Math.max(0, Math.min(1, (i - black) / (white - black)));
    const levelVal = Math.pow(normalized, invGamma) * 255;

    // 2. Piecewise smooth interpolation over curve control points
    let mapped = levelVal;
    if (sorted.length >= 2) {
      if (levelVal <= sorted[0].x) {
        mapped = sorted[0].y;
      } else if (levelVal >= sorted[sorted.length - 1].x) {
        mapped = sorted[sorted.length - 1].y;
      } else {
        for (let k = 0; k < sorted.length - 1; k++) {
          const p0 = sorted[k];
          const p1 = sorted[k + 1];
          if (levelVal >= p0.x && levelVal <= p1.x) {
            const t = (levelVal - p0.x) / Math.max(1e-5, p1.x - p0.x);
            // Smoothstep easing for natural S-curve roll-off
            const smooth = t * t * (3 - 2 * t);
            mapped = p0.y + (p1.y - p0.y) * (t * 0.65 + smooth * 0.35);
            break;
          }
        }
      }
    }

    lut[i] = Math.max(0, Math.min(255, Math.round(mapped)));
  }

  return lut;
}

/**
 * Computes intelligent Auto-Enhance adjustment values based on luminance distribution.
 */
export function computeAutoEnhanceAdjustments(
  current: PhotoAdjustments,
  meanLuminance: number = 112
): PhotoAdjustments {
  const exposureShift = Math.max(-40, Math.min(45, Math.round((128 - meanLuminance) * 0.45)));
  return {
    ...current,
    exposure: exposureShift,
    contrast: 14,
    highlights: -12,
    shadows: 18,
    vibrance: 16,
    clarity: 12,
    sharpen: 18,
    levelsBlack: 6,
    levelsWhite: 248,
    curvePoints: [
      { x: 0, y: 0 },
      { x: 64, y: 56 },
      { x: 128, y: 132 },
      { x: 192, y: 202 },
      { x: 255, y: 255 },
    ],
  };
}
