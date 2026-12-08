import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  FolderSync,
  Layers,
  RefreshCw,
  Send,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type {
  AlbumProject,
  AlbumSpread,
  PhotoAsset,
  PhotoElement,
} from '../types/studio';
import {
  exportSinglePhotoToPsdBlob,
  exportSpreadToPsdBlob,
  generatePhotoshopBridgeScript,
  generatePhotoshopExtendScript,
  importEditedPsdBuffer,
  type ImportedPsdResult,
} from '../engine/psdEngine';

interface PhotoshopJobSummary {
  jobId: string;
  fileName: string;
  targetType: 'spread' | 'photo';
  spreadId: string;
  elementId: string | null;
  status: 'queued' | 'opened-in-ps' | 'returned';
  createdAt: string;
  returnedAt?: string;
}

interface PhotoshopBridgeModalProps {
  isOpen: boolean;
  project: AlbumProject;
  activeSpread: AlbumSpread;
  selectedPhotoElement: PhotoElement | null;
  onClose: () => void;
  onApplyReturnedEdit: (
    dataUrl: string,
    fileName: string,
    width: number,
    height: number,
    mode: 'replace-slot' | 'full-spread' | 'add-library'
  ) => void;
}

type BridgeTab = 'send' | 'import' | 'setup';

export const PhotoshopBridgeModal: React.FC<PhotoshopBridgeModalProps> = ({
  isOpen,
  project,
  activeSpread,
  selectedPhotoElement,
  onClose,
  onApplyReturnedEdit,
}) => {
  const [tab, setTab] = useState<BridgeTab>('send');
  const [targetType, setTargetType] = useState<'spread' | 'photo'>(
    selectedPhotoElement ? 'photo' : 'spread'
  );
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [jobs, setJobs] = useState<PhotoshopJobSummary[]>([]);
  const [parsedPsd, setParsedPsd] = useState<{
    fileName: string;
    result: ImportedPsdResult;
  } | null>(null);
  const [copiedOs, setCopiedOs] = useState<'windows' | 'linux' | null>(null);
  const [hotFolderName, setHotFolderName] = useState<string | null>(null);
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of project.photos) m.set(p.id, p);
    return m;
  }, [project.photos]);

  const selectedPhotoAsset = selectedPhotoElement?.photoId
    ? photosMap.get(selectedPhotoElement.photoId) ?? null
    : null;

  useEffect(() => {
    if (!isOpen) return;
    setTargetType(selectedPhotoElement && selectedPhotoAsset ? 'photo' : 'spread');
  }, [isOpen, selectedPhotoElement, selectedPhotoAsset]);

  // Poll Photoshop Bridge connection status & job queue while modal is open
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch(`/api/photoshop/status/${encodeURIComponent(project.id)}`);
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          bridgeOnline: boolean;
          jobs: PhotoshopJobSummary[];
        };
        if (active) {
          setBridgeOnline(Boolean(data.bridgeOnline));
          setJobs(Array.isArray(data.jobs) ? data.jobs : []);
        }
      } catch {
        // ignore network errors
      }
    };
    void fetchStatus();
    const timer = window.setInterval(fetchStatus, 3500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOpen, project.id]);

  if (!isOpen) return null;

  const buildTargetPsd = async (): Promise<{
    blob: Blob;
    filename: string;
    detail: string;
  }> => {
    if (targetType === 'photo' && selectedPhotoElement && selectedPhotoAsset) {
      const out = await exportSinglePhotoToPsdBlob(selectedPhotoElement, selectedPhotoAsset, 300);
      return {
        blob: out.blob,
        filename: out.filename,
        detail: `${out.widthPx}×${out.heightPx}px @ 300 DPI · 2 editable layers (Original + Lumina Grade)`,
      };
    }

    const out = await exportSpreadToPsdBlob(activeSpread, photosMap, {
      dpi: 300,
      spreadWidthInches: project.spreadWidthInches,
      spreadHeightInches: project.spreadHeightInches,
      maxPixelWidth: 2800,
    });
    return {
      blob: out.blob,
      filename: out.filename,
      detail: `${out.widthPx}×${out.heightPx}px @ 300 DPI · ${out.layerCount} editable Photoshop layers`,
    };
  };

  const handleSendToPhotoshop = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const { blob, filename, detail } = await buildTargetPsd();

      // 1. Write directly to local Hot-Folder if connected via File System Access API
      if (dirHandleRef.current) {
        try {
          const fh = await dirHandleRef.current.getFileHandle(filename, { create: true });
          const writable = await fh.createWritable();
          await writable.write(blob);
          await writable.close();
          setStatusMsg(
            `Wrote ${filename} (${detail}) directly into local folder "${hotFolderName}". Open it in Photoshop, save your edits, then sync back.`
          );
        } catch {
          // fallback to bridge + browser download below
        }
      }

      // 2. Push to Studio Photoshop Bridge Queue (/api/photoshop/send)
      const base64 = await blobToBase64(blob);
      const res = await fetch('/api/photoshop/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          fileName: filename,
          targetType,
          spreadId: activeSpread.id,
          elementId: targetType === 'photo' ? selectedPhotoElement?.id ?? null : null,
          psdBase64: base64,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; bridgeOnline?: boolean };

      // 3. If local Photoshop Desktop Bridge is not active (and no hot-folder), trigger direct .PSD download
      if (!data.bridgeOnline && !dirHandleRef.current) {
        triggerDownload(blob, filename);
        setStatusMsg(
          `Exported layered ${filename} (${detail}) and queued on Photoshop Bridge. Double-click the .PSD to edit manually in Adobe Photoshop.`
        );
      } else if (data.bridgeOnline) {
        setStatusMsg(
          `Sent ${filename} (${detail}) straight to your connected Adobe Photoshop Desktop Bridge. Press Ctrl+S / Cmd+S in Photoshop to live-sync back!`
        );
      }

      // Refresh queue list
      const stRes = await fetch(`/api/photoshop/status/${encodeURIComponent(project.id)}`);
      if (stRes.ok) {
        const st = (await stRes.json()) as { jobs: PhotoshopJobSummary[]; bridgeOnline: boolean };
        setJobs(st.jobs ?? []);
        setBridgeOnline(Boolean(st.bridgeOnline));
      }
    } catch {
      setStatusMsg('Failed to build layered PSD. Ensure spread images have finished loading.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectHotFolder = async () => {
    const picker = (
      window as Window & {
        showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    if (!picker) {
      setStatusMsg(
        'Direct folder access requires desktop Chrome/Edge. Use the Photoshop Desktop Bridge script in Setup or direct .PSD export.'
      );
      return;
    }
    try {
      const handle = await picker();
      dirHandleRef.current = handle;
      setHotFolderName(handle.name);
      setStatusMsg(`Linked local Photoshop working folder: "${handle.name}".`);
    } catch {
      // user cancelled folder picker
    }
  };

  const handleImportPsdFiles = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      if (file.name.toLowerCase().endsWith('.psd')) {
        const buf = await file.arrayBuffer();
        const result = importEditedPsdBuffer(buf);
        setParsedPsd({ fileName: file.name, result });
        setStatusMsg(
          `Parsed Adobe Photoshop file "${file.name}" (${result.width}×${result.height}px · ${result.dpi} DPI · ${result.layerNames.length} layers).`
        );
      } else if (file.type.startsWith('image/')) {
        const dataUrl = await readFileDataUrl(file);
        const dims = await getImageDimensions(dataUrl);
        setParsedPsd({
          fileName: file.name,
          result: {
            width: dims.width,
            height: dims.height,
            dpi: 300,
            layerNames: ['Flattened Photoshop Export'],
            compositeDataUrl: dataUrl,
          },
        });
        setStatusMsg(`Loaded Photoshop export "${file.name}" (${dims.width}×${dims.height}px).`);
      }
    } catch {
      setStatusMsg(
        'Could not parse this PSD file. In Photoshop, enable "Maximize PSD File Compatibility" when saving.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBridgeScript = () => {
    const script = generatePhotoshopBridgeScript(window.location.origin, project.id);
    const blob = new Blob([script], { type: 'text/javascript' });
    triggerDownload(blob, 'lumina-ps-bridge.mjs');
    setStatusMsg('Downloaded lumina-ps-bridge.mjs. Run "node lumina-ps-bridge.mjs" on your workstation.');
  };

  const handleDownloadExtendScript = () => {
    const jsx = generatePhotoshopExtendScript(project.name);
    const blob = new Blob([jsx], { type: 'text/plain' });
    triggerDownload(blob, 'Lumina_300DPI_Sync.jsx');
    setStatusMsg('Downloaded Lumina_300DPI_Sync.jsx for Adobe Photoshop (File > Scripts > Browse).');
  };

  const winCmd = 'node "%USERPROFILE%\\Downloads\\lumina-ps-bridge.mjs"';
  const linuxCmd = 'node ~/Downloads/lumina-ps-bridge.mjs';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adobe Photoshop Direct Link"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#13171F] border border-[#2A3140] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-[#001E36] border border-[#31A8FF]/50 flex items-center justify-center font-bold text-sm text-[#31A8FF] shrink-0">
              Ps
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#E8ECF2]">
                Adobe Photoshop Direct Link
              </h2>
              <p className="text-xs text-[#8A95A5] mt-0.5">
                Export genuine multi-layer 300 DPI .PSD files straight to Photoshop and sync manual
                edits back.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Photoshop Direct Link"
            className="p-1.5 rounded text-[#8A95A5] hover:text-white hover:bg-[#202634]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 border-b border-[#232833] bg-[#0F1217]">
          <button
            type="button"
            onClick={() => setTab('send')}
            className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 ${
              tab === 'send'
                ? 'text-[#31A8FF] border-b-2 border-[#31A8FF] bg-[#151A23]'
                : 'text-[#8A95A5] hover:text-[#E8ECF2]'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send to Photoshop</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 ${
              tab === 'import'
                ? 'text-[#31A8FF] border-b-2 border-[#31A8FF] bg-[#151A23]'
                : 'text-[#8A95A5] hover:text-[#E8ECF2]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Edited .PSD</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('setup')}
            className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 ${
              tab === 'setup'
                ? 'text-[#31A8FF] border-b-2 border-[#31A8FF] bg-[#151A23]'
                : 'text-[#8A95A5] hover:text-[#E8ECF2]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Desktop Auto-Bridge</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* TAB 1: SEND TO PHOTOSHOP */}
          {tab === 'send' && (
            <>
              {/* Bridge Connection Summary */}
              <div className="p-3 rounded-lg bg-[#0F1218] border border-[#232936] flex items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#E8ECF2]">
                    {bridgeOnline
                      ? 'Adobe Photoshop Desktop Bridge Active'
                      : hotFolderName
                        ? `Local Hot-Folder Linked: ${hotFolderName}`
                        : 'Direct Layered .PSD Export Mode'}
                  </div>
                  <div className="text-[11px] text-[#8A95A5]">
                    {bridgeOnline
                      ? 'Files sent here automatically open in Adobe Photoshop and sync back on Ctrl+S.'
                      : 'Exports standards-compliant 300 DPI .PSD immediately. Run Desktop Auto-Bridge for zero-click auto-open.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleConnectHotFolder()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1B212D] hover:bg-[#242C3C] border border-[#2E384B] text-[11px] font-medium text-[#CBD5E1] shrink-0"
                >
                  <FolderSync className="w-3.5 h-3.5 text-[#31A8FF]" />
                  <span>{hotFolderName ? 'Change Folder' : 'Link Local Folder'}</span>
                </button>
              </div>

              {/* Target Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTargetType('spread')}
                  className={`p-3.5 rounded-lg border text-left transition-colors space-y-1.5 ${
                    targetType === 'spread'
                      ? 'bg-[#172130] border-[#31A8FF]'
                      : 'bg-[#0F1218] border-[#242B38] hover:border-[#364054]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E8ECF2]">
                      Full Active Spread (.PSD)
                    </span>
                    <Layers className="w-4 h-4 text-[#31A8FF]" />
                  </div>
                  <p className="text-[11px] text-[#8A95A5] leading-relaxed">
                    Exports {activeSpread.title} with {activeSpread.elements.length + 1} separate
                    editable Photoshop layers (background, every photo, text &amp; stickers) at 300
                    DPI.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!selectedPhotoElement || !selectedPhotoAsset}
                  onClick={() => setTargetType('photo')}
                  className={`p-3.5 rounded-lg border text-left transition-colors space-y-1.5 disabled:opacity-45 ${
                    targetType === 'photo'
                      ? 'bg-[#172130] border-[#31A8FF]'
                      : 'bg-[#0F1218] border-[#242B38] hover:border-[#364054]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E8ECF2]">
                      Selected Photo Slot (.PSD)
                    </span>
                    <FileCode2 className="w-4 h-4 text-[#E5A93C]" />
                  </div>
                  <p className="text-[11px] text-[#8A95A5] leading-relaxed">
                    {selectedPhotoAsset
                      ? `Exports "${selectedPhotoAsset.name}" as a 2-layer retouch PSD (Original Base + Lumina Grade) for manual Photoshop retouching.`
                      : 'Select any photo on the canvas first to send an individual portrait for Photoshop retouching.'}
                  </p>
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendToPhotoshop()}
                className="w-full py-2.5 px-4 rounded-md bg-[#31A8FF] hover:bg-[#4EB5FF] text-[#05101A] text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {busy ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {busy
                    ? 'Encoding Layered 300 DPI .PSD...'
                    : targetType === 'photo'
                      ? 'Export & Send Selected Photo to Photoshop (.PSD)'
                      : 'Export & Send Full Layered Spread to Photoshop (.PSD)'}
                </span>
              </button>

              {/* Recent Round-Trip Queue */}
              {jobs.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#232833]">
                  <h3 className="text-xs font-semibold text-[#CBD5E1]">
                    Photoshop Bridge Activity ({jobs.length})
                  </h3>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {jobs.map((job) => (
                      <div
                        key={job.jobId}
                        className="px-3 py-2 rounded bg-[#0E1117] border border-[#212733] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="text-[#E8ECF2] font-medium truncate">{job.fileName}</div>
                          <div className="text-[10px] font-mono text-[#7A8599]">
                            {job.targetType === 'photo' ? 'Photo Retouch' : 'Full Spread'} ·{' '}
                            {new Date(job.createdAt).toLocaleTimeString()}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            job.status === 'returned'
                              ? 'text-[#22C55E]'
                              : job.status === 'opened-in-ps'
                                ? 'text-[#31A8FF]'
                                : 'text-[#E5A93C]'
                          }`}
                        >
                          {job.status === 'returned'
                            ? 'Synced Back'
                            : job.status === 'opened-in-ps'
                              ? 'Open in Photoshop'
                              : 'Queued / Ready'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: IMPORT EDITED .PSD BACK */}
          {tab === 'import' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleImportPsdFiles(e.dataTransfer.files);
                }}
                className="border-2 border-dashed border-[#2F3747] hover:border-[#31A8FF] rounded-lg p-7 text-center bg-[#0D1015] space-y-2.5 transition-colors"
              >
                <Upload className="w-7 h-7 text-[#31A8FF] mx-auto" />
                <div className="text-sm font-medium text-[#E8ECF2]">
                  Drop your saved Adobe Photoshop (.PSD) file here
                </div>
                <p className="text-xs text-[#7A8599]">
                  Reads native .PSD layers and high-res composite directly in the browser (also
                  supports .PNG / .JPG exports from Photoshop)
                </p>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".psd,image/vnd.adobe.photoshop,image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => void handleImportPsdFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="mt-1 px-4 py-2 rounded-md bg-[#1D2432] hover:bg-[#273144] border border-[#323E54] text-xs font-semibold text-[#E8ECF2]"
                >
                  Choose Edited .PSD File
                </button>
              </div>

              {parsedPsd && (
                <div className="p-4 rounded-lg bg-[#0F1218] border border-[#273041] space-y-3">
                  <div className="flex items-start gap-3">
                    <img
                      src={parsedPsd.result.compositeDataUrl}
                      alt={parsedPsd.fileName}
                      className="w-36 aspect-[2/1] object-cover rounded border border-[#2D3545] bg-[#0B0D10] shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-semibold text-[#E8ECF2] truncate">
                        {parsedPsd.fileName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#8A95A5]">
                        {parsedPsd.result.width}×{parsedPsd.result.height}px · {parsedPsd.result.dpi}{' '}
                        DPI · {parsedPsd.result.layerNames.length} Photoshop layers
                      </div>
                      {parsedPsd.result.layerNames.length > 0 && (
                        <div className="text-[11px] text-[#7A8599] truncate">
                          Layers: {parsedPsd.result.layerNames.slice(0, 5).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!selectedPhotoElement}
                      onClick={() => {
                        onApplyReturnedEdit(
                          parsedPsd.result.compositeDataUrl,
                          parsedPsd.fileName,
                          parsedPsd.result.width,
                          parsedPsd.result.height,
                          'replace-slot'
                        );
                        onClose();
                      }}
                      className="py-2 px-2 rounded bg-[#31A8FF] hover:bg-[#4EB5FF] text-[#05101A] text-[11px] font-bold disabled:opacity-40"
                    >
                      Update Selected Slot
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyReturnedEdit(
                          parsedPsd.result.compositeDataUrl,
                          parsedPsd.fileName,
                          parsedPsd.result.width,
                          parsedPsd.result.height,
                          'full-spread'
                        );
                        onClose();
                      }}
                      className="py-2 px-2 rounded bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-[11px] font-bold"
                    >
                      Apply as Full Spread
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyReturnedEdit(
                          parsedPsd.result.compositeDataUrl,
                          parsedPsd.fileName,
                          parsedPsd.result.width,
                          parsedPsd.result.height,
                          'add-library'
                        );
                        onClose();
                      }}
                      className="py-2 px-2 rounded bg-[#1E2432] hover:bg-[#283042] border border-[#313B4F] text-[11px] font-semibold text-[#E8ECF2]"
                    >
                      Save to Photo Library
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DESKTOP AUTO-BRIDGE & EXTENDSCRIPT SETUP */}
          {tab === 'setup' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-[#0F1218] border border-[#232936] space-y-3">
                <h3 className="text-xs font-semibold text-[#E8ECF2]">
                  Automatic Photoshop Round-Trip Bridge (Windows, Linux &amp; macOS)
                </h3>
                <p className="text-xs text-[#8A95A5] leading-relaxed">
                  Run this lightweight companion bridge once on your Windows or Linux studio
                  computer. Whenever you click{' '}
                  <strong className="text-[#E8ECF2]">Send to Photoshop</strong>, it automatically
                  opens the layered 300 DPI .PSD in Adobe Photoshop (Windows/macOS) or GIMP/Krita/Wine
                  (Linux) and live-syncs your manual edits back on{' '}
                  <strong className="text-[#E8ECF2]">Ctrl+S / Cmd+S</strong>.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadBridgeScript}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#31A8FF] hover:bg-[#4EB5FF] text-[#05101A] text-xs font-bold"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Download lumina-ps-bridge.mjs</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadExtendScript}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#1D2432] hover:bg-[#273144] border border-[#323E54] text-xs font-semibold text-[#E8ECF2]"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[#E5A93C]" />
                    <span>Download Photoshop .JSX Script</span>
                  </button>
                </div>

                <div className="pt-2 space-y-2.5">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-[#A4B0C2]">
                      Windows (Command Prompt / PowerShell):
                    </div>
                    <div className="flex items-center gap-2 bg-[#0A0D12] border border-[#242B38] rounded-md px-3 py-2">
                      <code className="flex-1 text-xs font-mono text-[#31A8FF] truncate">
                        {winCmd}
                      </code>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(winCmd);
                          } catch {
                            // ignore
                          }
                          setCopiedOs('windows');
                          window.setTimeout(() => setCopiedOs(null), 2000);
                        }}
                        className="flex items-center gap-1 text-[11px] text-[#CBD5E1] hover:text-white shrink-0"
                      >
                        {copiedOs === 'windows' ? (
                          <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedOs === 'windows' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-[#A4B0C2]">
                      Linux / macOS (Terminal):
                    </div>
                    <div className="flex items-center gap-2 bg-[#0A0D12] border border-[#242B38] rounded-md px-3 py-2">
                      <code className="flex-1 text-xs font-mono text-[#31A8FF] truncate">
                        {linuxCmd}
                      </code>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(linuxCmd);
                          } catch {
                            // ignore
                          }
                          setCopiedOs('linux');
                          window.setTimeout(() => setCopiedOs(null), 2000);
                        }}
                        className="flex items-center gap-1 text-[11px] text-[#CBD5E1] hover:text-white shrink-0"
                      >
                        {copiedOs === 'linux' ? (
                          <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedOs === 'linux' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <ol className="space-y-2 text-xs text-[#94A3B8] list-decimal list-inside px-1">
                <li>
                  Download <span className="font-mono text-[#E8ECF2]">lumina-ps-bridge.mjs</span>{' '}
                  (pre-wired to this exact project ID:{' '}
                  <span className="font-mono text-[#E5A93C]">{project.id}</span>).
                </li>
                <li>
                  Run the Windows or Linux command above (Node.js 18+ required). On Windows it
                  auto-detects Adobe Photoshop; on Linux it opens with your default PSD app, GIMP,
                  Krita, or a custom <span className="font-mono text-[#E8ECF2]">PHOTOSHOP_PATH</span>.
                </li>
                <li>
                  Click <span className="text-[#E8ECF2] font-medium">Send to Photoshop</span> on any
                  photo or spread — edit layers manually and press Ctrl+S to watch Lumina Atelier
                  update automatically.
                </li>
              </ol>
            </div>
          )}

          {statusMsg && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-md bg-[#0E1E2C] border border-[#224B6B] text-xs text-[#93C5FD]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#31A8FF]" />
              <span>{statusMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#232833] bg-[#0F1217] flex items-center justify-between text-[11px] text-[#8A95A5]">
          <span className="font-mono tabular-nums">
            Format: 300 DPI Multi-Layer Adobe .PSD (ag-psd)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-[#202634] hover:bg-[#2A3244] text-xs font-semibold text-[#E8ECF2]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const comma = str.indexOf(',');
      resolve(comma >= 0 ? str.slice(comma + 1) : str);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 2400, height: img.naturalHeight || 1600 });
    img.onerror = () => resolve({ width: 2400, height: 1600 });
    img.src = dataUrl;
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
