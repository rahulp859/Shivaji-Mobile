import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

export type ToastTone = 'info' | 'success' | 'warning' | 'error' | 'undo';

export interface UndoToastOptions {
  message: string;
  durationMs?: number;
  undoLabel?: string;
  onUndo: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  undoLabel?: string;
  durationMs?: number;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export interface PhonePromptOptions {
  title?: string;
  message?: string;
  initialValue?: string;
  confirmLabel?: string;
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

interface PendingPhonePrompt {
  options: PhonePromptOptions;
  resolve: (value: string | null) => void;
}

interface AppDialogContextValue {
  notify: (message: string, tone?: ToastTone) => void;
  notifyWithUndo: (options: UndoToastOptions) => number;
  confirmAction: (options: string | ConfirmOptions) => Promise<boolean>;
  promptPhoneNumber: (options?: PhonePromptOptions) => Promise<string | null>;
}

const AppDialogContext = createContext<AppDialogContextValue | null>(null);

/**
 * Opens an external link (such as WhatsApp https://wa.me/... or Google Drive/Sheets)
 * via window.open(url, '_blank', 'noopener,noreferrer') so Android WebView / APK
 * launches the native WhatsApp or Google Sheets app externally, with a safe anchor
 * fallback if a strict desktop popup blocker returns null.
 */
export function openSafeUrl(url: string): void {
  const trimmed = (url || '').trim();
  if (!trimmed) return;

  const isAllowedProtocol =
    /^https?:\/\//i.test(trimmed) ||
    /^whatsapp:\/\//i.test(trimmed) ||
    /^tel:/i.test(trimmed) ||
    /^mailto:/i.test(trimmed);
  if (!isAllowedProtocol) return;

  try {
    const opened = window.open(trimmed, '_blank', 'noopener,noreferrer');
    if (opened) {
      return;
    }
  } catch {
    // Fall through to anchor click fallback
  }

  try {
    const a = document.createElement('a');
    a.href = trimmed;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 150);
  } catch {
    // Silent fallback
  }
}

function inferTone(message: string): ToastTone {
  const lower = message.toLowerCase();
  if (message.includes('❌') || lower.includes('failed') || lower.includes('error') || lower.includes('invalid')) {
    return 'error';
  }
  if (message.includes('⚠️') || message.includes('🚨') || lower.includes('warning') || lower.includes('deficit') || lower.includes('restriction')) {
    return 'warning';
  }
  if (message.includes('✅') || message.includes('🎉') || lower.includes('success') || lower.includes('restored') || lower.includes('copied')) {
    return 'success';
  }
  return 'info';
}

export const AppDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [pendingPhonePrompt, setPendingPhonePrompt] = useState<PendingPhonePrompt | null>(null);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [phoneInputError, setPhoneInputError] = useState<string>('');
  const nextIdRef = useRef(1);
  const undoCallbacksRef = useRef<Map<number, () => void>>(new Map());
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    undoCallbacksRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, explicitTone?: ToastTone) => {
    const id = nextIdRef.current++;
    const tone = explicitTone || inferTone(message);
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
    toastTimersRef.current.set(id, timerId);
  }, []);

  const notifyWithUndo = useCallback((options: UndoToastOptions): number => {
    const id = nextIdRef.current++;
    const durationMs = Math.max(1500, options.durationMs ?? 5000);
    undoCallbacksRef.current.set(id, options.onUndo);
    setToasts((prev) => [
      ...prev.slice(-3),
      {
        id,
        message: options.message,
        tone: 'undo',
        undoLabel: options.undoLabel || 'Undo',
        durationMs
      }
    ]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      undoCallbacksRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
    toastTimersRef.current.set(id, timerId);
    return id;
  }, []);

  const handleToastUndo = useCallback(
    (id: number) => {
      const cb = undoCallbacksRef.current.get(id);
      dismissToast(id);
      if (cb) cb();
    },
    [dismissToast]
  );

  const confirmAction = useCallback((input: string | ConfirmOptions): Promise<boolean> => {
    const options: ConfirmOptions =
      typeof input === 'string'
        ? {
            title: 'Confirm Action',
            message: input,
            confirmLabel: 'Confirm',
            cancelLabel: 'Cancel',
            destructive: input.includes('🚨') || input.toLowerCase().includes('delete') || input.toLowerCase().includes('wipe') || input.toLowerCase().includes('permanently')
          }
        : input;

    return new Promise<boolean>((resolve) => {
      setPendingConfirm({ options, resolve });
    });
  }, []);

  const promptPhoneNumber = useCallback((options: PhonePromptOptions = {}): Promise<string | null> => {
    const cleanInit = (options.initialValue || '').replace(/\D/g, '').slice(-10);
    setPhoneInput(cleanInit);
    setPhoneInputError('');
    return new Promise<string | null>((resolve) => {
      setPendingPhonePrompt({ options, resolve });
    });
  }, []);

  const settleConfirm = useCallback((result: boolean) => {
    setPendingConfirm((current) => {
      if (current) {
        current.resolve(result);
      }
      return null;
    });
  }, []);

  const settlePhonePrompt = useCallback((result: string | null) => {
    setPendingPhonePrompt((current) => {
      if (current) {
        current.resolve(result);
      }
      return null;
    });
    setPhoneInputError('');
  }, []);

  const handlePhonePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phoneInput.replace(/\D/g, '');
    const tenDigits =
      digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;

    if (tenDigits.length < 10) {
      setPhoneInputError('Please enter a valid 10-digit customer mobile number.');
      return;
    }
    settlePhonePrompt(tenDigits.slice(-10));
  };

  useModalBackHandler(Boolean(pendingConfirm), () => settleConfirm(false), 'app-confirm');
  useModalBackHandler(Boolean(pendingPhonePrompt), () => settlePhonePrompt(null), 'app-phone-prompt');

  useEffect(() => {
    if (!pendingConfirm && !pendingPhonePrompt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pendingPhonePrompt) settlePhonePrompt(null);
        else if (pendingConfirm) settleConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingConfirm, pendingPhonePrompt, settleConfirm, settlePhonePrompt]);

  return (
    <AppDialogContext.Provider value={{ notify, notifyWithUndo, confirmAction, promptPhoneNumber }}>
      {children}

      {/* Floating Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed top-4 right-4 z-[90] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
          role="status"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const isUndoToast = toast.tone === 'undo';
            const palette =
              toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-[#111827] dark:border-emerald-500/40 dark:text-emerald-200'
                : toast.tone === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-[#111827] dark:border-rose-500/40 dark:text-rose-200'
                : toast.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-[#111827] dark:border-amber-500/40 dark:text-amber-200'
                : isUndoToast
                ? 'bg-slate-900 border-amber-500/50 text-white dark:bg-[#111827] dark:border-amber-400/50 dark:text-slate-100'
                : 'bg-white border-blue-200 text-slate-900 dark:bg-[#111827] dark:border-blue-500/40 dark:text-slate-100';

            const Icon =
              toast.tone === 'success'
                ? CheckCircle2
                : toast.tone === 'error'
                ? XCircle
                : toast.tone === 'warning' || isUndoToast
                ? AlertTriangle
                : Info;

            const iconColor =
              toast.tone === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : toast.tone === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : toast.tone === 'warning' || isUndoToast
                ? 'text-amber-500 dark:text-amber-400'
                : 'text-blue-600 dark:text-blue-400';

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto relative overflow-hidden flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-2xl text-xs font-medium leading-relaxed ${palette}`}
              >
                <Icon size={15} className={`shrink-0 ${iconColor}`} />
                <span className="flex-1 whitespace-pre-line break-words">{toast.message}</span>
                {isUndoToast && (
                  <button
                    type="button"
                    onClick={() => handleToastUndo(toast.id)}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] uppercase tracking-wide shrink-0 transition-colors cursor-pointer"
                  >
                    {toast.undoLabel || 'Undo'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                  aria-label="Close notification"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* In-App Confirmation Modal */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => settleConfirm(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  size={16}
                  className={pendingConfirm.options.destructive ? 'text-rose-400' : 'text-amber-400'}
                />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {pendingConfirm.options.title || 'Confirm Action'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => settleConfirm(false)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="px-5 py-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {pendingConfirm.options.message}
            </div>

            <div className="px-5 py-3.5 bg-slate-100/80 dark:bg-[#090D16] border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => settleConfirm(false)}
                className="px-3.5 py-2 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {pendingConfirm.options.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => settleConfirm(true)}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  pendingConfirm.options.destructive
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                {pendingConfirm.options.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App 10-Digit Customer WhatsApp Mobile Prompt Modal */}
      {pendingPhonePrompt && (
        <div
          className="fixed inset-0 z-[96] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => settlePhonePrompt(null)}
        >
          <form
            onSubmit={handlePhonePromptSubmit}
            className="w-full max-w-sm bg-white dark:bg-[#111827] border border-emerald-200 dark:border-emerald-500/40 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {pendingPhonePrompt.options.title || 'Enter Customer WhatsApp Number'}
              </h3>
              <button
                type="button"
                onClick={() => settlePhonePrompt(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {pendingPhonePrompt.options.message ||
                  'Please enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.'}
              </p>

              <div className="flex">
                <span className="bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 border-r-0 rounded-l-xl px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400 font-mono flex items-center">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoFocus
                  placeholder="10-digit mobile number"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 12));
                    if (phoneInputError) setPhoneInputError('');
                  }}
                  className="w-full bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-r-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              {phoneInputError && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {phoneInputError}
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-100/80 dark:bg-[#090D16] border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => settlePhonePrompt(null)}
                className="px-3.5 py-2 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-extrabold bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] transition-colors cursor-pointer"
              >
                {pendingPhonePrompt.options.confirmLabel || 'Open WhatsApp'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppDialogContext.Provider>
  );
};

export function useAppDialog(): AppDialogContextValue {
  const ctx = useContext(AppDialogContext);
  if (!ctx) {
    // Graceful no-op fallback if used outside provider
    return {
      notify: (msg: string) => console.log('[AppDialog]', msg),
      notifyWithUndo: () => 0,
      confirmAction: async () => false,
      promptPhoneNumber: async () => null
    };
  }
  return ctx;
}
