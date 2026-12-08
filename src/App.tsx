import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GitBranch,
  ImagePlus,
  Redo2,
  Ruler,
  Shuffle,
  Sparkles,
  Undo2,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  createDefaultAdjustments,
  type AlbumProject,
  type AlbumSpread,
  type AlbumTheme,
  type CanvasElement,
  type PhotoAdjustments,
  type PhotoAsset,
  type PhotoElement,
  type PrintGuideSettings,
  type ProjectVersion,
  type ProofComment,
  type StickerElement,
  type TextElement,
  type WorkspaceView,
} from './types/studio';
import {
  applyLayoutTemplateToSpread,
  applySpreadSpacing,
  autoGenerateAlbum,
  createEmptySpread,
  shuffleSpreadLayout,
  switchAlbumTheme,
} from './engine/albumEngine';
import {
  canRedo,
  canUndo,
  createHistoryState,
  jumpToHistoryIndex,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from './engine/history';
import { classifyOrientation, detectDuplicates } from './engine/photoAnalysis';
import { importEditedPsdBuffer } from './engine/psdEngine';
import { createDefaultProject } from './engine/seedData';
import { getLayoutById, getThemeById } from './engine/themes';
import {
  createProofingLink,
  loadDraftFromIndexedDb,
  saveDraftToIndexedDb,
  saveVersionOnServer,
  submitProofComment,
  syncProjectToServer,
} from './services/storage';
import { useCollaboration, type PhotoshopReturnEvent } from './hooks/useCollaboration';
import { LeftSidebar } from './components/LeftSidebar';
import { StudioCanvas } from './components/StudioCanvas';
import { RightInspector } from './components/RightInspector';
import { TimelineStrip } from './components/TimelineStrip';
import { BulkUploadModal } from './components/BulkUploadModal';
import { FlipbookPreview } from './components/FlipbookPreview';
import { ClientProofingView, StoryboardView } from './components/StoryboardAndProofing';
import { ExportModal, VersionsModal } from './components/ExportAndVersionsModal';
import { PhotoshopBridgeModal } from './components/PhotoshopBridgeModal';

const ALBUM_FORMATS: Array<{
  label: AlbumProject['albumFormat'];
  w: number;
  h: number;
}> = [
  { label: '14x10 Panoramic', w: 28, h: 10 },
  { label: '12x12 Layflat', w: 24, h: 12 },
  { label: '10x10 Flush Mount', w: 20, h: 10 },
  { label: '16x12 Luxury Folio', w: 32, h: 12 },
];

export default function App() {
  const [project, setProject] = useState<AlbumProject>(() => createDefaultProject());
  const [activeView, setActiveView] = useState<WorkspaceView>(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('proof=')) {
      return 'proofing';
    }
    return 'studio';
  });
  const [activeSpreadId, setActiveSpreadId] = useState<string>(() => project.spreads[0]?.id ?? '');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(
    () => project.spreads[0]?.elements[0]?.id ?? null
  );
  const [history, setHistory] = useState<HistoryState>(() =>
    createHistoryState(project.spreads, 'Opening Studio Draft')
  );

  const [guides, setGuides] = useState<PrintGuideSettings>({
    showBleed: true,
    showTrim: true,
    showSafeZone: false,
    showSpineFold: true,
    showGrid: false,
    snapToGrid: true,
    showDpiWarnings: true,
  });
  const [guidesMenuOpen, setGuidesMenuOpen] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [compareMode, setCompareMode] = useState(false);
  const [healToolMode, setHealToolMode] = useState<'none' | 'heal' | 'erase'>('none');
  const [healBrushRadius, setHealBrushRadius] = useState(0.05);

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [versionsModalOpen, setVersionsModalOpen] = useState(false);
  const [photoshopModalOpen, setPhotoshopModalOpen] = useState(false);
  const [proofLink, setProofLink] = useState<string | null>(null);
  const [syncLabel, setSyncLabel] = useState('Saved locally');
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  const isRemoteUpdateRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const activeSpread = useMemo(
    () => project.spreads.find((s) => s.id === activeSpreadId) ?? project.spreads[0],
    [project.spreads, activeSpreadId]
  );

  const selectedElement = useMemo(
    () => activeSpread?.elements.find((e) => e.id === selectedElementId) ?? null,
    [activeSpread, selectedElementId]
  );

  const showNotice = useCallback((msg: string) => {
    setStudioNotice(msg);
    window.setTimeout(() => {
      setStudioNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Load IndexedDB draft on initial mount if newer/present
  useEffect(() => {
    let active = true;
    loadDraftFromIndexedDb(project.id).then((draft) => {
      if (!active || !draft || !Array.isArray(draft.spreads) || draft.spreads.length === 0) return;
      // Only hydrate if draft has valid photo references
      if (Array.isArray(draft.photos) && draft.photos.length > 0) {
        setProject(draft);
        setActiveSpreadId(draft.spreads[0].id);
        setSelectedElementId(draft.spreads[0].elements[0]?.id ?? null);
        setHistory(createHistoryState(draft.spreads, 'Restored Studio Draft'));
        setSyncLabel('Draft restored');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Apply Photoshop-edited artwork back into the active slot, spread, or photo library
  const handleApplyPhotoshopReturn = useCallback(
    (
      dataUrl: string,
      fileName: string,
      width: number,
      height: number,
      mode: 'replace-slot' | 'full-spread' | 'add-library',
      overrideSpreadId?: string,
      overrideElementId?: string | null
    ) => {
      const newAssetId = `ps-edit-${Date.now()}`;
      const newAsset: PhotoAsset = {
        id: newAssetId,
        name: fileName,
        src: dataUrl,
        thumbSrc: dataUrl,
        width: Math.max(2400, width),
        height: Math.max(1200, height),
        orientation: classifyOrientation(width, height),
        capturedAt: new Date().toISOString(),
        eventFolder: 'Photoshop Retouched',
        favorite: true,
        dHash: `${Date.now().toString(16).padStart(16, 'a').slice(-16)}`,
        blurScore: 280,
        isBlurry: false,
        isDuplicate: false,
        focalPoint: { x: 0.5, y: 0.5 },
        fileSizeBytes: Math.round(dataUrl.length * 0.75),
        source: 'local',
        cameraMeta: 'Adobe Photoshop 300 DPI',
      };

      const targetSpreadId = overrideSpreadId || activeSpread?.id;
      const targetElementId =
        overrideElementId !== undefined ? overrideElementId : selectedElementId;

      setProject((prev) => {
        const nextPhotos = [newAsset, ...prev.photos];
        let nextSpreads = prev.spreads;

        if (mode === 'replace-slot' && targetSpreadId && targetElementId) {
          nextSpreads = prev.spreads.map((sp) => {
            if (sp.id !== targetSpreadId) return sp;
            return {
              ...sp,
              elements: sp.elements.map((el) =>
                el.id === targetElementId && el.type === 'photo'
                  ? {
                      ...el,
                      photoId: newAssetId,
                      name: fileName,
                      adjustments: createDefaultAdjustments('none'),
                    }
                  : el
              ),
            };
          });
        } else if (mode === 'full-spread' && targetSpreadId) {
          const fullMaster: PhotoElement = {
            id: `ps-master-${Date.now()}`,
            type: 'photo',
            name: `Photoshop Master · ${fileName}`,
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            rotation: 0,
            opacity: 1,
            zIndex: 1,
            locked: false,
            visible: true,
            photoId: newAssetId,
            adjustments: createDefaultAdjustments('none'),
            frameStyle: 'none',
            borderWidth: 0,
            borderColor: '#FFFFFF',
            borderRadius: 0,
            shadowBlur: 0,
            shadowColor: 'rgba(0,0,0,0)',
          };
          nextSpreads = prev.spreads.map((sp) =>
            sp.id === targetSpreadId ? { ...sp, elements: [fullMaster] } : sp
          );
        }

        if (mode !== 'add-library') {
          setHistory((h) => pushHistory(h, nextSpreads, `Photoshop Sync: ${fileName}`));
        }

        return {
          ...prev,
          photos: nextPhotos,
          spreads: nextSpreads,
          updatedAt: new Date().toISOString(),
        };
      });

      showNotice(`Synced Photoshop edit "${fileName}" into studio workspace.`);
    },
    [activeSpread?.id, selectedElementId, showNotice]
  );

  // Real-time WebSocket multi-user collaboration + Photoshop Bridge live return listener
  const handleWsPhotoshopReturn = useCallback(
    async (evt: PhotoshopReturnEvent) => {
      try {
        const res = await fetch(`/api/photoshop/returned/${encodeURIComponent(evt.jobId)}`);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const parsed = importEditedPsdBuffer(buf);
        handleApplyPhotoshopReturn(
          parsed.compositeDataUrl,
          evt.fileName,
          parsed.width,
          parsed.height,
          evt.targetType === 'photo' && evt.elementId ? 'replace-slot' : 'full-spread',
          evt.spreadId,
          evt.elementId
        );
      } catch {
        // ignore parse errors on incomplete writes
      }
    },
    [handleApplyPhotoshopReturn]
  );

  const { connected: wsConnected, peers, sendCursor, broadcastSpreads } = useCollaboration({
    roomId: project.id,
    userName: 'Lead Designer',
    activeSpreadId: activeSpread?.id ?? '',
    onRemoteSpreadsUpdate: (remoteSpreads, remoteThemeId) => {
      isRemoteUpdateRef.current = true;
      setProject((prev) => ({
        ...prev,
        spreads: remoteSpreads,
        themeId: remoteThemeId ?? prev.themeId,
        updatedAt: new Date().toISOString(),
      }));
      window.setTimeout(() => {
        isRemoteUpdateRef.current = false;
      }, 50);
    },
    onPhotoshopReturn: (evt) => {
      void handleWsPhotoshopReturn(evt);
    },
  });

  // Auto-save to IndexedDB & Cloud/Server Sync (debounced)
  useEffect(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSyncLabel('Saving...');
    saveTimerRef.current = window.setTimeout(async () => {
      const localOk = await saveDraftToIndexedDb(project);
      const serverOk = await syncProjectToServer(project);
      if (serverOk && localOk) setSyncLabel('Synced');
      else if (localOk) setSyncLabel('Saved local');
      else setSyncLabel('Session');
    }, 1100);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [project]);

  const commitSpreads = useCallback(
    (nextSpreads: AlbumSpread[], historyLabel?: string, nextThemeId?: AlbumProject['themeId']) => {
      setProject((prev) => {
        const themeId = nextThemeId ?? prev.themeId;
        if (!isRemoteUpdateRef.current) {
          broadcastSpreads(nextSpreads, themeId);
        }
        return {
          ...prev,
          spreads: nextSpreads,
          themeId,
          updatedAt: new Date().toISOString(),
        };
      });
      if (historyLabel) {
        setHistory((h) => pushHistory(h, nextSpreads, historyLabel));
      }
    },
    [broadcastSpreads]
  );

  // Undo / Redo handlers & keyboard shortcuts
  const handleUndo = useCallback(() => {
    if (!canUndo(history)) return;
    const { history: nextH, spreads } = undoHistory(history);
    setHistory(nextH);
    commitSpreads(spreads);
    if (!spreads.some((s) => s.id === activeSpreadId)) {
      setActiveSpreadId(spreads[0]?.id ?? '');
    }
  }, [history, commitSpreads, activeSpreadId]);

  const handleRedo = useCallback(() => {
    if (!canRedo(history)) return;
    const { history: nextH, spreads } = redoHistory(history);
    setHistory(nextH);
    commitSpreads(spreads);
  }, [history, commitSpreads]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementId) {
        e.preventDefault();
        handleDeleteElement(selectedElementId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Bulk Photo Import
  const handleAddPhotos = (incoming: PhotoAsset[]) => {
    setProject((prev) => {
      const merged = detectDuplicates([...prev.photos, ...incoming]);
      return { ...prev, photos: merged, updatedAt: new Date().toISOString() };
    });
  };

  const handleToggleFavorite = (photoId: string) => {
    setProject((prev) => ({
      ...prev,
      photos: prev.photos.map((p) => (p.id === photoId ? { ...p, favorite: !p.favorite } : p)),
    }));
  };

  // One-Click CapCut-Style Auto-Generate Album
  const handleAutoGenerateAlbum = (themeOverride?: AlbumTheme) => {
    const theme = themeOverride ?? getThemeById(project.themeId);
    const nextSpreads = autoGenerateAlbum(project.photos, theme, project.clientName);
    commitSpreads(nextSpreads, `Auto-Generate (${theme.name})`, theme.id);
    setActiveSpreadId(nextSpreads[0]?.id ?? '');
    setSelectedElementId(nextSpreads[0]?.elements[0]?.id ?? null);
    showNotice(`Auto-generated ${nextSpreads.length} balanced spreads using ${theme.name}.`);
  };

  // Instant Theme Switch across EVERY page (preserving all placed photos)
  const handleSwitchTheme = (theme: AlbumTheme) => {
    const nextSpreads = switchAlbumTheme(project.spreads, theme, {
      allPhotos: project.photos,
      albumTitle: project.clientName,
    });
    commitSpreads(nextSpreads, `Apply ${theme.name} to Every Page`, theme.id);
    showNotice(`Applied ${theme.name} across all ${nextSpreads.length} pages — all photos preserved.`);
  };

  // Apply Theme to ONLY the active page
  const handleSwitchThemeSinglePage = (theme: AlbumTheme) => {
    if (!activeSpread) return;
    const nextSpreads = switchAlbumTheme(project.spreads, theme, {
      allPhotos: project.photos,
      albumTitle: project.clientName,
      targetSpreadId: activeSpread.id,
    });
    commitSpreads(nextSpreads, `Apply ${theme.name} to Current Page`);
    showNotice(`Styled "${activeSpread.title.split('·')[0].trim()}" with ${theme.name}.`);
  };

  // Spread element mutations
  const updateActiveSpread = (
    updater: (spread: AlbumSpread) => AlbumSpread,
    historyLabel?: string
  ) => {
    if (!activeSpread) return;
    const nextSpreads = project.spreads.map((sp) =>
      sp.id === activeSpread.id ? updater(sp) : sp
    );
    commitSpreads(nextSpreads, historyLabel);
  };

  const handleUpdateElement = (
    elementId: string,
    patch: Partial<CanvasElement>,
    commitLabel?: string
  ) => {
    updateActiveSpread(
      (sp) => ({
        ...sp,
        elements: sp.elements.map((el) =>
          el.id === elementId ? ({ ...el, ...patch } as CanvasElement) : el
        ),
      }),
      commitLabel
    );
  };

  const handleUpdatePhotoAdjustments = (
    elementId: string,
    patch: Partial<PhotoAdjustments>,
    commitLabel?: string
  ) => {
    updateActiveSpread(
      (sp) => ({
        ...sp,
        elements: sp.elements.map((el) => {
          if (el.id !== elementId || el.type !== 'photo') return el;
          return {
            ...el,
            adjustments: { ...el.adjustments, ...patch },
          };
        }),
      }),
      commitLabel
    );
  };

  const handleAddHealStroke = (elementId: string, normX: number, normY: number) => {
    if (healToolMode === 'none') return;
    updateActiveSpread(
      (sp) => ({
        ...sp,
        elements: sp.elements.map((el) => {
          if (el.id !== elementId || el.type !== 'photo') return el;
          return {
            ...el,
            adjustments: {
              ...el.adjustments,
              healStrokes: [
                ...el.adjustments.healStrokes,
                {
                  id: `heal-${Date.now()}`,
                  x: normX,
                  y: normY,
                  radius: healBrushRadius,
                  mode: healToolMode,
                },
              ],
            },
          };
        }),
      }),
      healToolMode === 'heal' ? 'Spot Healing Stroke' : 'Magic Eraser Stroke'
    );
  };

  const handleDropPhotoOnSlot = (slotId: string, photoId: string) => {
    const asset = project.photos.find((p) => p.id === photoId);
    if (!asset) return;
    updateActiveSpread(
      (sp) => ({
        ...sp,
        elements: sp.elements.map((el) =>
          el.id === slotId && el.type === 'photo'
            ? { ...el, photoId: asset.id, name: asset.name }
            : el
        ),
      }),
      `Swap Photo: ${asset.name}`
    );
    setSelectedElementId(slotId);
  };

  const handlePlacePhotoOnSpread = (photoId: string) => {
    const asset = project.photos.find((p) => p.id === photoId);
    if (!asset || !activeSpread) return;

    // If a photo slot is currently selected, replace its photo; otherwise add a new photo box
    if (selectedElement?.type === 'photo') {
      handleDropPhotoOnSlot(selectedElement.id, photoId);
      return;
    }

    const emptySlot = activeSpread.elements.find(
      (el): el is PhotoElement => el.type === 'photo' && !el.photoId
    );
    if (emptySlot) {
      handleDropPhotoOnSlot(emptySlot.id, photoId);
      return;
    }

    const theme = getThemeById(project.themeId);
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const newEl: PhotoElement = {
      id: `photo-add-${Date.now()}`,
      type: 'photo',
      name: asset.name,
      x: 28,
      y: 18,
      width: asset.orientation === 'portrait' ? 28 : 44,
      height: asset.orientation === 'portrait' ? 64 : 56,
      rotation: 0,
      opacity: 1,
      zIndex: maxZ + 1,
      locked: false,
      visible: true,
      photoId: asset.id,
      adjustments: createDefaultAdjustments(theme.defaultLut),
      frameStyle: theme.defaultFrame,
      borderWidth: theme.borderWidth,
      borderColor: theme.borderColor,
      borderRadius: theme.borderRadius,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.35)',
    };
    updateActiveSpread(
      (sp) => ({ ...sp, elements: [...sp.elements, newEl] }),
      `Add ${asset.name}`
    );
    setSelectedElementId(newEl.id);
  };

  const handleDropPhotoAnywhere = (photoId: string, xPct: number, yPct: number) => {
    const asset = project.photos.find((p) => p.id === photoId);
    if (!asset || !activeSpread) return;
    const theme = getThemeById(project.themeId);
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const w = asset.orientation === 'portrait' ? 24 : 38;
    const h = asset.orientation === 'portrait' ? 56 : 48;
    const x = Math.max(1, Math.min(99 - w, Number((xPct - w / 2).toFixed(1))));
    const y = Math.max(1, Math.min(99 - h, Number((yPct - h / 2).toFixed(1))));
    const newEl: PhotoElement = {
      id: `photo-free-${Date.now()}`,
      type: 'photo',
      name: asset.name,
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      zIndex: maxZ + 1,
      locked: false,
      visible: true,
      photoId: asset.id,
      adjustments: createDefaultAdjustments(theme.defaultLut),
      frameStyle: theme.defaultFrame,
      borderWidth: theme.borderWidth,
      borderColor: theme.borderColor,
      borderRadius: theme.borderRadius,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.35)',
    };
    updateActiveSpread(
      (sp) => ({ ...sp, elements: [...sp.elements, newEl] }),
      `Place ${asset.name} on Page`
    );
    setSelectedElementId(newEl.id);
  };

  const handleAddPhotoBoxAt = (xPct: number, yPct: number): string | void => {
    if (!activeSpread) return;
    const theme = getThemeById(project.themeId);
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const w = 26;
    const h = 48;
    const x = Math.max(1, Math.min(99 - w, Number((xPct - w / 2).toFixed(1))));
    const y = Math.max(1, Math.min(99 - h, Number((yPct - h / 2).toFixed(1))));
    const boxId = `slot-${Date.now()}`;
    const box: PhotoElement = {
      id: boxId,
      type: 'photo',
      name: 'Custom Photo Spot',
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      zIndex: maxZ + 1,
      locked: false,
      visible: true,
      photoId: null,
      adjustments: createDefaultAdjustments(theme.defaultLut),
      frameStyle: theme.defaultFrame,
      borderWidth: theme.borderWidth,
      borderColor: theme.borderColor,
      borderRadius: theme.borderRadius,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.3)',
    };
    updateActiveSpread((sp) => ({ ...sp, elements: [...sp.elements, box] }), 'Place Custom Photo Spot');
    setSelectedElementId(boxId);
    return boxId;
  };

  const handleReplaceSlotWithFile = (slotId: string, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        const assetId = `slot-upload-${Date.now()}`;
        const newAsset: PhotoAsset = {
          id: assetId,
          name: file.name,
          src: dataUrl,
          thumbSrc: dataUrl,
          width: Math.max(2000, img.naturalWidth),
          height: Math.max(1400, img.naturalHeight),
          orientation: classifyOrientation(img.naturalWidth, img.naturalHeight),
          capturedAt: new Date().toISOString(),
          eventFolder: 'Direct Slot Replacements',
          favorite: true,
          dHash: `${Date.now().toString(16).padStart(16, 'b').slice(-16)}`,
          blurScore: 240,
          isBlurry: false,
          isDuplicate: false,
          focalPoint: { x: 0.5, y: 0.45 },
          fileSizeBytes: file.size,
          source: 'local',
          cameraMeta: 'Direct Upload',
        };
        setProject((prev) => {
          const nextSpreads = prev.spreads.map((sp) => {
            if (sp.id !== activeSpread?.id) return sp;
            return {
              ...sp,
              elements: sp.elements.map((el) =>
                el.id === slotId && el.type === 'photo'
                  ? { ...el, photoId: assetId, name: file.name }
                  : el
              ),
            };
          });
          setHistory((h) => pushHistory(h, nextSpreads, `Replace Slot: ${file.name}`));
          return {
            ...prev,
            photos: [newAsset, ...prev.photos],
            spreads: nextSpreads,
            updatedAt: new Date().toISOString(),
          };
        });
        setSelectedElementId(slotId);
        showNotice(`Replaced slot with "${file.name}" — mask and framing preserved.`);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleAddEmptyPhotoBox = () => {
    handleAddPhotoBoxAt(50, 50);
  };

  const handleAddTextOverlay = (preset: 'title' | 'subtitle' | 'caption') => {
    if (!activeSpread) return;
    const theme = getThemeById(project.themeId);
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const textEl: TextElement = {
      id: `text-${Date.now()}`,
      type: 'text',
      name: preset === 'title' ? 'Editorial Heading' : preset === 'subtitle' ? 'Chapter Date' : 'Caption',
      x: 30,
      y: preset === 'title' ? 12 : preset === 'subtitle' ? 82 : 76,
      width: 40,
      height: 12,
      rotation: 0,
      opacity: 1,
      zIndex: maxZ + 1,
      locked: false,
      visible: true,
      text:
        preset === 'title'
          ? 'The Villa Estate'
          : preset === 'subtitle'
            ? 'SEPTEMBER 21, 2026 · LAKE COMO'
            : 'Captured in natural evening light.',
      fontFamily: preset === 'title' ? theme.titleFont : 'Plus Jakarta Sans',
      fontSize: preset === 'title' ? 48 : preset === 'subtitle' ? 22 : 20,
      fontWeight: preset === 'title' ? 600 : 500,
      fontStyle: preset === 'title' ? 'italic' : 'normal',
      color: theme.textColor,
      letterSpacing: preset === 'subtitle' ? 2.5 : 0.5,
      textAlign: 'center',
    };
    updateActiveSpread((sp) => ({ ...sp, elements: [...sp.elements, textEl] }), 'Add Text Overlay');
    setSelectedElementId(textEl.id);
  };

  const handleAddSticker = (stickerId: string) => {
    if (!activeSpread) return;
    const theme = getThemeById(project.themeId);
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const sticker: StickerElement = {
      id: `sticker-${Date.now()}`,
      type: 'sticker',
      name: `Sticker · ${stickerId}`,
      x: 42,
      y: 42,
      width: 16,
      height: 16,
      rotation: 0,
      opacity: 0.9,
      zIndex: maxZ + 1,
      locked: false,
      visible: true,
      stickerId,
      color: theme.accentColor,
    };
    updateActiveSpread((sp) => ({ ...sp, elements: [...sp.elements, sticker] }), 'Add Studio Clipart');
    setSelectedElementId(sticker.id);
  };

  const handleApplyLayoutTemplate = (layoutId: string) => {
    if (!activeSpread) return;
    const template = getLayoutById(layoutId);
    const theme = getThemeById(project.themeId);
    updateActiveSpread(
      (sp) =>
        applyLayoutTemplateToSpread(sp, template, theme, project.photos, project.clientName),
      `Apply Layout: ${template.name}`
    );
  };

  const handleApplyLayoutToAllPages = (layoutId: string) => {
    const template = getLayoutById(layoutId);
    const theme = getThemeById(project.themeId);
    const nextSpreads = project.spreads.map((sp) =>
      applyLayoutTemplateToSpread(sp, template, theme, project.photos, project.clientName)
    );
    commitSpreads(nextSpreads, `Apply ${template.name} to All Pages`);
    showNotice(`Applied "${template.name}" to all ${nextSpreads.length} pages.`);
  };

  const handleReorderLayer = (elementId: string, direction: 'up' | 'down') => {
    updateActiveSpread(
      (sp) => {
        const sorted = [...sp.elements].sort((a, b) => a.zIndex - b.zIndex);
        const idx = sorted.findIndex((e) => e.id === elementId);
        if (idx === -1) return sp;
        const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= sorted.length) return sp;
        const copy = [...sorted];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        return {
          ...sp,
          elements: copy.map((el, i) => ({ ...el, zIndex: i + 1 })),
        };
      },
      direction === 'up' ? 'Bring Layer Forward' : 'Send Layer Backward'
    );
  };

  const handleDuplicateElement = (elementId: string) => {
    if (!activeSpread) return;
    const orig = activeSpread.elements.find((e) => e.id === elementId);
    if (!orig) return;
    const maxZ = activeSpread.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const clone: CanvasElement = {
      ...structuredClone(orig),
      id: `copy-${Date.now()}`,
      name: `${orig.name} Copy`,
      x: Math.min(86, orig.x + 3),
      y: Math.min(86, orig.y + 3),
      zIndex: maxZ + 1,
    };
    updateActiveSpread((sp) => ({ ...sp, elements: [...sp.elements, clone] }), `Duplicate ${orig.name}`);
    setSelectedElementId(clone.id);
  };

  const handleDeleteElement = (elementId: string) => {
    updateActiveSpread(
      (sp) => ({ ...sp, elements: sp.elements.filter((e) => e.id !== elementId) }),
      'Delete Layer'
    );
    if (selectedElementId === elementId) setSelectedElementId(null);
  };

  // Spread-level operations (Timeline & Storyboard)
  const handleAddSpread = () => {
    const theme = getThemeById(project.themeId);
    const blank = createEmptySpread(project.spreads.length, theme);
    const next = [...project.spreads, blank];
    commitSpreads(next, 'Add Blank Spread');
    setActiveSpreadId(blank.id);
    setSelectedElementId(null);
  };

  const handleDuplicateSpread = (spreadId: string) => {
    const idx = project.spreads.findIndex((s) => s.id === spreadId);
    if (idx === -1) return;
    const clone = structuredClone(project.spreads[idx]);
    clone.id = `spread-dup-${Date.now()}`;
    clone.title = `${clone.title} (Copy)`;
    clone.elements = clone.elements.map((e, i) => ({ ...e, id: `${e.id}-c${i}-${Date.now()}` }));
    const next = [...project.spreads];
    next.splice(idx + 1, 0, clone);
    commitSpreads(next, 'Duplicate Spread');
    setActiveSpreadId(clone.id);
  };

  const handleDeleteSpread = (spreadId: string) => {
    if (project.spreads.length <= 1) return;
    const next = project.spreads.filter((s) => s.id !== spreadId);
    commitSpreads(next, 'Delete Spread');
    if (activeSpreadId === spreadId) {
      setActiveSpreadId(next[0].id);
      setSelectedElementId(null);
    }
  };

  const handleReorderSpread = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= project.spreads.length) return;
    const next = [...project.spreads];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commitSpreads(next, 'Reorder Spreads');
  };

  const handleShuffleSpread = (spreadId: string) => {
    const theme = getThemeById(project.themeId);
    const next = project.spreads.map((sp) =>
      sp.id === spreadId ? shuffleSpreadLayout(sp, theme) : sp
    );
    commitSpreads(next, 'Shuffle Spread Layout');
  };

  // Version Control & Proofing handlers
  const handleSaveVersion = async (label: string) => {
    const version: ProjectVersion = {
      id: `ver-${Date.now()}`,
      label,
      createdAt: new Date().toISOString(),
      author: 'Lead Designer',
      spreadCount: project.spreads.length,
      themeId: project.themeId,
      spreads: structuredClone(project.spreads),
    };
    setProject((prev) => ({ ...prev, versions: [version, ...prev.versions] }));
    await saveVersionOnServer(project.id, version);
    showNotice(`Saved version snapshot "${label}".`);
  };

  const handleRestoreVersion = (version: ProjectVersion) => {
    const restored = structuredClone(version.spreads);
    commitSpreads(restored, `Restore ${version.label}`, version.themeId);
    setActiveSpreadId(restored[0]?.id ?? '');
    setSelectedElementId(null);
    showNotice(`Restored "${version.label}".`);
  };

  const handleGenerateProofLink = async () => {
    const link = await createProofingLink(project.id);
    setProofLink(link ?? `${window.location.origin}/?proof=${project.id}`);
  };

  const handleAddProofComment = async (
    spreadId: string,
    author: string,
    text: string,
    status: ProofComment['status']
  ) => {
    const comment: ProofComment = {
      id: `cmt-${Date.now()}`,
      spreadId,
      author,
      text,
      status,
      createdAt: new Date().toISOString(),
    };
    setProject((prev) => ({
      ...prev,
      proofComments: [comment, ...prev.proofComments],
    }));
    await submitProofComment(project.id, comment);
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0D10] text-[#E8ECF2]">
      {/* TOP BAR CONTRACT: Strictly 3 zones — Wordmark | 4 single-line view links | 1 primary CTA */}
      <header className="h-13 shrink-0 px-5 bg-[#0F1217] border-b border-[#232833] flex items-center justify-between gap-8">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('studio');
          }}
          className="text-[15px] font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0"
        >
          Lumina Atelier
        </a>

        <nav aria-label="Primary studio views" className="flex items-center gap-6">
          {(
            [
              ['studio', 'Studio'],
              ['storyboard', 'Storyboard'],
              ['flipbook', '3D Flipbook'],
              ['proofing', 'Proofing'],
            ] as Array<[WorkspaceView, string]>
          ).map(([view, label]) => {
            const active = activeView === view;
            return (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-current={active ? 'page' : undefined}
                className={`py-3.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? 'text-[#E8ECF2] border-[#E5A93C]'
                    : 'text-[#8A95A5] border-transparent hover:text-[#E8ECF2]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="px-4 py-1.5 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Export Print
          </button>
        </div>
      </header>

      {/* STUDIO WORKSPACE SUB-TOOLBAR (Visible in Studio View) */}
      {activeView === 'studio' && (
        <div className="h-11 shrink-0 px-3.5 bg-[#12161D] border-b border-[#232833] flex items-center justify-between gap-2.5 overflow-x-auto">
          {/* Left: Project Breadcrumb & Format Selector */}
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <span className="text-xs font-semibold text-[#E8ECF2] whitespace-nowrap max-w-[185px] truncate">
              {project.name}
            </span>
            <span aria-hidden="true" className="text-[#394152]">
              /
            </span>
            <select
              aria-label="Album print format"
              value={project.albumFormat}
              onChange={(e) => {
                const chosen = ALBUM_FORMATS.find((f) => f.label === e.target.value);
                if (!chosen) return;
                setProject((prev) => ({
                  ...prev,
                  albumFormat: chosen.label,
                  spreadWidthInches: chosen.w,
                  spreadHeightInches: chosen.h,
                }));
              }}
              className="bg-[#0D1015] border border-[#262D3B] rounded px-2 py-1 text-[11px] font-mono text-[#CBD5E1] focus:outline-none focus:border-[#E5A93C]"
            >
              {ALBUM_FORMATS.map((f) => (
                <option key={f.label} value={f.label}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          {/* Center: Core Studio Actions */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo(history)}
              aria-label="Undo"
              className="p-1.5 rounded hover:bg-[#1E2430] text-[#CBD5E1] disabled:opacity-30 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo(history)}
              aria-label="Redo"
              className="p-1.5 rounded hover:bg-[#1E2430] text-[#CBD5E1] disabled:opacity-30 transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-[#252C3A] mx-1" />

            <button
              type="button"
              onClick={() => handleAutoGenerateAlbum()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#1E2432] hover:bg-[#272F41] border border-[#343E54] text-xs font-semibold text-[#E8ECF2] whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E5A93C]" />
              <span>Auto-Generate</span>
            </button>

            <button
              type="button"
              onClick={() => activeSpread && handleShuffleSpread(activeSpread.id)}
              className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-[#1E2430] text-xs font-medium text-[#CBD5E1] whitespace-nowrap"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              onClick={handleAddEmptyPhotoBox}
              className="flex items-center gap-1 px-2 py-1.5 rounded hover:bg-[#1E2430] text-xs font-medium text-[#CBD5E1] whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span>Add Slot</span>
            </button>

            <button
              type="button"
              onClick={() => setPhotoshopModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#0C2136] hover:bg-[#112D4A] border border-[#31A8FF]/45 text-xs font-semibold text-[#7DD3FC] whitespace-nowrap transition-colors"
            >
              <span className="font-bold text-[#31A8FF]">Ps</span>
              <span>Photoshop</span>
            </button>

            {/* Print Safety Guides Popover */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={guidesMenuOpen}
                onClick={() => setGuidesMenuOpen((o) => !o)}
                className={`flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                  guidesMenuOpen
                    ? 'bg-[#222938] text-[#E5A93C]'
                    : 'hover:bg-[#1E2430] text-[#CBD5E1]'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Guides</span>
              </button>
              {guidesMenuOpen && (
                <div className="absolute right-0 top-9 w-56 bg-[#151922] border border-[#2B3344] rounded-lg shadow-2xl p-3 z-50 space-y-2">
                  {(
                    [
                      ['showBleed', 'Bleed Lines (0.125")'],
                      ['showTrim', 'Trim Marks'],
                      ['showSafeZone', 'Safe Margin Zone'],
                      ['showSpineFold', 'Spine Fold Guide'],
                      ['showGrid', '12-Column Grid'],
                      ['snapToGrid', 'Snap to Guides'],
                      ['showDpiWarnings', 'Low-DPI Warnings'],
                    ] as Array<[keyof PrintGuideSettings, string]>
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={guides[key]}
                        onChange={(e) =>
                          setGuides((g) => ({ ...g, [key]: e.target.checked }))
                        }
                        className="accent-[#E5A93C]"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Zoom, Versions, Collaboration & Auto-Save */}
          <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-[#8A95A5]">
            <div className="flex items-center gap-0.5 font-mono tabular-nums">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoomPct((z) => Math.max(60, z - 15))}
                className="p-1 rounded hover:bg-[#1E2430] text-[#94A3B8] hover:text-white"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-9 text-center text-[#CBD5E1]">{zoomPct}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoomPct((z) => Math.min(145, z + 15))}
                className="p-1 rounded hover:bg-[#1E2430] text-[#94A3B8] hover:text-white"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setVersionsModalOpen(true)}
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#1E2430] text-[#CBD5E1] whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#E5A93C]" />
              <span>v{project.versions.length}</span>
            </button>

            <span className="hidden xl:flex items-center gap-1.5 whitespace-nowrap font-mono tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#8A95A5]" />
              <span>{wsConnected ? `${peers.length + 1} live` : 'Local'}</span>
              <span aria-hidden="true">·</span>
              <span>{syncLabel}</span>
            </span>
          </div>
        </div>
      )}

      {/* Optional transient action feedback banner */}
      {studioNotice && (
        <div
          role="status"
          className="fixed bottom-40 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-md bg-[#181E29] border border-[#E5A93C]/60 text-xs font-medium text-[#F1F5F9] shadow-xl"
        >
          {studioNotice}
        </div>
      )}

      {/* MAIN VIEWPORT CONTENT */}
      {activeView === 'studio' && activeSpread && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex">
            <LeftSidebar
              photos={project.photos}
              activeThemeId={project.themeId}
              activeSpread={activeSpread}
              onOpenUploadModal={() => setUploadModalOpen(true)}
              onToggleFavorite={handleToggleFavorite}
              onPlacePhotoOnSpread={handlePlacePhotoOnSpread}
              onSwitchTheme={handleSwitchTheme}
              onSwitchThemeSinglePage={handleSwitchThemeSinglePage}
              onAutoGenerateWithTheme={handleAutoGenerateAlbum}
              onApplyLayoutTemplate={handleApplyLayoutTemplate}
              onApplyLayoutToAllPages={handleApplyLayoutToAllPages}
              onChangeSpreadSpacing={(marginPct, gapPct) =>
                updateActiveSpread((sp) => applySpreadSpacing(sp, marginPct, gapPct))
              }
              onAddTextOverlay={handleAddTextOverlay}
              onAddSticker={handleAddSticker}
            />

            <StudioCanvas
              spread={activeSpread}
              photos={project.photos}
              spreadWidthInches={project.spreadWidthInches}
              spreadHeightInches={project.spreadHeightInches}
              selectedElementId={selectedElementId}
              guides={guides}
              zoomPct={zoomPct}
              compareMode={compareMode}
              healToolMode={healToolMode}
              healBrushRadius={healBrushRadius}
              peers={peers}
              onSelectElement={setSelectedElementId}
              onUpdateElement={handleUpdateElement}
              onDropPhotoOnSlot={handleDropPhotoOnSlot}
              onDropPhotoAnywhere={handleDropPhotoAnywhere}
              onAddPhotoBoxAt={handleAddPhotoBoxAt}
              onReplaceSlotWithFile={handleReplaceSlotWithFile}
              onReorderLayer={handleReorderLayer}
              onDeleteElement={handleDeleteElement}
              onOpenPhotoshop={() => setPhotoshopModalOpen(true)}
              onAddHealStroke={handleAddHealStroke}
              onPointerSpreadMove={(x, y) => sendCursor(x, y, activeSpread.id, selectedElementId)}
            />

            <RightInspector
              spread={activeSpread}
              photos={project.photos}
              spreadWidthInches={project.spreadWidthInches}
              spreadHeightInches={project.spreadHeightInches}
              selectedElement={selectedElement}
              compareMode={compareMode}
              healToolMode={healToolMode}
              healBrushRadius={healBrushRadius}
              history={history}
              onToggleCompare={() => setCompareMode((c) => !c)}
              onSetHealTool={setHealToolMode}
              onSetHealRadius={setHealBrushRadius}
              onSelectElement={setSelectedElementId}
              onUpdateElement={handleUpdateElement}
              onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
              onReorderLayer={handleReorderLayer}
              onDuplicateElement={handleDuplicateElement}
              onDeleteElement={handleDeleteElement}
              onJumpHistory={(idx) => {
                const { history: nextH, spreads } = jumpToHistoryIndex(history, idx);
                setHistory(nextH);
                commitSpreads(spreads);
              }}
              onOpenPhotoshop={() => setPhotoshopModalOpen(true)}
              onReplaceSlotWithFile={handleReplaceSlotWithFile}
            />
          </div>

          <TimelineStrip
            spreads={project.spreads}
            activeSpreadId={activeSpread.id}
            photos={project.photos}
            spreadWidthInches={project.spreadWidthInches}
            spreadHeightInches={project.spreadHeightInches}
            onSelectSpread={(id) => {
              setActiveSpreadId(id);
              const sp = project.spreads.find((s) => s.id === id);
              setSelectedElementId(sp?.elements[0]?.id ?? null);
            }}
            onAddSpread={handleAddSpread}
            onDuplicateSpread={handleDuplicateSpread}
            onDeleteSpread={handleDeleteSpread}
            onReorderSpread={handleReorderSpread}
            onShuffleSpread={handleShuffleSpread}
          />
        </div>
      )}

      {activeView === 'storyboard' && (
        <StoryboardView
          spreads={project.spreads}
          photos={project.photos}
          spreadWidthInches={project.spreadWidthInches}
          spreadHeightInches={project.spreadHeightInches}
          onEditSpread={(id) => {
            setActiveSpreadId(id);
            setActiveView('studio');
          }}
          onDuplicateSpread={handleDuplicateSpread}
          onDeleteSpread={handleDeleteSpread}
          onAddSpread={handleAddSpread}
        />
      )}

      {activeView === 'flipbook' && (
        <FlipbookPreview
          spreads={project.spreads}
          photos={project.photos}
          projectName={project.name}
          albumFormat={project.albumFormat}
        />
      )}

      {activeView === 'proofing' && (
        <ClientProofingView
          projectName={project.name}
          clientName={project.clientName}
          spreads={project.spreads}
          photos={project.photos}
          comments={project.proofComments}
          proofLink={proofLink}
          onGenerateProofLink={handleGenerateProofLink}
          onAddComment={handleAddProofComment}
        />
      )}

      {/* MODALS */}
      <BulkUploadModal
        isOpen={uploadModalOpen}
        existingCount={project.photos.length}
        onClose={() => setUploadModalOpen(false)}
        onAddPhotos={handleAddPhotos}
      />

      <ExportModal
        isOpen={exportModalOpen}
        project={project}
        proofLink={proofLink}
        onGenerateProofLink={handleGenerateProofLink}
        onClose={() => setExportModalOpen(false)}
      />

      <VersionsModal
        isOpen={versionsModalOpen}
        versions={project.versions}
        onSaveVersion={handleSaveVersion}
        onRestoreVersion={handleRestoreVersion}
        onClose={() => setVersionsModalOpen(false)}
      />

      {activeSpread && (
        <PhotoshopBridgeModal
          isOpen={photoshopModalOpen}
          project={project}
          activeSpread={activeSpread}
          selectedPhotoElement={
            selectedElement?.type === 'photo' ? (selectedElement as PhotoElement) : null
          }
          onClose={() => setPhotoshopModalOpen(false)}
          onApplyReturnedEdit={(dataUrl, fileName, w, h, mode) =>
            handleApplyPhotoshopReturn(dataUrl, fileName, w, h, mode)
          }
        />
      )}
    </div>
  );
}
