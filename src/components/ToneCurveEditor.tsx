import React, { useRef } from 'react';
import type { CurvePoint } from '../types/studio';

interface ToneCurveEditorProps {
  points: CurvePoint[];
  onChange: (nextPoints: CurvePoint[]) => void;
  onReset: () => void;
}

export const ToneCurveEditor: React.FC<ToneCurveEditorProps> = ({
  points,
  onChange,
  onReset,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const size = 160;

  const toSvg = (pt: CurvePoint) => ({
    x: (pt.x / 255) * size,
    y: size - (pt.y / 255) * size,
  });

  const handleDragPoint = (index: number, e: React.PointerEvent) => {
    e.stopPropagation();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();

    const onMove = (ev: PointerEvent) => {
      const normY = Math.max(0, Math.min(1, 1 - (ev.clientY - rect.top) / rect.height));
      const newY = Math.round(normY * 255);
      const next = points.map((p, idx) => (idx === index ? { ...p, y: newY } : p));
      onChange(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const pathData = points
    .map((pt, i) => {
      const p = toSvg(pt);
      return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#CBD5E1]">RGB Tone Curve</span>
        <button
          type="button"
          onClick={onReset}
          className="text-[10px] text-[#8A95A5] hover:text-[#E5A93C] transition-colors"
        >
          Linear Reset
        </button>
      </div>
      <div className="bg-[#0D1015] border border-[#252B37] rounded-md p-2 flex justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size} ${size}`}
          className="w-full max-w-[200px] aspect-square overflow-visible select-none"
        >
          {/* 4x4 darkroom grid */}
          {[0.25, 0.5, 0.75].map((t) => (
            <g key={t}>
              <line
                x1={size * t}
                y1={0}
                x2={size * t}
                y2={size}
                stroke="#1F2532"
                strokeWidth="1"
              />
              <line
                x1={0}
                y1={size * t}
                x2={size}
                y2={size * t}
                stroke="#1F2532"
                strokeWidth="1"
              />
            </g>
          ))}
          {/* Diagonal baseline */}
          <line x1={0} y1={size} x2={size} y2={0} stroke="#2E3646" strokeDasharray="3 3" />

          {/* Active tone curve */}
          <path d={pathData} fill="none" stroke="#E5A93C" strokeWidth="2" />

          {/* Draggable anchor handles */}
          {points.map((pt, idx) => {
            const p = toSvg(pt);
            return (
              <circle
                key={idx}
                cx={p.x}
                cy={p.y}
                r={5}
                fill="#0B0D10"
                stroke="#E5A93C"
                strokeWidth="2"
                className="cursor-ns-resize"
                onPointerDown={(e) => handleDragPoint(idx, e)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
};
