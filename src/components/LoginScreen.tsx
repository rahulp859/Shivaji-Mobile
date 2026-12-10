import React, { useState } from 'react';
import { AlertTriangle, Crown, Loader2, ShieldCheck, UserCheck, WifiOff } from 'lucide-react';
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

  return (
    <main className="min-h-[100dvh] w-full bg-[#07080B] text-[#E2E8F0] flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden font-sans selection:bg-[#5B8DEF]/30">
      {/* Subtle Ambient Cockpit Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(249,115,22,0.12),_transparent_55%),radial-gradient(ellipse_at_bottom,_rgba(91,141,239,0.10),_transparent_60%)]"
      />

      <section className="relative z-10 w-full max-w-sm bg-[#0F1117]/95 border border-[#202533] rounded-3xl p-7 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-md flex flex-col items-center text-center">
        {/* Shivaji Mobile Logo */}
        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-black/70 border-2 border-orange-500/45 p-1.5 shadow-[0_0_32px_rgba(249,115,22,0.28)] flex items-center justify-center overflow-hidden mb-5">
          <img
            src="/logo.png"
            alt="Shivaji Mobile Logo"
            className="w-full h-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>

        {/* Brand Heading */}
        <h1 className="text-2xl sm:text-[26px] font-display font-black tracking-wide uppercase text-white leading-tight">
          SHIVAJI<span className="text-orange-500">MOBILE</span>
        </h1>
        <p className="mt-1.5 text-[11px] font-mono uppercase tracking-[0.2em] text-gray-400">
          Stock Manager &bull; POS &bull; Khata
        </p>

        <div className="w-full h-px bg-[#202533] my-5" />

        {isVerifying ? (
          <div className="py-5 flex flex-col items-center gap-3">
            <Loader2 size={24} className="text-[#5B8DEF] animate-spin" />
            <p className="text-xs font-mono text-gray-400 tracking-wide">
              Verifying authorized access...
            </p>
          </div>
        ) : (
          <div className="w-full flex flex-col items-center gap-4">
            {/* Role Selector: Owner / Staff */}
            <div className="w-full space-y-2">
              <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-gray-400">
                Select Login Role
              </p>
              <div
                role="radiogroup"
                aria-label="Login Role"
                className="grid grid-cols-2 gap-1.5 bg-[#07080B] border border-[#202533] p-1 rounded-xl"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedRole === 'owner'}
                  onClick={() => setSelectedRole('owner')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    selectedRole === 'owner'
                      ? 'bg-orange-500 text-[#07080B] shadow-md shadow-orange-500/20'
                      : 'text-gray-400 hover:text-white hover:bg-[#171A24]'
                  }`}
                >
                  <Crown size={14} className="shrink-0" />
                  <span>Owner</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedRole === 'staff'}
                  onClick={() => setSelectedRole('staff')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    selectedRole === 'staff'
                      ? 'bg-[#5B8DEF] text-[#07080B] shadow-md shadow-[#5B8DEF]/20'
                      : 'text-gray-400 hover:text-white hover:bg-[#171A24]'
                  }`}
                >
                  <UserCheck size={14} className="shrink-0" />
                  <span>Staff</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-400 leading-relaxed pt-0.5">
                {selectedRole === 'owner'
                  ? 'Full shop controls, profit reports, settings, and staff Gmail management.'
                  : 'Counter billing, repairs, and Khata access for Owner-approved staff Gmail accounts.'}
              </p>
            </div>

            {!isOnline && (
              <div className="w-full flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-left text-xs text-amber-200">
                <WifiOff size={15} className="text-amber-400 shrink-0" />
                <span>Internet connection required for Google Sign-In verification.</span>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="w-full flex items-start gap-2.5 rounded-xl border border-red-500/50 bg-red-500/15 px-3.5 py-3 text-left text-xs font-medium text-red-200 break-words shadow-sm"
              >
                <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn || !isConfigured || !isOnline}
              aria-busy={signingIn}
              className="w-full mt-1 flex items-center justify-center gap-3 rounded-xl bg-white hover:bg-gray-100 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed text-[#0F1117] font-semibold text-sm py-3.5 px-4 shadow-lg shadow-black/30 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#5B8DEF] focus:ring-offset-2 focus:ring-offset-[#0F1117]"
            >
              {signingIn ? (
                <>
                  <Loader2 size={18} className="animate-spin text-[#0F1117]" />
                  <span>Verifying Google account...</span>
                </>
              ) : (
                <>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="w-5 h-5 shrink-0"
                  >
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

            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-gray-500 pt-1">
              <ShieldCheck size={13} className="text-orange-400/80 shrink-0" />
              <span>Zero-Trust Verified Access Only</span>
            </div>

            {!isConfigured && (
              <p className="text-[11px] font-mono text-rose-400">
                Firebase Authentication is not configured.
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
};
