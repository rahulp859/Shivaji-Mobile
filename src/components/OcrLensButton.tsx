import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Loader2,
  RotateCw,
  Sparkles,
  WifiOff,
  X,
  AlertCircle,
  ScanText,
  RefreshCw
} from 'lucide-react';
import {
  BoxOcrResult,
  BoxOcrUnreadableError,
  GeminiOcrUnavailableError,
  UNREADABLE_OCR_MESSAGE,
  createBoxPreviewDataUrl,
  scanBoxWithGeminiVision,
  scanBoxWithOfflineOcr
} from '../utils/boxOcr';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface OcrLensButtonProps {
  onResult: (result: BoxOcrResult) => void;
  onError?: (message: string) => void;
  label?: string;
  compact?: boolean;
  title?: string;
  className?: string;
}

/**
 * Smart Box / OCR Lens Button (📷)
 * - Online: Uses Gemini Vision (`gemini-2.5-flash`) directly as primary scanner
 *   (handles 90°/180°/270° rotated, vertical, and dark holographic labels).
 * - Offline (or if AI Vision is unreachable / needs manual rotation): Opens a
 *   quick preview thumbnail modal with a manual "Rotate 90°" button and
 *   high-contrast grayscale offline Tesseract.js fallback.
 * - Never dumps raw gibberish into inputs: shows a clean retry/rotate alert instead.
 */
