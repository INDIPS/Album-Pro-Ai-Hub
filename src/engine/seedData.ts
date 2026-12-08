import type { AlbumProject, PhotoAsset } from '../types/studio';
import { applyLayoutTemplateToSpread } from './albumEngine';
import { classifyOrientation, detectDuplicates } from './photoAnalysis';
import { getLayoutById, getThemeById } from './themes';

const GENERATED_ASSETS = [
  {
    src: '/src/assets/images/wedding_ceremony_wide_1796735377324.jpg',
    width: 7680,
    height: 4320,
    eventFolder: '01 Ceremony',
    name: 'IMG_4012_Garden_Aisle.jpg',
    capturedAt: '2026-09-21T15:18:00Z',
    favorite: true,
    dHash: 'a4c8d1f2e3b09174',
    blurScore: 218.4,
    focalPoint: { x: 0.54, y: 0.36 },
    cameraMeta: 'Leica SL3 · 35mm f/1.4',
  },
  {
    src: '/src/assets/images/bridal_portrait_vertical_1796735377657.jpg',
    width: 4800,
    height: 6400,
    eventFolder: '02 Bridal Portraits',
    name: 'IMG_4029_Villa_Window_Portrait.jpg',
    capturedAt: '2026-09-21T13:45:00Z',
    favorite: true,
    dHash: '71f0e2c9a4b38812',
    blurScore: 264.2,
    focalPoint: { x: 0.62, y: 0.34 },
    cameraMeta: 'Hasselblad X2D · 80mm f/1.9',
  },
  {
    src: '/src/assets/images/reception_candlelight_wide_1796735380589.jpg',
    width: 7680,
    height: 4320,
    eventFolder: '04 Reception Gala',
    name: 'IMG_4188_Candlelight_Hall.jpg',
    capturedAt: '2026-09-21T20:10:00Z',
    favorite: true,
    dHash: '229847abcf0145ee',
    blurScore: 196.7,
    focalPoint: { x: 0.5, y: 0.45 },
    cameraMeta: 'Sony A1 · 24mm f/1.4',
  },
  {
    src: '/src/assets/images/prewedding_coastal_landscape_1796735379412.jpg',
    width: 6400,
    height: 4800,
    eventFolder: '03 Coastal Sunset',
    name: 'IMG_4094_Cliffside_Embrace.jpg',
    capturedAt: '2026-09-21T18:22:00Z',
    favorite: true,
    dHash: '99be12c0884f712a',
    blurScore: 241.0,
    focalPoint: { x: 0.61, y: 0.35 },
    cameraMeta: 'Canon R5 · 50mm f/1.2',
  },
  {
    src: '/src/assets/images/couple_rings_detail_1796735380092.jpg',
    width: 8400,
    height: 8400,
    eventFolder: '01 Details & Rings',
    name: 'IMG_3980_Gold_Bands_Flatlay.jpg',
    capturedAt: '2026-09-21T11:30:00Z',
    favorite: true,
    dHash: 'c05591fa38d2e410',
    blurScore: 312.5,
    focalPoint: { x: 0.5, y: 0.48 },
    cameraMeta: 'Sony A7R V · 90mm Macro',
  },
  {
    src: '/src/assets/images/travel_editorial_vertical_1796735381128.jpg',
    width: 4800,
    height: 6400,
    eventFolder: '03 Courtyard Stroll',
    name: 'IMG_4120_Colonnade_Walk.jpg',
    capturedAt: '2026-09-21T16:40:00Z',
    favorite: false,
    dHash: '5e1099bc7742da31',
    blurScore: 205.8,
    focalPoint: { x: 0.5, y: 0.52 },
    cameraMeta: 'Leica Q3 · 28mm f/1.7',
  },
];

export function createInitialStudioPhotos(): PhotoAsset[] {
  const base: PhotoAsset[] = GENERATED_ASSETS.map((item, idx) => ({
    id: `seed-photo-${idx + 1}`,
    name: item.name,
    src: item.src,
    thumbSrc: item.src,
    width: item.width,
    height: item.height,
    orientation: classifyOrientation(item.width, item.height),
    capturedAt: item.capturedAt,
    eventFolder: item.eventFolder,
    favorite: item.favorite,
    dHash: item.dHash,
    blurScore: item.blurScore,
    isBlurry: false,
    isDuplicate: false,
    focalPoint: item.focalPoint,
    fileSizeBytes: 8_400_000 + idx * 650_000,
    source: 'studio-server',
    cameraMeta: item.cameraMeta,
  }));

  // Add 2 studio QA sample items (1 near-duplicate burst shot + 1 low-res/soft-focus preview)
  const qaSamples: PhotoAsset[] = [
    {
      ...base[0],
      id: 'seed-photo-7',
      name: 'IMG_4013_Garden_Aisle_Burst2.jpg',
      capturedAt: '2026-09-21T15:18:02Z',
      favorite: false,
      dHash: 'a4c8d1f2e3b09175', // 1-bit hamming distance -> detected as duplicate!
      blurScore: 188.0,
    },
    {
      ...base[3],
      id: 'seed-photo-8',
      name: 'IMG_4095_Cliffside_LowRes_Proof.jpg',
      width: 960,
      height: 720,
      capturedAt: '2026-09-21T18:22:08Z',
      favorite: false,
      dHash: '1122334455667788',
      blurScore: 28.4,
      isBlurry: true,
      fileSizeBytes: 420_000,
    },
  ];

  return detectDuplicates([...base, ...qaSamples]);
}

