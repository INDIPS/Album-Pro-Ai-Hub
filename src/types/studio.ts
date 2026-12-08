export type PhotoOrientation = 'landscape' | 'portrait' | 'square';

export type ImportSource = 'local' | 'gdrive' | 'dropbox' | 'onedrive' | 'studio-server';

export type OrganizerMode = 'all' | 'event' | 'timestamp' | 'favorites' | 'issues';

export type LutPreset =
  | 'none'
  | 'kodak-portra'
  | 'fuji-velvia'
  | 'leica-mono'
  | 'warm-champagne'
  | 'cinematic-teal'
  | 'matte-editorial'
  | 'royal-gold';

export type MaskShape =
  | 'none'
  | 'rounded'
  | 'tall-pill'
  | 'circle'
  | 'arch'
  | 'oval'
  | 'vignette'
  | 'wave-left'
  | 'wave-right'
  | 'torn-left'
  | 'torn-right'
  | 'halo-cutout';

export type BgToolMode = 'original' | 'remove-transparent' | 'replace-color' | 'blur-backdrop';

export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'luminosity';

export type FrameStyle = 'none' | 'hairline' | 'museum-mat' | 'gold-filigree' | 'polaroid' | 'film-border';

export type WorkspaceView = 'studio' | 'storyboard' | 'flipbook' | 'proofing';

export interface CurvePoint {
  x: number; // 0..255
  y: number; // 0..255
}

export interface HealStroke {
  id: string;
  x: number; // normalized 0..1 relative to image
  y: number; // normalized 0..1 relative to image
  radius: number; // normalized 0.01..0.12
  mode: 'heal' | 'erase';
}

export interface PhotoAdjustments {
  brightness: number; // -100..100
  contrast: number; // -100..100
  exposure: number; // -200..200 (EV * 100)
  highlights: number; // -100..100
  shadows: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  temperature: number; // -100..100
  tint: number; // -100..100
  sharpen: number; // 0..100
  clarity: number; // -100..100
  denoise: number; // 0..100
  skinSmooth: number; // 0..100
  levelsBlack: number; // 0..120
  levelsMid: number; // 0.3..2.5 (gamma)
  levelsWhite: number; // 135..255
  curvePoints: CurvePoint[];
  lutPreset: LutPreset;
  feather: number; // 0..40 px
  bottomFade?: number; // 0..100% soft smoky mist fade at bottom edge
  maskShape: MaskShape;
  bgMode: BgToolMode;
  bgReplacementColor: string;
  bgTolerance: number; // 10..90
  blendMode: BlendMode;
  healStrokes: HealStroke[];
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  cropZoom: number; // 1..3
  cropOffsetX: number; // -0.5..0.5
  cropOffsetY: number; // -0.5..0.5
}

export interface PhotoAsset {
  id: string;
  name: string;
  src: string;
  thumbSrc: string;
  width: number;
  height: number;
  orientation: PhotoOrientation;
  capturedAt: string; // ISO string
  eventFolder: string;
  favorite: boolean;
  dHash: string;
  blurScore: number; // Higher = sharper
  isBlurry: boolean;
  isDuplicate: boolean;
  duplicateOfId?: string;
  focalPoint: { x: number; y: number }; // 0..1 smart face/subject center
  fileSizeBytes: number;
  source: ImportSource;
  cameraMeta?: string;
}

export interface BaseCanvasElement {
  id: string;
  type: 'photo' | 'text' | 'sticker';
  name: string;
  x: number; // percentage 0..100 of spread width
  y: number; // percentage 0..100 of spread height
  width: number; // percentage 0..100
  height: number; // percentage 0..100
  rotation: number; // degrees
  opacity: number; // 0..1
  zIndex: number;
  locked: boolean;
  visible: boolean;
}

export interface PhotoElement extends BaseCanvasElement {
  type: 'photo';
  photoId: string | null;
  adjustments: PhotoAdjustments;
  frameStyle: FrameStyle;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  shadowBlur: number;
  shadowColor: string;
  glowColor?: string;
  glowIntensity?: number; // 0..100 radial spotlight aura behind photo
}

export interface TextElement extends BaseCanvasElement {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number; // pt relative to 1600px spread
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  color: string;
  letterSpacing: number;
  textAlign: 'left' | 'center' | 'right';
}

