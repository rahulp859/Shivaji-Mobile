import React, { useState } from 'react';
import {
  AlertTriangle,
  Crown,
  Loader2,
  ShieldCheck,
  UserCheck,
  WifiOff
} from 'lucide-react';
import { ZeroTrustRole } from '../types';

interface LoginScreenProps {
  isVerifying: boolean;
  onLogin: (selectedRole: ZeroTrustRole) => Promise<void>;
  authError: string | null;
  isConfigured: boolean;
  isOnline: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  isVerifying,
  onLogin,
  authError,
  isConfigured,
  isOnline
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

  // Branded Dark HUD Splash Loader while verifying Firebase Auth + Firestore authorization
  if (isVerifying) {
    return (
      <main className="min-h-[100dvh] w-full bg-[#07080B] text-[#E2E8F0] flex flex-col items-center justify-center px-6 py-10 relative overflow-hidden font-sans">
        <div className="fixed inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#171A24]/60 via-[#07080B] to-[#07080B] pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center text-center max-w-xs w-full bg-[#0F1117]/95 border border-[#202533] rounded-3xl p-8 shadow-2xl">
          <div className="w-20 h-20 rounded-full bg-black/70 border border-orange-500/40 p-1.5 shadow-[0_0_25px_rgba(249,115,22,0.28)] flex items-center justify-center overflow-hidden mb-5">
            <img
              src="./logo.png"
              alt="Shivaji Mobile Logo"
              className="w-full h-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <h1 className="text-xl font-display font-black tracking-wide uppercase text-white">
            SHIVAJI<span className="text-orange-500">MOBILE</span>
          </h1>
          <p className="mt-1 text-[10px] font-mono uppercase tracking-widest text-slate-400">
            Repair &bull; Accessories &bull; Software
          </p>
          <div className="mt-6 flex items-center gap-2.5 text-xs font-mono text-[#5B8DEF]">
            <Loader2 size={16} className="animate-spin shrink-0" />
            <span>Verifying session...</span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] w-full bg-[#07080B] text-[#E2E8F0] flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden font-sans selection:bg-[#5B8DEF]/30">
      {/* Subtle Ambient Obsidian HUD Glow */}
      <div className="fixed inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#171A24]/60 via-[#07080B] to-[#07080B] pointer-events-none" />

      {/* Centered Obsidian Dark Login Card */}
      <section className="relative z-10 w-full max-w-sm bg-[#0F1117]/95 backdrop-blur-md border border-[#202533] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="w-20 h-20 rounded-full bg-black/70 border border-orange-500/40 p-1.5 shadow-[0_0_25px_rgba(249,115,22,0.28)] flex items-center justify-center overflow-hidden mb-4">
            <img
              src="./logo.png"
              alt="Shivaji Mobile Logo"
              className="w-full h-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <h1 className="text-2xl font-display font-black tracking-wide uppercase text-white leading-tight">
            SHIVAJI<span className="text-orange-500">MOBILE</span>
          </h1>
          <p className="mt-1 text-[10px] font-mono uppercase tracking-widest text-slate-400">
            Repair &bull; Accessories &bull; Software
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Chhatarpur Chowk, Main Road, Bagdona
          </p>
        </div>

        {/* Role Selector (Owner / Staff) */}
        <div className="space-y-2">
          <label className="block text-[10px] font-mono uppercase tracking-widest text-slate-400 text-center">
            Select Login Role
          </label>
          <div
            role="radiogroup"
            aria-label="Login Role"
            className="grid grid-cols-2 gap-1.5 bg-[#171A24] border border-[#202533] p-1 rounded-xl"
          >
            <button
              type="button"
              role="radio"
              aria-checked={selectedRole === 'owner'}
              onClick={() => setSelectedRole('owner')}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer ${
                selectedRole === 'owner'
                  ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Crown size={13} className="shrink-0" />
              <span>Owner</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedRole === 'staff'}
              onClick={() => setSelectedRole('staff')}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer ${
                selectedRole === 'staff'
                  ? 'bg-[#5B8DEF]/20 text-[#8AB4FF] border border-[#5B8DEF]/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <UserCheck size={13} className="shrink-0" />
              <span>Staff</span>
            </button>
          </div>
          <p className="text-[11px] text-center text-slate-500">
            {selectedRole === 'owner'
              ? 'Full access to inventory, profit margins & staff settings'
              : 'Counter POS billing, Khata & repairs (Owner-approved Gmail)'}
          </p>
        </div>

        {/* Offline Warning */}
        {!isOnline && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-left text-xs text-amber-300">
            <WifiOff size={15} className="text-amber-400 shrink-0" />
            <span>Internet connection is required to verify Google Sign-In.</span>
          </div>
        )}

        {/* Red Access Denied / Auth Error Banner */}
        {authError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-left text-xs font-medium text-rose-300 break-words"
          >
            <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        {/* Google Sign-In Button */}
        <button
          type="button"
          onClick={handleSignIn}
          disabled={signingIn || !isConfigured || !isOnline}
          aria-busy={signingIn}
          className="w-full flex items-center justify-center gap-3 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 font-bold text-sm py-3 px-4 shadow-lg transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#5B8DEF] focus:ring-offset-2 focus:ring-offset-[#0F1117]"
        >
          {signingIn ? (
            <>
              <Loader2 size={18} className="animate-spin text-slate-700 shrink-0" />
              <span>Verifying Google account...</span>
            </>
          ) : (
            <>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 shrink-0">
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
              <span>Sign in with Google</span>
            </>
          )}
        </button>

        {/* Zero-Trust Footer */}
        <div className="pt-3 border-t border-[#202533] flex items-center justify-center gap-1.5 text-[10px] font-mono text-slate-400">
          <ShieldCheck size={13} className="text-[#2DD4BF] shrink-0" />
          <span>Authorized Owner &amp; Staff Accounts Only</span>
        </div>

        {!isConfigured && (
          <p className="text-center text-xs text-rose-400">
            Firebase Authentication is not configured.
          </p>
        )}
      </section>
    </main>
  );
};
