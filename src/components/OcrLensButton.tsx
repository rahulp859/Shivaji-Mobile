import React, { useRef, useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import { scanBoxImageForModels, BoxOcrResult } from '../utils/boxOcr';

interface OcrLensButtonProps {
  onResult: (result: BoxOcrResult) => void;
  onError?: (message: string) => void;
  label?: string;
  compact?: boolean;
  title?: string;
  className?: string;
}

/**
 * Offline OCR Lens Button (📷)
 * Triggers mobile rear camera / image picker via <input type="file" accept="image/*" capture="environment" />
 * and extracts phone model names from tempered glass or display folder boxes 100% offline.
 */
export const OcrLensButton: React.FC<OcrLensButtonProps> = ({
  onResult,
  onError,
  label = 'Scan Box',
  compact = false,
  title = 'Scan Tempered Glass or Folder Box with Camera (Offline OCR Lens)',
  className = ''
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset immediately so the same or next photo can be scanned again without reload
    e.target.value = '';
    if (!file) return;

    setScanning(true);
    setProgressPct(5);
    try {
      const result = await scanBoxImageForModels(file, (pct) => {
        setProgressPct(pct);
      });
      onResult(result);
    } catch (err: any) {
      const msg =
        err?.message ||
        'Could not read text from the box image. Try taking a clearer photo with good lighting.';
      onError?.(msg);
    } finally {
      setScanning(false);
      setProgressPct(0);
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={scanning}
        title={title}
        aria-label={title}
        className={
          className ||
          (compact
            ? 'flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold transition-all active:scale-95 disabled:opacity-60 cursor-pointer shrink-0 whitespace-nowrap'
            : 'flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-wider transition-all active:scale-95 disabled:opacity-60 cursor-pointer shrink-0 whitespace-nowrap')
        }
      >
        {scanning ? (
          <>
            <Loader2 size={compact ? 14 : 12} className="animate-spin shrink-0 text-cyan-300" />
            <span className="tabular-nums">{progressPct > 0 ? `${progressPct}%` : 'OCR...'}</span>
          </>
        ) : (
          <>
            <Camera size={compact ? 15 : 13} className="shrink-0" />
            <span className={compact ? 'hidden sm:inline' : ''}>{label}</span>
          </>
        )}
      </button>
    </>
  );
};