export interface StickerElement extends BaseCanvasElement {
  type: 'sticker';
  stickerId: string;
  color: string;
}

export type CanvasElement = PhotoElement | TextElement | StickerElement;

export interface AlbumSpread {
  id: string;
  title: string;
  layoutId: string;
  backgroundColor: string;
  backgroundPattern:
    | 'solid'
    | 'linen'
    | 'vellum'
    | 'marble'
    | 'charcoal-grain'
    | 'royal-border'
    | 'cinematic-smoke'
    | 'floral-blush'
    | 'botanical-torn';
  marginPct: number;
  gapPct: number;
  elements: CanvasElement[];
}

export type ThemeCategory =
  | 'indian-wedding-mix'
  | 'karizma-royal'
  | 'floral-wave'
  | 'botanical-torn'
  | 'wedding'
  | 'birthday'
  | 'pre-wedding'
  | 'reception'
  | 'travel'
  | 'minimalist'
  | 'royal'
  | 'traditional'
  | 'modern-collage';

export interface AlbumTheme {
  id: ThemeCategory;
  name: string;
  subtitle: string;
  backgroundColor: string;
  secondaryBg: string;
  accentColor: string;
  textColor: string;
  backgroundPattern: AlbumSpread['backgroundPattern'];
  defaultFrame: FrameStyle;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  titleFont: string;
  bodyFont: string;
  defaultLut: LutPreset;
  marginPct: number;
  gapPct: number;
  preferredLayouts: string[];
}

export interface PrintGuideSettings {
  showBleed: boolean;
  showTrim: boolean;
  showSafeZone: boolean;
  showSpineFold: boolean;
  showGrid: boolean;
  snapToGrid: boolean;
  showDpiWarnings: boolean;
}

export interface ProjectVersion {
  id: string;
  label: string;
  createdAt: string;
  author: string;
  spreadCount: number;
  themeId: ThemeCategory;
  spreads: AlbumSpread[];
}

export interface ProofComment {
  id: string;
  spreadId: string;
  author: string;
  text: string;
  status: 'comment' | 'approved' | 'revision-requested';
  createdAt: string;
}

export interface CollaboratorPresence {
  clientId: string;
  name: string;
  color: string;
  spreadId: string;
  cursorX: number; // 0..100 spread %
  cursorY: number; // 0..100 spread %
  activeElementId: string | null;
  lastSeen: number;
}

export interface UploadQueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  progress: number; // 0..100
  status: 'queued' | 'uploading' | 'analyzing' | 'paused' | 'done' | 'error';
  chunksUploaded: number;
  totalChunks: number;
  source: ImportSource;
}

export interface AlbumProject {
  id: string;
  name: string;
  clientName: string;
  albumFormat: '12x12 Layflat' | '14x10 Panoramic' | '10x10 Flush Mount' | '16x12 Luxury Folio';
  spreadWidthInches: number;
  spreadHeightInches: number;
  themeId: ThemeCategory;
  photos: PhotoAsset[];
  spreads: AlbumSpread[];
  versions: ProjectVersion[];
  proofComments: ProofComment[];
  updatedAt: string;
}

export function createDefaultAdjustments(lutPreset: LutPreset = 'none'): PhotoAdjustments {
  return {
    brightness: 0,
    contrast: 0,
    exposure: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
    vibrance: 0,
    temperature: 0,
    tint: 0,
    sharpen: 0,
    clarity: 0,
    denoise: 0,
    skinSmooth: 0,
    levelsBlack: 0,
    levelsMid: 1,
    levelsWhite: 255,
    curvePoints: [
      { x: 0, y: 0 },
      { x: 64, y: 64 },
      { x: 128, y: 128 },
      { x: 192, y: 192 },
      { x: 255, y: 255 },
    ],
    lutPreset,
    feather: 0,
    bottomFade: 0,
    maskShape: 'none',
    bgMode: 'original',
    bgReplacementColor: '#14171D',
    bgTolerance: 36,
    blendMode: 'source-over',
    healStrokes: [],
    rotation: 0,
    flipH: false,
    flipV: false,
    cropZoom: 1,
    cropOffsetX: 0,
    cropOffsetY: 0,
  };
}
