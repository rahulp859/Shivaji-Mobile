import { useEffect, useRef } from 'react';

interface ModalStackEntry {
  id: number;
  key: string;
  onCloseRef: { current: () => void };
  closedByPop: boolean;
}

const modalStack: ModalStackEntry[] = [];
let nextModalId = 1;
let listenerAttached = false;
let programmaticBackPending = 0;
let pendingManualPops = 0;
let manualPopScheduled = false;
let safetyResetTimer: number | null = null;

function clearSafetyTimer(): void {
  if (safetyResetTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(safetyResetTimer);
    safetyResetTimer = null;
  }
}

function handleGlobalPopState(): void {
  if (programmaticBackPending > 0) {
    programmaticBackPending = Math.max(0, programmaticBackPending - 1);
    if (programmaticBackPending === 0) {
      clearSafetyTimer();
    }
    return;
  }

  const top = modalStack.pop();
  if (!top) return;

  top.closedByPop = true;
  try {
    top.onCloseRef.current();
  } catch {
    // Never break popstate handling if a modal close callback throws
  }
}

function ensurePopStateListener(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  listenerAttached = true;
}

function scheduleManualHistoryCleanup(): void {
  if (manualPopScheduled || typeof window === 'undefined') return;
  manualPopScheduled = true;

  const flush = () => {
    manualPopScheduled = false;
    const count = pendingManualPops;
    pendingManualPops = 0;
    if (count <= 0) return;

    try {
      programmaticBackPending += 1;
      clearSafetyTimer();
      // Safety net in case a restricted WebView suppresses popstate for history.go
      safetyResetTimer = window.setTimeout(() => {
        programmaticBackPending = 0;
        safetyResetTimer = null;
      }, 600);
      window.history.go(-count);
    } catch {
      programmaticBackPending = Math.max(0, programmaticBackPending - 1);
    }
  };

  if (typeof queueMicrotask === 'function') {
    queueMicrotask(flush);
  } else {
    window.setTimeout(flush, 0);
  }
}

/**
 * Android WebView / APK Hardware & Gesture Back Navigation Guard for Modals.
 *
 * - Pushes a browser history state when `isOpen` becomes true.
 * - Pressing Android Back closes ONLY the topmost open modal cleanly without exiting the app.
 * - Closing a modal manually (X / Cancel / Save / backdrop) cleans up its pushed history state
 *   without accidentally closing any parent modal beneath it.
 * - Supports nested modals (e.g., Live Camera or Signature inside FRP Entry modal) and
 *   instant modal handoffs (e.g., Deliver modal closing as Receipt Preview modal opens).
 */
export function useModalBackHandler(
  isOpen: boolean,
  onClose: () => void,
  modalKey: string = 'modal'
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !window.history) return;

    ensurePopStateListener();

    const id = nextModalId++;
    const entry: ModalStackEntry = {
      id,
      key: modalKey,
      onCloseRef,
      closedByPop: false
    };
    modalStack.push(entry);

    const existingState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    const nextState = {
      ...existingState,
      __shivajiModalId: id,
      __shivajiModalKey: modalKey
    };

    try {
      if (pendingManualPops > 0) {
        // Reuse the pending popped slot during instant modal-to-modal handoffs
        pendingManualPops -= 1;
        window.history.replaceState(nextState, '');
      } else {
        window.history.pushState(nextState, '');
      }
    } catch {
      // Ignore SecurityError in unusual sandboxed origins
    }

    return () => {
      const idx = modalStack.lastIndexOf(entry);
      if (idx !== -1) {
        modalStack.splice(idx, 1);
      }

      if (!entry.closedByPop) {
        pendingManualPops += 1;
        scheduleManualHistoryCleanup();
      }
    };
  }, [isOpen, modalKey]);
}