export const OcrLensButton: React.FC<OcrLensButtonProps> = ({
  onResult,
  onError,
  label = 'Scan Box',
  compact = false,
  title = 'Scan Tempered Glass or Folder Box with Camera (AI Vision + Offline OCR)',
  className = ''
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');

  // Preview & Rotate 90° modal state (shown offline, or when rotation / fallback is needed)
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isOfflineMode, setIsOfflineMode] = useState(false);

  // Re-render rotated preview thumbnail whenever file or rotationDeg changes
  useEffect(() => {
    if (!pendingFile) {
      setPreviewUrl('');
      return;
    }
    let cancelled = false;
    createBoxPreviewDataUrl(pendingFile, rotationDeg)
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [pendingFile, rotationDeg]);

  const closePreviewModal = () => {
    if (scanning) return;
    setPendingFile(null);
    setRotationDeg(0);
    setPreviewUrl('');
    setModalNotice(null);
    setModalError(null);
    setIsOfflineMode(false);
  };

  useModalBackHandler(Boolean(pendingFile), closePreviewModal, 'ocr-box-preview');

  const openPreviewForFile = (
    file: File,
    options: { offline: boolean; notice?: string | null; error?: string | null }
  ) => {
    setPendingFile(file);
    setRotationDeg(0);
    setIsOfflineMode(options.offline);
    setModalNotice(options.notice ?? null);
    setModalError(options.error ?? null);
  };

  const runGeminiScan = async (file: File, rot: number, openedFromModal: boolean) => {
    setScanning(true);
    setProgressPct(10);
    setStatusLabel('AI Vision...');
    setModalError(null);
    try {
      const result = await scanBoxWithGeminiVision(file, rot, (pct, msg) => {
        setProgressPct(pct);
        setStatusLabel(msg);
      });
      setPendingFile(null);
      setRotationDeg(0);
      setPreviewUrl('');
      setModalNotice(null);
      setModalError(null);
      onResult(result);
    } catch (err: any) {
      if (err instanceof BoxOcrUnreadableError) {
        // Never dump gibberish — let user rotate 90° or retake cleanly
        if (openedFromModal) {
          setModalError(UNREADABLE_OCR_MESSAGE);
        } else {
          openPreviewForFile(file, {
            offline: false,
            error: UNREADABLE_OCR_MESSAGE
          });
        }
        onError?.(UNREADABLE_OCR_MESSAGE);
      } else if (err instanceof GeminiOcrUnavailableError) {
        // AI Vision unreachable (offline, slow network, or no server key) -> open Rotate 90° offline fallback preview
        openPreviewForFile(file, {
          offline: true,
          notice:
            'Using Offline OCR fallback — rotate the label upright (90°) for crisp accuracy, then tap Scan Offline.'
        });
      } else {
        openPreviewForFile(file, {
          offline: true,
          error: UNREADABLE_OCR_MESSAGE
        });
        onError?.(UNREADABLE_OCR_MESSAGE);
      }
    } finally {
      setScanning(false);
      setProgressPct(0);
      setStatusLabel('');
    }
  };

  const runOfflineScan = async (file: File, rot: number) => {
    setScanning(true);
    setProgressPct(8);
    setStatusLabel('Offline OCR...');
    setModalError(null);
    try {
      const result = await scanBoxWithOfflineOcr(file, rot, (pct, msg) => {
        setProgressPct(pct);
        setStatusLabel(msg);
      });
      setPendingFile(null);
      setRotationDeg(0);
      setPreviewUrl('');
      setModalNotice(null);
      setModalError(null);
      onResult(result);
    } catch (err: any) {
      const message =
        err instanceof BoxOcrUnreadableError ? err.message : UNREADABLE_OCR_MESSAGE;
      setModalError(message);
      onError?.(message);
    } finally {
      setScanning(false);
      setProgressPct(0);
      setStatusLabel('');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (!online) {
      // Offline: immediately show quick preview thumbnail + Rotate 90° before running tesseract.js
      openPreviewForFile(file, {
        offline: true,
        notice: 'Offline mode detected. Rotate the box label upright before scanning.'
      });
      return;
    }

    // Online: use Gemini Vision (`gemini-2.5-flash`) directly as Primary Scanner
    await runGeminiScan(file, 0, false);
  };

  const handleRotate90 = () => {
    if (scanning) return;
    setRotationDeg((prev) => (prev + 90) % 360);
    setModalError(null);
  };

  const handleRetake = () => {
    if (scanning) return;
    fileInputRef.current?.click();
  };

  const isOnlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  const previewModal =
    pendingFile && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Scan Box Preview and Orientation"
          >
            <div
              className="w-full max-w-md rounded-3xl border overflow-hidden shadow-2xl"
              style={{
                backgroundColor: 'var(--theme-card)',
                borderColor: 'var(--theme-border)'
              }}
            >
              {/* Modal Header */}
              <div
                className="flex items-center justify-between px-5 py-4 border-b"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'var(--theme-accent-soft)',
                      color: 'var(--theme-accent)'
                    }}
                  >
                    {isOfflineMode ? <WifiOff size={15} /> : <Sparkles size={15} />}
                  </span>
                  <div className="min-w-0">
                    <h3
                      className="text-sm font-bold truncate"
                      style={{ color: 'var(--theme-text)' }}
                    >
                      {isOfflineMode ? 'Offline Box OCR Preview' : 'Align Box Label'}
                    </h3>
                    <p
                      className="text-[11px] truncate"
                      style={{ color: 'var(--theme-text-muted)' }}
                    >
                      Make sure model text reads left-to-right upright
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  disabled={scanning}
                  className="w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    color: 'var(--theme-text-muted)'
                  }}
                  aria-label="Close scanner preview"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4">
                {/* Preview Thumbnail */}
                <div
                  className="relative w-full h-60 rounded-2xl border overflow-hidden flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)'
                  }}
                >
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Captured box label preview"
                      className="max-w-full max-h-full object-contain select-none"
                    />
                  ) : (
                    <Loader2
                      size={24}
                      className="animate-spin"
                      style={{ color: 'var(--theme-text-muted)' }}
                    />
                  )}

                  {/* Orientation Badge */}
                  <span
                    className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold tabular-nums border"
                    style={{
                      backgroundColor: 'var(--theme-canvas-glass)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)'
                    }}
                  >
                    {rotationDeg}°
                  </span>

                  {/* Quick Floating Rotate 90° Button */}
                  <button
                    type="button"
                    onClick={handleRotate90}
                    disabled={scanning}
                    className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shadow-lg border transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--theme-card)',
                      borderColor: 'var(--theme-accent-border)',
                      color: 'var(--theme-accent)'
                    }}
                  >
                    <RotateCw size={14} />
                    <span>Rotate 90°</span>
                  </button>
                </div>

                {/* Info Notice */}
                {modalNotice && !modalError && (
                  <div
                    className="px-3.5 py-2.5 rounded-2xl border text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--theme-accent-soft)',
                      borderColor: 'var(--theme-accent-border)',
                      color: 'var(--theme-text-secondary)'
                    }}
                  >
                    {modalNotice}
                  </div>
                )}

                {/* Clean Error Alert (Never dumps gibberish) */}
                {modalError && (
                  <div
                    className="flex items-start gap-2.5 px-3.5 py-3 rounded-2xl border text-xs font-medium leading-relaxed"
                    style={{
                      backgroundColor: 'var(--theme-negative-soft)',
                      borderColor: 'var(--theme-negative-border)',
                      color: 'var(--theme-negative)'
                    }}
                  >
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                    <span>{modalError}</span>
                  </div>
                )}

                {/* Progress Bar while scanning */}
                {scanning && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium">
                      <span style={{ color: 'var(--theme-text-secondary)' }}>
                        {statusLabel || 'Scanning box...'}
                      </span>
                      <span className="font-mono tabular-nums" style={{ color: 'var(--theme-accent)' }}>
                        {progressPct}%
                      </span>
                    </div>
                    <div
                      className="w-full h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--theme-input)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${Math.max(8, progressPct)}%`,
                          backgroundColor: 'var(--theme-accent)'
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleRotate90}
                    disabled={scanning}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-semibold border transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)'
                    }}
                  >
                    <RotateCw size={14} />
                    <span>Rotate 90°</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRetake}
                    disabled={scanning}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-semibold border transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text-secondary)'
                    }}
                  >
                    <RefreshCw size={14} />
                    <span>Retake</span>
                  </button>

                  {isOnlineNow && !isOfflineMode ? (
                    <button
                      type="button"
                      onClick={() => runGeminiScan(pendingFile, rotationDeg, true)}
                      disabled={scanning}
                      className="theme-accent-btn flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      {scanning ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Sparkles size={14} />
                      )}
                      <span>{scanning ? 'Scanning...' : 'Scan with AI'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => runOfflineScan(pendingFile, rotationDeg)}
                      disabled={scanning}
                      className="theme-accent-btn flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      {scanning ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <ScanText size={14} />
                      )}
                      <span>{scanning ? 'Reading...' : 'Scan Offline'}</span>
                    </button>
                  )}
                </div>

                {/* Secondary Offline Fallback link when online AI failed */}
                {!isOfflineMode && (
                  <button
                    type="button"
                    onClick={() => runOfflineScan(pendingFile, rotationDeg)}
                    disabled={scanning}
                    className="w-full text-center text-[11px] font-medium py-1 transition-opacity hover:opacity-100 opacity-75 cursor-pointer disabled:opacity-40"
                    style={{ color: 'var(--theme-text-muted)' }}
                  >
                    Or try Offline Grayscale OCR instead
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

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
            ? 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border text-xs font-semibold transition-all active:scale-95 disabled:opacity-60 cursor-pointer shrink-0 whitespace-nowrap theme-accent-soft'
            : 'flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-all active:scale-95 disabled:opacity-60 cursor-pointer shrink-0 whitespace-nowrap theme-accent-soft')
        }
      >
        {scanning && !pendingFile ? (
          <>
            <Loader2 size={compact ? 14 : 13} className="animate-spin shrink-0" />
            <span className="tabular-nums">
              {progressPct > 0 ? `${progressPct}%` : statusLabel || 'AI OCR...'}
            </span>
          </>
        ) : (
          <>
            <Camera size={compact ? 15 : 13} className="shrink-0" />
            <span className={compact ? 'hidden sm:inline' : ''}>{label}</span>
          </>
        )}
      </button>
      {previewModal}
    </>
  );
};
