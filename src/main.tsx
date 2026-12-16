import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppDialogProvider } from './components/AppDialogProvider';

export const APP_VERSION = 'v3.0.0';
const APP_VERSION_STORAGE_KEY = 'shivaji_app_version';
const VERSION_RELOAD_GUARD_KEY = `shivaji_version_reloaded_${APP_VERSION}`;
const SW_RECOVERY_KEY = 'shivaji_sw_css_recovery_v1';

async function clearStaleCachesAndReload(guardKey: string = SW_RECOVERY_KEY) {
  if (typeof window === 'undefined') return;
  try {
    if (sessionStorage.getItem(guardKey) === '1') return;
    sessionStorage.setItem(guardKey, '1');
  } catch {
    return;
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    }
  } catch {
    // Proceed to hard reload even if cache cleanup throws
  }
  window.location.reload();
}

async function ensureFreshAppVersion(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const savedVersion = localStorage.getItem(APP_VERSION_STORAGE_KEY);
    if (savedVersion === APP_VERSION) return false;

    const alreadyReloaded = (() => {
      try {
        return sessionStorage.getItem(VERSION_RELOAD_GUARD_KEY) === '1';
      } catch {
        return false;
      }
    })();

    localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION);
    if (alreadyReloaded) return false;

    let hadOldSwOrCache = Boolean(savedVersion);
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      if (regs.length > 0) hadOldSwOrCache = true;
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      if (keys.length > 0) hadOldSwOrCache = true;
      await Promise.all(keys.map((key) => caches.delete(key)));
    }

    if (hadOldSwOrCache) {
      try {
        sessionStorage.setItem(VERSION_RELOAD_GUARD_KEY, '1');
      } catch {
        // Ignore sessionStorage restrictions
      }
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore storage errors in private/restricted WebViews
  }
  return false;
}

// Recover automatically if a stale mobile cache serves an outdated chunk or broken stylesheet
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    void clearStaleCachesAndReload();
  });

  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === 'LINK' && (target as HTMLLinkElement).rel === 'stylesheet') {
        const href = (target as HTMLLinkElement).href || '';
        if (href.includes('/assets/')) {
          void clearStaleCachesAndReload();
        }
      }
    },
    true
  );
}

// Check APP_VERSION first, then register Service Worker in production builds
void ensureFreshAppVersion().then((reloading) => {
  if (reloading) return;
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((reg) => {
          const scriptUrl = reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
          if (scriptUrl.includes('dev-sw.js')) {
            void reg.unregister();
          }
        });
      }).catch(() => {});
      return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForNewSW = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloadedForNewSW) return;
      reloadedForNewSW = true;
      window.location.reload();
    });

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void updateSW(true);
      },
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('pwa-offline-ready'));
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }
        window.setInterval(() => {
          if (navigator.onLine) {
            registration.update().catch(() => {});
          }
        }, 15 * 60 * 1000);
      }
    });
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppDialogProvider>
      <App />
    </AppDialogProvider>
  </StrictMode>
);
