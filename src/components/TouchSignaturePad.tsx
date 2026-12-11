import React, { useRef, useEffect, useState, useCallback } from 'react';
import { RotateCcw, CheckCircle2, PenTool } from 'lucide-react';

interface TouchSignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  label?: string;
  required?: boolean;
  height?: number;
}

/**
 * Smooth, high-DPI HTML5 Canvas touch & mouse signature pad.
 * Exports a transparent PNG data URL so signatures render crisply on white legal slips.
 */
export const TouchSignaturePad: React.FC<TouchSignaturePadProps> = ({
  value,
  onChange,
  label = 'Customer / Dealer Touch Signature',
  required = false,
  height = 148
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const hasInkRef = useRef(Boolean(value));
  const [hasInk, setHasInk] = useState(Boolean(value));

  const setupCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(220, Math.floor(rect.width));
    const cssHeight = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    const targetW = Math.round(cssWidth * dpr);
    const targetH = Math.round(cssHeight * dpr);
    if (canvas.width === targetW && canvas.height === targetH) return;

    // Preserve existing strokes if resized
    const existingDataUrl = hasInkRef.current ? canvas.toDataURL('image/png') : value;

    canvas.width = targetW;
    canvas.height = targetH;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.6;

    if (existingDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, cssWidth, cssHeight);
        ctx.drawImage(img, 0, 0, cssWidth, cssHeight);
      };
      img.src = existingDataUrl;
    }
  }, [height, value]);

  useEffect(() => {
    setupCanvasSize();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setupCanvasSize());
    ro.observe(container);
    return () => ro.disconnect();
  }, [setupCanvasSize]);

  // Prevent mobile browsers / Android WebViews from scrolling or pulling-to-refresh while signing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preventScroll = (ev: TouchEvent) => {
      if (ev.cancelable) ev.preventDefault();
    };
    canvas.addEventListener('touchstart', preventScroll, { passive: false });
    canvas.addEventListener('touchmove', preventScroll, { passive: false });
    return () => {
      canvas.removeEventListener('touchstart', preventScroll);
      canvas.removeEventListener('touchmove', preventScroll);
      // Release GPU backing buffer on unmount
      canvas.width = 0;
      canvas.height = 0;
    };
  }, []);

  // Sync external clear (e.g. form reset)
  useEffect(() => {
    if (!value && hasInkRef.current) {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.restore();
        }
      }
      hasInkRef.current = false;
      setHasInk(false);
    } else if (value && !hasInkRef.current) {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 3);
          const cssW = canvas.width / dpr;
          const cssH = canvas.height / dpr;
          const img = new Image();
          img.onload = () => {
            ctx.clearRect(0, 0, cssW, cssH);
            ctx.drawImage(img, 0, 0, cssW, cssH);
          };
          img.src = value;
        }
      }
      hasInkRef.current = true;
      setHasInk(true);
    }
  }, [value]);

  const getRelativePoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }

    const pt = getRelativePoint(e);
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    ctx.strokeStyle = '#0F172A';
    ctx.fillStyle = '#0F172A';
    ctx.lineWidth = e.pointerType === 'pen' ? 2.4 : 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Draw dot for quick taps
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
    ctx.fill();

    if (!hasInkRef.current) {
      hasInkRef.current = true;
      setHasInk(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || !lastPointRef.current) return;

    const pt = getRelativePoint(e);
    const prev = lastPointRef.current;
    const midX = (prev.x + pt.x) / 2;
    const midY = (prev.y + pt.y) / 2;

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    isDrawingRef.current = false;
    lastPointRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (hasInkRef.current) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
    }
    hasInkRef.current = false;
    setHasInk(false);
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-mono text-slate-800 dark:text-slate-200 font-bold flex items-center gap-1.5">
          <PenTool size={13} className="text-teal-600 dark:text-teal-400 shrink-0" />
          <span>
            {label} {required ? '*' : ''}
          </span>
        </label>
        <div className="flex items-center gap-2">
          {hasInk && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 size={11} />
              Signed
            </span>
          )}
          <button
            type="button"
            onClick={handleClear}
            disabled={!hasInk}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#090D16] hover:bg-rose-50 dark:hover:bg-rose-500/15 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 text-[10px] font-mono font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw size={11} />
            <span>Clear Sign</span>
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative w-full rounded-xl overflow-hidden border-2 border-dashed border-slate-300 dark:border-slate-600 bg-white shadow-inner select-none touch-none overscroll-none"
        style={{ height: `${height}px`, touchAction: 'none' }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full h-full cursor-crosshair touch-none overscroll-none"
          style={{ touchAction: 'none' }}
        />

        {/* Subtle signature baseline */}
        <div className="pointer-events-none absolute left-4 right-4 bottom-6 border-b border-slate-200" />

        {!hasInk && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
            <span className="text-xs font-semibold text-slate-400">
              Sign on screen with finger or mouse
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5">
              यहाँ उंगली से हस्ताक्षर करें
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
