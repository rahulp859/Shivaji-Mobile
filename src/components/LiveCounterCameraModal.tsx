import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, RefreshCw, X, Upload, CheckCircle2 } from 'lucide-react';
import {
  formatCounterDateTime,
  stampDateTimeOnFile,
  stampDateTimeOnLivePhoto
} from '../services/frpLocalAssets';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface LiveCounterCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (stampedJpegDataUrl: string, capturedAtIso: string) => void;
  title?: string;
  stampLabel?: string;
  initialFacingMode?: 'user' | 'environment';
}

export const LiveCounterCameraModal: React.FC<LiveCounterCameraModalProps> = ({
  isOpen,
  onClose,
  onCapture,
  title = 'Capture Live Customer / Dealer Photo',
  stampLabel = 'SHIVAJI MOBILE LIVE',
  initialFacingMode = 'user'
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);
  const isOpenRef = useRef(isOpen);
  const startSeqRef = useRef(0);
  isOpenRef.current = isOpen;

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(initialFacingMode);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [liveTimeLabel, setLiveTimeLabel] = useState(() => formatCounterDateTime());

  const stopStream = useCallback(() => {
    startSeqRef.current += 1;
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
  }, []);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopStream();
      const mySeq = startSeqRef.current;
      setCameraError(null);
      setIsStarting(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsStarting(false);
        setCameraError('Live webcam preview unavailable in this browser. Use Native Camera button below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1080 },
            height: { ideal: 1080 }
          },
          audio: false
        });
        // Defeat async race: if modal closed or camera flipped while awaiting getUserMedia, stop immediately
        if (!isOpenRef.current || startSeqRef.current !== mySeq) {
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
      } catch {
        if (isOpenRef.current && startSeqRef.current === mySeq) {
          setCameraError(
            'Camera permission blocked or no live camera found. Tap "Use Device Camera" below to capture.'
          );
        }
      } finally {
        if (startSeqRef.current === mySeq) {
          setIsStarting(false);
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      return;
    }
    setFacingMode(initialFacingMode);
    startCamera(initialFacingMode);

    const timer = window.setInterval(() => {
      setLiveTimeLabel(formatCounterDateTime());
    }, 1000);

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        stopStream();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', stopStream);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', stopStream);
      stopStream();
    };
  }, [isOpen, initialFacingMode, startCamera, stopStream]);

  useModalBackHandler(
    isOpen,
    () => {
      stopStream();
      onClose();
    },
    'live-counter-camera'
  );

  const handleToggleCamera = () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    startCamera(next);
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera is still initializing. Wait a second or tap "Use Device Camera".');
      return;
    }
    try {
      setIsCapturing(true);
      const now = new Date();
      const stamped = stampDateTimeOnLivePhoto(video, video.videoWidth, video.videoHeight, {
        mirror: facingMode === 'user',
        label: stampLabel,
        maxWidth: 900,
        quality: 0.8,
        timestamp: now
      });
      stopStream();
      onCapture(stamped, now.toISOString());
      onClose();
    } catch {
      setCameraError('Could not capture frame. Please try again or use Device Camera.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleNativeFallbackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setIsCapturing(true);
      setCameraError(null);
      const now = new Date();
      const stamped = await stampDateTimeOnFile(file, stampLabel);
      stopStream();
      onCapture(stamped, now.toISOString());
      onClose();
    } catch {
      setCameraError('Could not process selected photo. Try another image.');
    } finally {
      setIsCapturing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2.5 sm:p-4 bg-black/90 backdrop-blur-md overflow-y-auto">
      <div className="bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 rounded-2xl sm:rounded-3xl w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Camera size={18} className="text-teal-600 dark:text-teal-400 shrink-0" />
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              {title}
            </h4>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleCamera}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
              title="Switch Front / Rear Camera"
            >
              <RefreshCw size={12} />
              <span>Flip</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              aria-label="Close camera"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {/* Live Viewfinder */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-300 dark:border-slate-800 aspect-[4/3] flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />

            {isStarting && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-white text-xs font-medium">
                Starting camera...
              </div>
            )}

            {/* Live Date & Time Stamp Preview Bar */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-950/80 border-t-2 border-orange-500 px-3 py-1.5 text-center">
              <span className="text-[10.5px] font-bold text-white tracking-wide">
                {stampLabel} &bull; {liveTimeLabel}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
            Face clearly inside frame. Current date &amp; time will be permanently stamped on the photo.
          </p>

          {cameraError && (
            <div className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 p-2.5 rounded-xl text-center">
              {cameraError}
            </div>
          )}

          {/* Action Row */}
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onClose();
                }}
                className="flex-1 min-h-[42px] bg-slate-100 dark:bg-[#090D16] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCaptureFrame}
                disabled={isCapturing || Boolean(cameraError)}
                className="flex-[1.5] min-h-[42px] bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 size={15} />
                <span>{isCapturing ? 'Stamping...' : 'Capture Live Photo'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => nativeInputRef.current?.click()}
              disabled={isCapturing}
              className="w-full min-h-[40px] bg-slate-50 dark:bg-[#090D16] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload size={13} />
              <span>Use Device Camera / Pick Photo</span>
            </button>

            <input
              ref={nativeInputRef}
              type="file"
              accept="image/*"
              capture="user"
              onChange={handleNativeFallbackFile}
              className="hidden"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
