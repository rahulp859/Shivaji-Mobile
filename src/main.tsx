import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppDialogProvider } from './components/AppDialogProvider';

const SW_RECOVERY_KEY = 'shivaji_sw_css_recovery_v1';

async function clearStaleCachesAndReload() {
  if (typeof window === 'undefined') return;
  try {
    if (sessionStorage.getItem(SW_RECOVERY_KEY) === '1') return;
    sessionStorage.setItem(SW_RECOVERY_KEY, '1');
  } catch {
    return;
  }

  try {
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    }
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
  } catch {
    // Proceed to hard reload even if cache cleanup throws
  }
  window.location.reload();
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

// Register Service Worker with immediate activation & stale cache eviction on updates
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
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
      // Check immediately for a newer build on load when online
      if (navigator.onLine) {
        registration.update().catch(() => {});
      }
      // Check for updates every 15 minutes when online
      window.setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }
      }, 15 * 60 * 1000);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppDialogProvider>
      <App />
    </AppDialogProvider>
  </StrictMode>
);
