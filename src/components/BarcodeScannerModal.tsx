import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X, ScanBarcode, Camera, Flashlight, Keyboard, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (code: string) => void;
  title?: string;
  helperText?: string;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
}

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 200);
  } catch {
    // Ignore audio restrictions
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
  title = 'Scan Barcode / QR / IMEI',
  helperText = 'Point rear camera at box barcode, or use a USB/Bluetooth scanner below.'
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const detectedRef = useRef(false);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'unsupported' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [lastDetected, setLastDetected] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore
      }
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useModalBackHandler(
    isOpen,
    () => {
      stopCamera();
      onClose();
    },
    'barcode-scanner'
  );

  const handleCodeConfirmed = useCallback(
    (rawCode: string) => {
      const cleaned = rawCode.trim();
      if (!cleaned || detectedRef.current) return;
      detectedRef.current = true;
      setLastDetected(cleaned);
      playBeep();
      stopCamera();
      window.setTimeout(() => {
        onScanSuccess(cleaned);
        onClose();
      }, 180);
    },
    [onClose, onScanSuccess, stopCamera]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      detectedRef.current = false;
      setLastDetected(null);
      setManualCode('');
      setCameraStatus('idle');
      setStatusMessage('');
      return;
    }

    let cancelled = false;
    detectedRef.current = false;
    setLastDetected(null);
    setManualCode('');

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        stopCamera();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', stopCamera);

    const startScanner = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (cancelled) return;
        setCameraStatus('unsupported');
        setStatusMessage('Camera API unavailable in this browser. Use USB/Bluetooth scanner or enter code below.');
        window.setTimeout(() => manualInputRef.current?.focus(), 100);
        return;
      }

      setCameraStatus('starting');
      setStatusMessage('Opening rear camera...');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });

        // Defeat async race: if modal closed while awaiting getUserMedia, stop tracks immediately
        if (cancelled) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore
            }
          });
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (cancelled) {
          stopCamera();
          return;
        }

        // Check torch capability on mobile rear camera
        const [videoTrack] = stream.getVideoTracks();
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          if (caps && caps.torch) {
            setTorchSupported(true);
          }
        }

        const DetectorCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;

        if (!DetectorCtor) {
          setCameraStatus('unsupported');
          setStatusMessage(
            'Live camera preview is active, but automatic BarcodeDetector is only built into Chrome/Edge/Android WebView. Scan with a USB/Bluetooth gun or type the code below.'
          );
          window.setTimeout(() => manualInputRef.current?.focus(), 120);
          return;
        }

        const detector = new DetectorCtor({
          formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code', 'itf', 'codabar']
        });

        setCameraStatus('active');
        setStatusMessage('Align barcode or IMEI inside the frame');

        scanTimerRef.current = window.setInterval(async () => {
          if (cancelled || detectedRef.current || !videoRef.current) return;
          if (videoRef.current.readyState < 2) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (!cancelled && barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              handleCodeConfirmed(barcodes[0].rawValue);
            }
          } catch {
            // Frame decode skipped; keep scanning
          }
        }, 220);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Camera permission denied';
        setCameraStatus('error');
        setStatusMessage(`Camera could not start (${msg}). Use USB/Bluetooth barcode scanner or enter manually below.`);
        window.setTimeout(() => manualInputRef.current?.focus(), 120);
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', stopCamera);
      stopCamera();
    };
  }, [isOpen, handleCodeConfirmed, stopCamera]);

  const toggleTorch = async () => {
    const stream = streamRef.current;
    if (!stream) return;
    const [track] = stream.getVideoTracks();
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet]
      });
      setTorchOn(next);
    } catch {
      // Torch toggle not supported on this lens
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleCodeConfirmed(manualCode);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2.5 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <ScanBarcode size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">{title}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{helperText}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close scanner"
          >
            <X size={18} />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="p-4 space-y-3.5">
          <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`w-full h-full object-cover ${
                cameraStatus === 'active' || cameraStatus === 'unsupported' ? 'opacity-100' : 'opacity-25'
              }`}
            />

            {/* Reticle overlay */}
            {cameraStatus === 'active' && !lastDetected && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[78%] h-[44%] rounded-lg border-2 border-[#2DD4BF]/85 shadow-[0_0_0_9999px_rgba(15,17,23,0.45)] relative">
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-[1.5px] bg-rose-500/90" />
                </div>
              </div>
            )}

            {/* Torch Toggle */}
            {torchSupported && cameraStatus === 'active' && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`absolute top-2.5 right-2.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  torchOn
                    ? 'bg-amber-400 text-[#0F1117] border-amber-300'
                    : 'bg-slate-50/95 dark:bg-[#090D16]/90 text-slate-800 dark:text-slate-100 border-white/15 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Flashlight size={13} />
                <span>{torchOn ? 'Flash On' : 'Flash'}</span>
              </button>
            )}

            {/* Detected Confirmation Overlay */}
            {lastDetected && (
              <div className="absolute inset-0 bg-slate-50/95 dark:bg-[#090D16]/90 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <CheckCircle2 size={36} className="text-emerald-700 dark:text-emerald-400" />
                <div className="text-xs text-slate-700 dark:text-slate-300">Barcode Captured</div>
                <div className="font-mono text-base font-bold text-slate-900 dark:text-white tracking-wider break-all">
                  {lastDetected}
                </div>
              </div>
            )}

            {/* Error / Starting state */}
            {(cameraStatus === 'starting' || cameraStatus === 'error') && !lastDetected && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center">
                {cameraStatus === 'starting' ? (
                  <Camera size={28} className="text-blue-600 dark:text-blue-400" />
                ) : (
                  <AlertTriangle size={28} className="text-amber-700 dark:text-amber-400" />
                )}
                <p className="text-xs text-slate-700 dark:text-slate-300 max-w-xs">{statusMessage}</p>
              </div>
            )}
          </div>

          {/* Status note */}
          {statusMessage && (cameraStatus === 'active' || cameraStatus === 'unsupported') && (
            <div
              className={`text-[11px] px-3 py-2 rounded-lg border ${
                cameraStatus === 'active'
                  ? 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  : 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35 text-amber-200'
              }`}
            >
              {statusMessage}
            </div>
          )}

          {/* USB / Bluetooth Gun & Manual Fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              <Keyboard size={13} className="text-blue-600 dark:text-blue-400" />
              <span>USB / Bluetooth Scanner or Manual Barcode / IMEI</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={manualInputRef}
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Scan with gun or type code & press Enter..."
                className="flex-1 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="px-3.5 py-2 rounded-lg bg-[#5B8DEF] hover:bg-[#4c7ee0] disabled:opacity-40 text-[#0F1117] font-bold text-xs transition-colors cursor-pointer shrink-0"
              >
                Use Code
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
