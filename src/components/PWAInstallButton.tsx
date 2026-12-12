import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { canInstall, isInstalled, isIOS, hasNativePrompt, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useModalBackHandler(showIOSGuide, () => setShowIOSGuide(false), 'pwa-ios-guide');

  if (isInstalled || !canInstall) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      await promptInstall();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex items-center gap-1.5 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 text-teal-700 dark:text-teal-300 font-mono font-bold transition-colors active:scale-95 cursor-pointer shrink-0 ${
          compact
            ? 'px-2 py-1 rounded-lg text-[9px] uppercase tracking-wider'
            : 'px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-wider'
        }`}
        title="Install Shivaji POS as an offline-ready app on your phone or desktop"
      >
        <Download size={compact ? 11 : 12} className="shrink-0" />
        <span>Install App</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/40 flex items-center justify-center text-teal-700 dark:text-teal-300">
                  <Smartphone size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">Install on iPhone / iPad</h3>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Works full-screen &amp; offline</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-2.5 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <Share size={15} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  1. Safari ke bottom bar me <strong className="text-slate-900 dark:text-white">Share</strong> button par tap karein.
                </span>
              </li>
              <li className="flex items-start gap-2.5 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <PlusSquare size={15} className="text-teal-700 dark:text-teal-300 shrink-0 mt-0.5" />
                <span>
                  2. Scroll karke <strong className="text-slate-900 dark:text-white">Add to Home Screen</strong> select karein aur <strong className="text-slate-900 dark:text-white">Add</strong> dabaye.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-xl bg-[#5B8DEF] hover:bg-[#4b7ee0] text-[#0F1117] font-bold text-xs cursor-pointer transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