export function createDefaultProject(): AlbumProject {
  const photos = createInitialStudioPhotos();
  const theme = getThemeById('indian-wedding-mix');
  const spread1 = applyLayoutTemplateToSpread(
    {
      id: 'spread-karizma-1',
      title: 'Opening Spread · Royal Smokey 5-Panel',
      layoutId: 'karizma-smokey-crown',
      backgroundColor: '#120A07',
      backgroundPattern: 'cinematic-smoke',
      marginPct: 2,
      gapPct: 2,
      elements: [],
    },
    getLayoutById('karizma-smokey-crown'),
    theme,
    [photos[1], photos[5], photos[0], photos[3], photos[2], photos[1]],
    'Charlotte & Oliver'
  );
  const spread2 = applyLayoutTemplateToSpread(
    {
      id: 'spread-karizma-2',
      title: 'Spread 2 · Floral Wave Split',
      layoutId: 'floral-wave-split',
      backgroundColor: '#F7F0EA',
      backgroundPattern: 'floral-blush',
      marginPct: 2,
      gapPct: 2,
      elements: [],
    },
    getLayoutById('floral-wave-split'),
    getThemeById('floral-wave'),
    [photos[0]],
    'Charlotte & Oliver'
  );
  const spread3 = applyLayoutTemplateToSpread(
    {
      id: 'spread-karizma-3',
      title: 'Spread 3 · Torn Edge Botanical',
      layoutId: 'botanical-torn-story',
      backgroundColor: '#F4F2EB',
      backgroundPattern: 'botanical-torn',
      marginPct: 2,
      gapPct: 2,
      elements: [],
    },
    getLayoutById('botanical-torn-story'),
    getThemeById('botanical-torn'),
    [photos[3]],
    'Charlotte & Oliver'
  );
  const spreads = [spread1, spread2, spread3];

  return {
    id: 'charlotte-oliver-karizma-2026',
    name: 'Charlotte & Oliver — Royal Album',
    clientName: 'Charlotte & Oliver',
    albumFormat: '14x10 Panoramic',
    spreadWidthInches: 28,
    spreadHeightInches: 10,
    themeId: 'indian-wedding-mix',
    photos,
    spreads,
    versions: [
      {
        id: 'ver-initial',
        label: 'v1.0 — Karizma & Floral Wedding Draft',
        createdAt: '2026-09-22T09:00:00Z',
        author: 'Studio Lead',
        spreadCount: spreads.length,
        themeId: 'indian-wedding-mix',
        spreads: structuredClone(spreads),
      },
    ],
    proofComments: [
      {
        id: 'cmt-1',
        spreadId: spreads[0]?.id ?? 'spread-karizma-1',
        author: 'Charlotte Sterling (Client)',
        text: 'We love the smoky 5-panel opening sheet and the floral wave page! Can we swap the right panel portrait?',
        status: 'comment',
        createdAt: '2026-09-22T14:20:00Z',
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a realistic 500-photo studio shoot batch for bulk queue & virtualized grid demonstration.
 */
export function generateBulkStudioBatch(count: number = 500, startIdx: number = 100): PhotoAsset[] {
  const folders = [
    '01 Preparation & Details',
    '02 Ceremony Processional',
    '03 Bridal & Groom Portraits',
    '04 Cocktail Hour',
    '05 Reception & Speeches',
    '06 First Dance & Gala',
  ];
  const batch: PhotoAsset[] = [];
  const baseTime = new Date('2026-09-21T10:00:00Z').getTime();

  for (let i = 0; i < count; i++) {
    const template = GENERATED_ASSETS[i % GENERATED_ASSETS.length];
    const folder = folders[Math.floor((i / count) * folders.length)];
    const shotNum = 5000 + startIdx + i;
    const isBlurry = i % 37 === 11;
    const isDupSeed = i % 29 === 7;
    // Distinct deterministic 16-hex dHash unless flagged as duplicate burst
    const uniqueHex = ((shotNum * 2654435761) >>> 0).toString(16).padStart(8, '0');
    const uniqueHex2 = (((shotNum + 997) * 2246822519) >>> 0).toString(16).padStart(8, '0');
    const dHash = isDupSeed ? template.dHash : `${uniqueHex}${uniqueHex2}`;

    batch.push({
      id: `bulk-photo-${startIdx + i}-${Date.now()}`,
      name: `DSC_${shotNum}_${folder.slice(3, 11).trim()}.jpg`,
      src: template.src,
      thumbSrc: template.src,
      width: isBlurry ? 1200 : template.width,
      height: isBlurry ? 900 : template.height,
      orientation: classifyOrientation(template.width, template.height),
      capturedAt: new Date(baseTime + i * 72_000).toISOString(),
      eventFolder: folder,
      favorite: i % 14 === 0,
      dHash,
      blurScore: isBlurry ? 26.5 : 175 + (i % 120),
      isBlurry,
      isDuplicate: isDupSeed,
      focalPoint: template.focalPoint,
      fileSizeBytes: 6_200_000 + (i % 9) * 410_000,
      source: 'studio-server',
      cameraMeta: template.cameraMeta,
    });
  }

  return batch;
}
