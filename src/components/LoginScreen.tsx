import React, { useState } from 'react';
import {
  AlertTriangle,
  Crown,
  Loader2,
  MapPin,
  Moon,
  ShieldCheck,
  Sparkles,
  UserCheck,
  WifiOff
} from 'lucide-react';
import { ZeroTrustRole } from '../types';

export type CommercialThemeMode = 'charcoal' | 'midnight';

interface LoginScreenProps {
  isVerifying: boolean;
  onLogin: (selectedRole: ZeroTrustRole) => Promise<void>;
  authError: string | null;
  isConfigured: boolean;
  isOnline: boolean;
  themeMode?: CommercialThemeMode;
  onSetTheme?: (mode: CommercialThemeMode) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  isVerifying,
  onLogin,
  authError,
  isConfigured,
  isOnline,
  themeMode = 'charcoal',
  onSetTheme
}) => {
  const [selectedRole, setSelectedRole] = useState<ZeroTrustRole>('owner');
  const [signingIn, setSigningIn] = useState(false);

  const handleSignIn = async () => {
    if (signingIn || !isConfigured) return;
    setSigningIn(true);
    try {
      await onLogin(selectedRole);
    } finally {
      setSigningIn(false);
    }
  };

  // Centered Branded Splash Loader adapting to Charcoal Gold & Midnight Sky
  if (isVerifying) {
    return (
      <main
        className="min-h-[100dvh] w-full max-w-full flex flex-col items-center justify-center px-4 sm:px-6 py-8 relative overflow-x-hidden overflow-y-auto font-sans"
        style={{ backgroundColor: 'var(--theme-canvas)', color: 'var(--theme-text)' }}
      >
        <div
          className="fixed inset-0 pointer-events-none"
          style={{ background: 'var(--theme-ambient)' }}
        />
        <div
          className="relative z-10 flex flex-col items-center text-center max-w-xs w-full rounded-3xl p-8 border"
          style={{
            backgroundColor: 'var(--theme-card)',
            borderColor: 'var(--theme-border)',
            boxShadow: 'var(--theme-shadow)'
          }}
        >
          <div
            className="w-20 h-20 rounded-full flex items-center justify-center overflow-hidden mb-5 border bg-white"
            style={{
              borderColor: 'var(--theme-accent-border)'
            }}
          >
            <img
              src="./assets/aistudio/00_Original_Master_Logo_a3504ad0.png"
              onError={(e) => {
                const target = e.currentTarget;
                if (!target.dataset.fallbackApplied) {
                  target.dataset.fallbackApplied = '1';
                  target.src = './logo.png';
                }
              }}
              alt="Shivaji Mobile Logo"
              className="w-full h-full object-cover scale-105"
              referrerPolicy="no-referrer"
            />
          </div>
          <h1
            className="text-xl font-display font-bold tracking-tight uppercase"
            style={{ color: 'var(--theme-text)' }}
          >
            SHIVAJI <span style={{ color: 'var(--theme-accent)' }}>MOBILE</span>
          </h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--theme-text-muted)' }}>
            Chhatarpur Chowk, Main Road, Bagdona
          </p>
          <div
            className="mt-6 flex items-center gap-2.5 text-xs font-medium"
            style={{ color: 'var(--theme-accent)' }}
          >
            <Loader2 size={16} className="animate-spin shrink-0" />
            <span>Verifying authorized session...</span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden overflow-y-auto flex flex-col items-center px-3 sm:px-4 py-4 sm:py-10 relative font-sans"
      style={{ backgroundColor: 'var(--theme-canvas)', color: 'var(--theme-text)' }}
    >
      {/* Soft Ambient Elevation Glow */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{ background: 'var(--theme-ambient)' }}
      />

      <div className="relative z-10 w-full max-w-md my-auto flex flex-col items-center min-w-0">
      {/* Sleek Pill Theme Switcher (Normal Flow — Never overlaps card on 360px phones) */}
      {onSetTheme && (
        <div className="relative z-20 w-full flex justify-end mb-3 sm:mb-4">
          <div
            className="inline-flex items-center rounded-full p-1 border max-w-full"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              boxShadow: 'var(--theme-shadow)'
            }}
            role="group"
            aria-label="Theme Switcher"
          >
            <button
              type="button"
              onClick={() => onSetTheme('charcoal')}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap"
              style={
                themeMode === 'charcoal'
                  ? { backgroundColor: '#F8B88B', color: '#18181B' }
                  : { color: 'var(--theme-text-muted)' }
              }
            >
              <Sparkles size={11} className="shrink-0" />
              <span>Charcoal Gold</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('midnight')}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-[10.5px] sm:text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap"
              style={
                themeMode === 'midnight'
                  ? { backgroundColor: '#38BDF8', color: '#0B132B' }
                  : { color: 'var(--theme-text-muted)' }
              }
            >
              <Moon size={11} className="shrink-0" />
              <span>Midnight Sky</span>
            </button>
          </div>
        </div>
      )}

      {/* Centered Commercial Login Card */}
      <section
        className="relative z-10 w-full max-w-md rounded-3xl p-5 sm:p-8 border space-y-5 sm:space-y-6 min-w-0"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          boxShadow: 'var(--theme-shadow)'
        }}
      >
        {/* Shop Identity */}
        <div className="flex flex-col items-center text-center">
          <div
            className="w-20 h-20 rounded-full flex items-center justify-center overflow-hidden mb-4 border bg-white"
            style={{
              borderColor: 'var(--theme-accent-border)'
            }}
          >
            <img
              src="./assets/aistudio/00_Original_Master_Logo_a3504ad0.png"
              onError={(e) => {
                const target = e.currentTarget;
                if (!target.dataset.fallbackApplied) {
                  target.dataset.fallbackApplied = '1';
                  target.src = './logo.png';
                }
              }}
              alt="Shivaji Mobile Logo"
              className="w-full h-full object-cover scale-105"
              referrerPolicy="no-referrer"
            />
          </div>
          <h1
            className="text-2xl font-display font-bold tracking-tight uppercase leading-tight"
            style={{ color: 'var(--theme-text)' }}
          >
            SHIVAJI <span style={{ color: 'var(--theme-accent)' }}>MOBILE</span>
          </h1>
          <p
            className="mt-1.5 inline-flex items-center justify-center gap-1 text-xs"
            style={{ color: 'var(--theme-text-muted)' }}
          >
            <MapPin size={12} style={{ color: 'var(--theme-accent)' }} className="shrink-0" />
            <span>Chhatarpur Chowk, Main Road, Bagdona</span>
          </p>
          <p
            className="mt-1 text-[11px] font-medium"
            style={{ color: 'var(--theme-text-muted)' }}
          >
            Stock Manager &middot; POS Billing &middot; Khata &middot; Repairs
          </p>
        </div>

        {/* Rounded-Full Role Selector (Owner / Staff) */}
        <div className="space-y-2.5">
          <label
            className="block text-[11px] font-semibold uppercase tracking-wider text-center"
            style={{ color: 'var(--theme-text-muted)' }}
          >
            Select Account Role
          </label>
          <div
            role="radiogroup"
            aria-label="Account Role"
            className="grid grid-cols-2 gap-1.5 p-1.5 rounded-full border"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor: 'var(--theme-border)'
            }}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selectedRole === 'owner'}
              onClick={() => setSelectedRole('owner')}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs font-bold transition-all cursor-pointer"
              style={
                selectedRole === 'owner'
                  ? {
                      backgroundColor: 'var(--theme-accent)',
                      color: 'var(--theme-accent-fg)'
                    }
                  : { color: 'var(--theme-text-muted)' }
              }
            >
              <Crown size={14} className="shrink-0" />
              <span>Owner</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedRole === 'staff'}
              onClick={() => setSelectedRole('staff')}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs font-bold transition-all cursor-pointer"
              style={
                selectedRole === 'staff'
                  ? {
                      backgroundColor: 'var(--theme-accent)',
                      color: 'var(--theme-accent-fg)'
                    }
                  : { color: 'var(--theme-text-muted)' }
              }
            >
              <UserCheck size={14} className="shrink-0" />
              <span>Staff</span>
            </button>
          </div>
          <p className="text-[11px] text-center" style={{ color: 'var(--theme-text-muted)' }}>
            {selectedRole === 'owner'
              ? 'Full access to inventory, profit margins & staff management'
              : 'Counter POS billing, Khata & repairs (Owner-approved Gmail)'}
          </p>
        </div>

        {/* Offline Warning */}
        {!isOnline && (
          <div
            className="flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-left text-xs font-medium"
            style={{
              backgroundColor: 'var(--theme-accent-soft)',
              borderColor: 'var(--theme-accent-border)',
              color: 'var(--theme-accent)'
            }}
          >
            <WifiOff size={15} className="shrink-0" />
            <span>Internet connection is required to verify Google Sign-In.</span>
          </div>
        )}

        {/* Access Denied / Auth Error Alert */}
        {authError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-left text-xs font-medium break-words"
            style={{
              backgroundColor: 'var(--theme-negative-soft)',
              borderColor: 'var(--theme-negative-border)',
              color: 'var(--theme-negative)'
            }}
          >
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        {/* Primary Google Sign-In Action Button */}
        <button
          type="button"
          onClick={handleSignIn}
          disabled={signingIn || !isConfigured || !isOnline}
          aria-busy={signingIn}
          className="theme-accent-btn w-full flex items-center justify-center gap-3 rounded-full font-bold text-sm py-3.5 px-5 active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed transition-all cursor-pointer shadow-lg"
        >
          {signingIn ? (
            <>
              <Loader2 size={18} className="animate-spin shrink-0" />
              <span>Verifying Google account...</span>
            </>
          ) : (
            <>
              <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0 shadow-xs">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
              </span>
              <span>Sign in with Google as {selectedRole === 'owner' ? 'Owner' : 'Staff'}</span>
            </>
          )}
        </button>

        {/* Zero-Trust Footer */}
        <div
          className="pt-4 border-t flex items-center justify-center gap-2 text-[11px] font-medium"
          style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text-muted)' }}
        >
          <ShieldCheck size={14} style={{ color: 'var(--theme-positive)' }} className="shrink-0" />
          <span>Authorized Shivaji Mobile Owner &amp; Staff Only</span>
        </div>

        {!isConfigured && (
          <p className="text-center text-xs" style={{ color: 'var(--theme-negative)' }}>
            Firebase Authentication is not configured.
          </p>
        )}
      </section>
      </div>
    </main>
  );
};
