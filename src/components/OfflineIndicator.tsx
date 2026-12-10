import React, { useState, useEffect, useRef } from 'react';
import { WifiOff, Wifi, Database, CheckCircle2 } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [justReconnected, setJustReconnected] = useState<boolean>(false);
  const [offlineReadyBanner, setOfflineReadyBanner] = useState<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const readyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleOffline = () => {
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      setJustReconnected(false);
      setIsOffline(true);
    };

    const handleOnline = () => {
      setIsOffline(false);
      setJustReconnected(true);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(() => {
        setJustReconnected(false);
      }, 3500);
    };

    const handleOfflineReady = () => {
      setOfflineReadyBanner(true);
      if (readyTimerRef.current) window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = window.setTimeout(() => {
        setOfflineReadyBanner(false);
      }, 4000);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pwa-offline-ready', handleOfflineReady);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pwa-offline-ready', handleOfflineReady);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (readyTimerRef.current) window.clearTimeout(readyTimerRef.current);
    };
  }, []);

  if (isOffline) {
    return (
      <div className="w-full bg-amber-50 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/35 px-3 sm:px-6 py-1.5 flex items-center justify-center gap-2 text-[11px] font-mono text-amber-200">
        <WifiOff size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
        <span className="truncate">
          Offline Mode — POS Billing, Khata &amp; SQLite 100% active. Cloud sync resumes when internet returns.
        </span>
        <Database size={12} className="text-amber-700 dark:text-amber-400 shrink-0 hidden sm:inline" />
      </div>
    );
  }

  if (justReconnected) {
    return (
      <div className="w-full bg-emerald-50 dark:bg-emerald-500/15 border-b border-emerald-200 dark:border-emerald-500/35 px-3 sm:px-6 py-1.5 flex items-center justify-center gap-2 text-[11px] font-mono text-emerald-200">
        <Wifi size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span className="truncate">Back Online — Internet restored, Cloud Sync is ready.</span>
      </div>
    );
  }

  if (offlineReadyBanner) {
    return (
      <div className="w-full bg-teal-50 dark:bg-teal-500/15 border-b border-teal-200 dark:border-teal-500/40 px-3 sm:px-6 py-1.5 flex items-center justify-center gap-2 text-[11px] font-mono text-teal-700 dark:text-teal-300">
        <CheckCircle2 size={13} className="shrink-0" />
        <span className="truncate">Offline Cache Ready — App ab bina internet ke bhi fast chalega.</span>
      </div>
    );
  }

  return null;
};
