import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Link2,
  MessageSquare,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AlbumSpread,
  PhotoAsset,
  PhotoElement,
  ProofComment,
} from '../types/studio';
import { calculateEffectiveDpi } from '../engine/albumEngine';
import { MiniSpreadThumb } from './TimelineStrip';

interface StoryboardViewProps {
  spreads: AlbumSpread[];
  photos: PhotoAsset[];
  spreadWidthInches: number;
  spreadHeightInches: number;
  onEditSpread: (spreadId: string) => void;
  onDuplicateSpread: (spreadId: string) => void;
  onDeleteSpread: (spreadId: string) => void;
  onAddSpread: () => void;
}

export const StoryboardView: React.FC<StoryboardViewProps> = ({
  spreads,
  photos,
  spreadWidthInches,
  spreadHeightInches,
  onEditSpread,
  onDuplicateSpread,
  onDeleteSpread,
  onAddSpread,
}) => {
  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of photos) m.set(p.id, p);
    return m;
  }, [photos]);

  const totalLowDpi = useMemo(() => {
    let count = 0;
    for (const sp of spreads) {
      for (const el of sp.elements) {
        if (el.type === 'photo' && el.photoId) {
          const dpi = calculateEffectiveDpi(
            el,
            photosMap.get(el.photoId),
            spreadWidthInches,
            spreadHeightInches
          );
          if (dpi.status !== 'optimal') count++;
        }
      }
    }
    return count;
  }, [spreads, photosMap, spreadWidthInches, spreadHeightInches]);

  return (
    <div className="flex-1 bg-[#0B0D10] overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#232833]">
          <div>
            <h1 className="text-lg font-semibold text-[#E8ECF2]">
              Full Album Storyboard Overview
            </h1>
            <p className="text-xs text-[#8A95A5] mt-1 font-mono tabular-nums">
              {spreads.length} spreads ({spreads.length * 2} pages) · {spreadWidthInches}&quot; ×{' '}
              {spreadHeightInches}&quot; ·{' '}
              {totalLowDpi === 0 ? 'All images pass 300 DPI print safety' : `${totalLowDpi} low-DPI warning(s)`}
            </p>
          </div>
          <button
            type="button"
            onClick={onAddSpread}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Blank Spread</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {spreads.map((spread, idx) => {
            const photoSlots = spread.elements.filter(
              (e): e is PhotoElement => e.type === 'photo'
            );
            const lowDpiCount = photoSlots.filter((el) => {
              if (!el.photoId) return false;
              return (
                calculateEffectiveDpi(
                  el,
                  photosMap.get(el.photoId),
                  spreadWidthInches,
                  spreadHeightInches
                ).status !== 'optimal'
              );
            }).length;

            return (
              <article
                key={spread.id}
                className="rounded-lg bg-[#13171F] border border-[#242B38] overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onEditSpread(spread.id)}
                  className="relative w-full aspect-[2/1] bg-[#0D1015] overflow-hidden group focus:outline-none"
                >
                  <MiniSpreadThumb spread={spread} photosMap={photosMap} />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 px-3 py-1.5 rounded bg-[#0B0D10]/90 text-xs font-medium text-[#E8ECF2] flex items-center gap-1.5 transition-opacity">
                      <Edit3 className="w-3.5 h-3.5 text-[#E5A93C]" />
                      Edit Spread
                    </span>
                  </div>
                </button>

                <div className="p-3 flex items-center justify-between gap-2 border-t border-[#1F2532]">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E8ECF2] truncate">
                      {spread.title}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#7A8599] mt-0.5 flex items-center gap-2">
                      <span>
                        Pages {idx * 2 + 1}–{idx * 2 + 2}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{photoSlots.length} photos</span>
                      {lowDpiCount > 0 ? (
                        <span className="text-[#F59E0B] flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" /> Low DPI
                        </span>
                      ) : (
                        <span className="text-[#22C55E]">Print OK</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateSpread(spread.id)}
                      aria-label={`Duplicate ${spread.title}`}
                      className="p-1.5 rounded hover:bg-[#202634] text-[#8A95A5] hover:text-[#E8ECF2]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {spreads.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSpread(spread.id)}
                        aria-label={`Delete ${spread.title}`}
                        className="p-1.5 rounded hover:bg-[#2C1B1E] text-[#8A95A5] hover:text-[#EF4444]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface ProofingViewProps {
  projectName: string;
  clientName: string;
  spreads: AlbumSpread[];
  photos: PhotoAsset[];
  comments: ProofComment[];
  proofLink: string | null;
  onGenerateProofLink: () => Promise<void>;
  onAddComment: (
    spreadId: string,
    author: string,
    text: string,
    status: ProofComment['status']
  ) => void;
}

export const ClientProofingView: React.FC<ProofingViewProps> = ({
  projectName,
  clientName,
  spreads,
  photos,
  comments,
  proofLink,
  onGenerateProofLink,
  onAddComment,
}) => {
  const [selectedSpreadId, setSelectedSpreadId] = useState(spreads[0]?.id ?? '');
  const [authorName, setAuthorName] = useState(clientName);
  const [commentText, setCommentText] = useState('');
  const [commentStatus, setCommentStatus] = useState<ProofComment['status']>('comment');
  const [copied, setCopied] = useState(false);

  const photosMap = useMemo(() => {
    const m = new Map<string, PhotoAsset>();
    for (const p of photos) m.set(p.id, p);
    return m;
  }, [photos]);

  const activeSpread = spreads.find((s) => s.id === selectedSpreadId) ?? spreads[0];
  const spreadComments = comments.filter((c) => c.spreadId === activeSpread?.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || !activeSpread) return;
    onAddComment(
      activeSpread.id,
      authorName.trim() || 'Client Reviewer',
      commentText.trim(),
      commentStatus
    );
    setCommentText('');
  };

  const handleCopy = async () => {
    if (!proofLink) return;
    try {
      await navigator.clipboard.writeText(proofLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
    }
  };

  return (
    <div className="flex-1 bg-[#0B0D10] overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Proofing Header & Shareable Link */}
        <div className="p-4 rounded-lg bg-[#13171F] border border-[#242B38] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-[#E8ECF2]">
              Online Client Proofing Portal — {projectName}
            </h1>
            <p className="text-xs text-[#8A95A5] mt-0.5">
              Share a live review link so clients can approve spreads or request retouching before
              300 DPI print production.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {proofLink ? (
              <div className="flex items-center gap-2 bg-[#0C0F14] border border-[#2B3343] rounded-md px-3 py-1.5">
                <span className="text-xs font-mono text-[#CBD5E1] max-w-[260px] truncate">
                  {proofLink}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex items-center gap-1 text-xs font-semibold text-[#E5A93C] hover:text-[#F0BE62] whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void onGenerateProofLink()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Generate Shareable Proof Link</span>
              </button>
            )}
          </div>
        </div>

        {/* Spread Proofing Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Selected Spread Preview + Selector Strip */}
          <div className="lg:col-span-8 space-y-4">
            {activeSpread && (
              <div className="rounded-lg bg-[#13171F] border border-[#242B38] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#E8ECF2]">{activeSpread.title}</span>
                  <span className="font-mono tabular-nums text-[#8A95A5]">
                    Spread {spreads.indexOf(activeSpread) + 1} of {spreads.length}
                  </span>
                </div>
                <div className="w-full aspect-[2/1] rounded overflow-hidden ring-1 ring-[#2B3242]">
                  <MiniSpreadThumb spread={activeSpread} photosMap={photosMap} />
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {spreads.map((sp, i) => {
                const isSelected = sp.id === activeSpread?.id;
                const spComments = comments.filter((c) => c.spreadId === sp.id);
                const isApproved = spComments.some((c) => c.status === 'approved');
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setSelectedSpreadId(sp.id)}
                    className={`p-1.5 rounded-md border text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1C2230] border-[#E5A93C]'
                        : 'bg-[#13171F] border-[#232936] hover:border-[#364054]'
                    }`}
                  >
                    <div className="w-full aspect-[2/1] rounded-[2px] overflow-hidden mb-1">
                      <MiniSpreadThumb spread={sp} photosMap={photosMap} />
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className="text-[#CBD5E1]">Spread {i + 1}</span>
                      {isApproved ? (
                        <CheckCircle2 className="w-3 h-3 text-[#22C55E]" />
                      ) : spComments.length > 0 ? (
                        <span className="text-[#E5A93C]">{spComments.length} notes</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Client Comments & Approval Form */}
          <div className="lg:col-span-4 rounded-lg bg-[#13171F] border border-[#242B38] p-4 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-[#232833]">
              <MessageSquare className="w-4 h-4 text-[#E5A93C]" />
              <h2 className="text-xs font-semibold text-[#E8ECF2]">
                Spread Review Notes ({spreadComments.length})
              </h2>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {spreadComments.length === 0 ? (
                <p className="text-xs text-[#6E7A8E] py-4 text-center">
                  No client notes on this spread yet.
                </p>
              ) : (
                spreadComments.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-md bg-[#0E1117] border border-[#212733] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#E8ECF2]">{c.author}</span>
                      <span
                        className={`font-medium ${
                          c.status === 'approved'
                            ? 'text-[#22C55E]'
                            : c.status === 'revision-requested'
                              ? 'text-[#F59E0B]'
                              : 'text-[#94A3B8]'
                        }`}
                      >
                        {c.status === 'approved'
                          ? 'Approved'
                          : c.status === 'revision-requested'
                            ? 'Revision'
                            : 'Note'}
                      </span>
                    </div>
                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{c.text}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-2.5 pt-2 border-t border-[#232833]">
              <div>
                <label htmlFor="proof-author" className="text-[11px] text-[#8A95A5] block mb-1">
                  Reviewer Name
                </label>
                <input
                  id="proof-author"
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  className="w-full bg-[#0C0F14] border border-[#252C39] rounded px-2.5 py-1.5 text-xs text-[#E8ECF2] focus:outline-none focus:border-[#E5A93C]"
                />
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['comment', 'Note'],
                    ['approved', 'Approve'],
                    ['revision-requested', 'Revision'],
                  ] as Array<[ProofComment['status'], string]>
                ).map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCommentStatus(st)}
                    className={`py-1.5 text-[11px] font-medium rounded border transition-colors ${
                      commentStatus === st
                        ? 'bg-[#212836] border-[#E5A93C] text-[#E5A93C]'
                        : 'bg-[#0E1117] border-[#232936] text-[#8A95A5]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                aria-label="Proofing feedback comment"
                placeholder="Write layout feedback or print sign-off note..."
                className="w-full bg-[#0C0F14] border border-[#252C39] rounded px-2.5 py-2 text-xs text-[#E8ECF2] placeholder:text-[#5B6578] focus:outline-none focus:border-[#E5A93C]"
              />
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#E5A93C] hover:bg-[#EEB854] text-[#0B0D10] text-xs font-semibold transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Post Proofing Review</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
