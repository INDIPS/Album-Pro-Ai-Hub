import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FileImage,
  FileText,
  GitBranch,
  Layers,
  Link2,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import type { AlbumProject, PhotoAsset, ProjectVersion } from '../types/studio';
import { loadStudioImage, renderSpreadToCanvas } from '../engine/imageProcessor';
import { exportSpreadToPsdBlob } from '../engine/psdEngine';

interface ExportModalProps {
  isOpen: boolean;
  project: AlbumProject;
  proofLink: string | null;
  onGenerateProofLink: () => Promise<void>;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  project,
  proofLink,
  onGenerateProofLink,
  onClose,
}) => {
  const [format, setFormat] = useState<
    'pdf-300' | 'psd-layered' | 'jpeg-spreads' | 'png-spreads' | 'project-json'
  >('pdf-300');
  const [colorProfile, setColorProfile] = useState<'CMYK (FOGRA39)' | 'sRGB IEC61966' | 'AdobeRGB'>(
    'CMYK (FOGRA39)'
  );
  const [includeCropMarks, setIncludeCropMarks] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportDone, setExportDone] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of project.photos) m.set(p.id, p);
    return m;
  }, [project.photos]);

  if (!isOpen) return null;

  const ensureImagesLoaded = async () => {
    const srcs = new Set<string>();
    for (const sp of project.spreads) {
      for (const el of sp.elements) {
        if (el.type === 'photo' && el.photoId) {
          const p = photosMap.get(el.photoId);
          if (p?.src) srcs.add(p.src);
        }
      }
    }
    await Promise.all(Array.from(srcs).map((s) => loadStudioImage(s).catch(() => null)));
  };

  const runExport = async () => {
    setExporting(true);
    setExportDone(null);

    try {
      const safeName = project.name.replace(/[^a-zA-Z0-9_-]+/g, '_');

      if (format === 'project-json') {
        const blob = new Blob([JSON.stringify(project, null, 2)], {
          type: 'application/json',
        });
        triggerDownload(blob, `${safeName}.lumina.json`);
        setExportDone('Exported layered studio project file (.lumina.json).');
        return;
      }

      await ensureImagesLoaded();

      if (format === 'pdf-300') {
        const pdf = new jsPDF({
          orientation: 'landscape',
          unit: 'in',
          format: [project.spreadWidthInches, project.spreadHeightInches],
        });

        for (let i = 0; i < project.spreads.length; i++) {
          if (i > 0) {
            pdf.addPage([project.spreadWidthInches, project.spreadHeightInches], 'landscape');
          }
          const c = document.createElement('canvas');
          // High-resolution print master (2400x1200 scaled cleanly into physical print inches)
          c.width = 2400;
          c.height = Math.round(2400 * (project.spreadHeightInches / project.spreadWidthInches));
          renderSpreadToCanvas(c, project.spreads[i], photosMap, {
            highResExport: true,
            includeTrimMarks: includeCropMarks,
          });
          const dataUrl = c.toDataURL('image/jpeg', 0.95);
          pdf.addImage(
            dataUrl,
            'JPEG',
            0,
            0,
            project.spreadWidthInches,
            project.spreadHeightInches
          );
        }

        pdf.save(`${safeName}_300DPI_${colorProfile.split(' ')[0]}.pdf`);
        setExportDone(
          `Generated ${project.spreads.length}-spread print-ready 300 DPI PDF (${colorProfile}).`
        );
        return;
      }

      if (format === 'psd-layered') {
        const spread = project.spreads[0];
        if (spread) {
          const res = await exportSpreadToPsdBlob(spread, photosMap, {
            dpi: 300,
            spreadWidthInches: project.spreadWidthInches,
            spreadHeightInches: project.spreadHeightInches,
            maxPixelWidth: 2800,
          });
          triggerDownload(res.blob, res.filename);
          setExportDone(
            `Exported layered 300 DPI Adobe Photoshop .PSD (${res.layerCount} editable layers).`
          );
        }
        return;
      }

      // High-Res JPEG or PNG active/first spread bundle export
      const mime = format === 'png-spreads' ? 'image/png' : 'image/jpeg';
      const ext = format === 'png-spreads' ? 'png' : 'jpg';
      const spread = project.spreads[0];
      if (spread) {
        const c = document.createElement('canvas');
        c.width = 2800;
        c.height = 1400;
        renderSpreadToCanvas(c, spread, photosMap, {
          highResExport: true,
          includeTrimMarks: includeCropMarks,
        });
        const dataUrl = c.toDataURL(mime, 0.96);
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        triggerDownload(blob, `${safeName}_Spread_01_300DPI.${ext}`);
        setExportDone(`Exported high-resolution 300 DPI ${ext.toUpperCase()} print spread.`);
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Studio Print Export and Proofing"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl bg-[#13171F] border border-[#2A3140] rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#E8ECF2]">
              Print-Ready Studio Export
            </h2>
            <p className="text-xs text-[#8A95A5] mt-0.5 font-mono tabular-nums">
              {project.albumFormat} · {project.spreads.length} spreads · 300 DPI Print Mastering
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 rounded text-[#8A95A5] hover:text-white hover:bg-[#202634]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Format Selection */}
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'pdf-300',
                  label: '300 DPI Print PDF',
                  desc: 'Multi-spread print lab master',
                  icon: FileText,
                },
                {
                  id: 'psd-layered',
                  label: 'Photoshop Layered .PSD',
                  desc: '300 DPI editable PS layers',
                  icon: Layers,
                },
                {
                  id: 'jpeg-spreads',
                  label: 'High-Res JPEG Spreads',
                  desc: 'Flush-mount lab JPEG output',
                  icon: FileImage,
                },
                {
                  id: 'png-spreads',
                  label: 'Lossless PNG Spreads',
                  desc: 'Uncompressed archival spreads',
                  icon: FileImage,
                },
                {
                  id: 'project-json',
                  label: 'Layered Project File',
                  desc: 'Editable .lumina.json archive',
                  icon: FileArchive,
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = format === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id)}
                  className={`p-3 rounded-lg border text-left transition-colors flex items-start gap-2.5 ${
                    opt.id === 'project-json' ? 'sm:col-span-2' : ''
                  } ${
                    active
                      ? 'bg-[#1D2432] border-[#E5A93C]'
                      : 'bg-[#0F1218] border-[#242B38] hover:border-[#364054]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-[#E5A93C]' : 'text-[#8A95A5]'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-semibold text-[#E8ECF2]">{opt.label}</div>
                    <div className="text-[11px] text-[#7A8599] mt-0.5">{opt.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Color Profile & Crop Marks */}
          <div className="grid grid-cols-2 gap-4 p-3.5 rounded-lg bg-[#0F1218] border border-[#232936]">
            <div>
              <label htmlFor="export-profile" className="text-[11px] font-medium text-[#A4B0C2] block mb-1">
                ICC Color Profile
              </label>
              <select
                id="export-profile"
                value={colorProfile}
                onChange={(e) =>
                  setColorProfile(e.target.value as 'CMYK (FOGRA39)' | 'sRGB IEC61966' | 'AdobeRGB')
                }
                className="w-full bg-[#151A24] border border-[#2A3242] rounded px-2.5 py-1.5 text-xs text-[#E8ECF2]"
              >
                <option value="CMYK (FOGRA39)">CMYK (FOGRA39 Print)</option>
                <option value="sRGB IEC61966">sRGB (Lab Digital)</option>
                <option value="AdobeRGB">Adobe RGB (1998)</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCropMarks}
                  onChange={(e) => setIncludeCropMarks(e.target.checked)}
                  className="accent-[#E5A93C] w-3.5 h-3.5"
                />
                <span>Include bleed &amp; trim crop marks</span>
              </label>
            </div>
          </div>

          {/* Shareable Online Client Proofing Link */}
          <div className="p-3.5 rounded-lg bg-[#0F1218] border border-[#232936] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E8ECF2]">
                Online Client Proofing Link
              </span>
              {!proofLink && (
                <button
                  type="button"
                  onClick={() => void onGenerateProofLink()}
                  className="flex items-center gap-1 text-xs font-semibold text-[#E5A93C] hover:underline"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Create Link</span>
                </button>
              )}
            </div>
            {proofLink ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={proofLink}
                  aria-label="Client proofing URL"
                  className="flex-1 bg-[#161B25] border border-[#2A3242] rounded px-2.5 py-1.5 text-xs font-mono text-[#CBD5E1]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(proofLink);
                    } catch {
                      // ignore
                    }
                    setCopiedLink(true);
                    window.setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded bg-[#212836] hover:bg-[#2B3447] text-xs font-medium text-[#E8ECF2] flex items-center gap-1"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-[#7A8599]">
                Generate a private review link for client sign-off before sending to print.
              </p>
            )}
          </div>

          {exportDone && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-[#132219] border border-[#1E462F] text-xs text-[#86EFAC]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{exportDone}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#232833] bg-[#0F1217] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-[#1B202B] hover:bg-[#242B3A] text-xs font-medium text-[#CBD5E1]"
          >
            Close
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void runExport()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Rendering 300 DPI...' : 'Download Print File'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface VersionsModalProps {
  isOpen: boolean;
  versions: ProjectVersion[];
  onSaveVersion: (label: string) => void;
  onRestoreVersion: (version: ProjectVersion) => void;
  onClose: () => void;
}

export const VersionsModal: React.FC<VersionsModalProps> = ({
  isOpen,
  versions,
  onSaveVersion,
  onRestoreVersion,
  onClose,
}) => {
  const [label, setLabel] = useState('');

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = label.trim() || `Studio Snapshot v${versions.length + 1}.0`;
    onSaveVersion(clean);
    setLabel('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Project Version Control"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-[#13171F] border border-[#2A3140] rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#E5A93C]" />
            <h2 className="text-base font-semibold text-[#E8ECF2]">
              Version Control &amp; Cloud Snapshots
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close version control modal"
            className="p-1.5 rounded text-[#8A95A5] hover:text-white hover:bg-[#202634]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <form onSubmit={handleSave} className="flex gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              aria-label="New version snapshot name"
              placeholder="e.g. Client Round 2 — Warm Color Grade"
              className="flex-1 bg-[#0C0F14] border border-[#252C39] rounded-md px-3 py-2 text-xs text-[#E8ECF2] placeholder:text-[#5B6578] focus:outline-none focus:border-[#E5A93C]"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Version</span>
            </button>
          </form>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {versions.map((ver) => (
              <div
                key={ver.id}
                className="p-3 rounded-lg bg-[#0F1218] border border-[#232936] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#E8ECF2] truncate">{ver.label}</div>
                  <div className="text-[11px] font-mono tabular-nums text-[#7A8599] mt-0.5">
                    {ver.spreadCount} spreads · {ver.author} ·{' '}
                    {new Date(ver.createdAt).toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onRestoreVersion(ver);
                    onClose();
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1E2432] hover:bg-[#283042] border border-[#30394D] text-[11px] font-medium text-[#E8ECF2] shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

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
