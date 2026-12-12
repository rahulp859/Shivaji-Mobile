import React, { useState, useEffect } from 'react';
import { 
  Lock, 
  Unlock, 
  ShieldCheck, 
  UserCheck, 
  Key, 
  HelpCircle, 
  CheckCircle2, 
  AlertTriangle, 
  X, 
  RefreshCw, 
  Smartphone,
  Sparkles,
  ArrowRight,
  Eye,
  EyeOff
} from 'lucide-react';
import { 
  AppUser, 
  getStoredUsers, 
  getStoredSecurityConfig, 
  verifyUserPin, 
  getPinLockoutRemainingMs,
  resetPinWithVerification, 
  setActiveSessionUser
} from '../services/userService';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface PinLockModalProps {
  isOpen: boolean;
  onSuccess: (user: AppUser) => void;
  onClose?: () => void;
  isInitialLock?: boolean;
}

export const PinLockModal: React.FC<PinLockModalProps> = ({
  isOpen,
  onSuccess,
  onClose,
  isInitialLock = false
}) => {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [pin, setPin] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isShaking, setIsShaking] = useState<boolean>(false);
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState<number>(0);

  // Recovery Mode states
  const [showRecoveryModal, setShowRecoveryModal] = useState<boolean>(false);
  const [recoveryMethod, setRecoveryMethod] = useState<'security_question' | 'master_key'>('security_question');
  const [recoveryAnswer, setRecoveryAnswer] = useState<string>('');
  const [masterKeyInput, setMasterKeyInput] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [showNewPin, setShowNewPin] = useState<boolean>(false);
  const [recoveryError, setRecoveryError] = useState<string>('');
  const [recoverySuccess, setRecoverySuccess] = useState<string>('');

  const securityConfig = getStoredSecurityConfig();

  useEffect(() => {
    if (isOpen) {
      const storedUsers = getStoredUsers().filter(u => u.isActive);
      setUsers(storedUsers);
      if (storedUsers.length > 0) {
        setSelectedUser(storedUsers[0]);
      }
      setPin('');
      setErrorMessage('');
      setShowRecoveryModal(false);
      const rem = getPinLockoutRemainingMs();
      setLockoutRemainingSec(rem > 0 ? Math.ceil(rem / 1000) : 0);
    }
  }, [isOpen]);

  useModalBackHandler(
    isOpen && !isInitialLock && Boolean(onClose),
    () => {
      if (onClose) onClose();
    },
    'pin-lock-modal'
  );
  useModalBackHandler(showRecoveryModal, () => setShowRecoveryModal(false), 'pin-recovery-modal');

  useEffect(() => {
    if (lockoutRemainingSec <= 0) return;
    const timer = setInterval(() => {
      const rem = getPinLockoutRemainingMs();
      if (rem <= 0) {
        setLockoutRemainingSec(0);
        setErrorMessage('');
      } else {
        setLockoutRemainingSec(Math.ceil(rem / 1000));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemainingSec]);

  if (!isOpen) return null;

  const isLockedOut = lockoutRemainingSec > 0;

  const handleNumpadClick = (digit: string) => {
    if (isLockedOut) return;
    if (pin.length < 6) {
      const nextPin = pin + digit;
      setPin(nextPin);
      setErrorMessage('');

      // Auto verify on 4 digits if matches (only triggers attempt failure on 4th or 6th digit via manual unlock or full length)
      if (selectedUser && nextPin.length === 4) {
        const result = verifyUserPin(selectedUser.id, nextPin);
        if (result.valid) {
          setActiveSessionUser(selectedUser);
          onSuccess(selectedUser);
        } else if (result.lockedMs && result.lockedMs > 0) {
          const secs = Math.ceil(result.lockedMs / 1000);
          setLockoutRemainingSec(secs);
          triggerShake(`Too many wrong attempts! Locked for ${secs}s`);
        } else {
          triggerShake(
            result.attemptsLeft !== undefined
              ? `Incorrect PIN! ${result.attemptsLeft} attempt(s) left`
              : 'Incorrect PIN! Try again or reset'
          );
        }
      }
    }
  };

  const handleBackspace = () => {
    if (isLockedOut) return;
    setPin(prev => prev.slice(0, -1));
    setErrorMessage('');
  };

  const handleClear = () => {
    if (isLockedOut) return;
    setPin('');
    setErrorMessage('');
  };

  const triggerShake = (msg: string) => {
    setErrorMessage(msg);
    setIsShaking(true);
    setTimeout(() => {
      setIsShaking(false);
      setPin('');
    }, 600);
  };

  const handleManualUnlock = () => {
    if (!selectedUser || isLockedOut) return;
    const result = verifyUserPin(selectedUser.id, pin);
    if (result.valid) {
      setActiveSessionUser(selectedUser);
      onSuccess(selectedUser);
    } else if (result.lockedMs && result.lockedMs > 0) {
      const secs = Math.ceil(result.lockedMs / 1000);
      setLockoutRemainingSec(secs);
      triggerShake(`Too many wrong attempts! Locked for ${secs}s`);
    } else {
      triggerShake(
        result.attemptsLeft !== undefined
          ? `Incorrect PIN! ${result.attemptsLeft} attempt(s) left`
          : 'Incorrect PIN entered!'
      );
    }
  };

  const handlePerformReset = (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    setRecoverySuccess('');

    if (!selectedUser) {
      setRecoveryError('Please select a user');
      return;
    }

    if (newPin.length < 4) {
      setRecoveryError('New PIN must be at least 4 digits');
      return;
    }

    if (newPin !== confirmPin) {
      setRecoveryError('PINs do not match');
      return;
    }

    const verificationVal = recoveryMethod === 'security_question' ? recoveryAnswer : masterKeyInput;
    const res = resetPinWithVerification(selectedUser.id, recoveryMethod, verificationVal, newPin);

    if (res.success) {
      setRecoverySuccess('🎉 PIN reset successfully!');
      setTimeout(() => {
        const refreshedUsers = getStoredUsers();
        setUsers(refreshedUsers);
        const updated = refreshedUsers.find(u => u.id === selectedUser.id) || selectedUser;
        setSelectedUser(updated);
        setShowRecoveryModal(false);
        setPin('');
        setRecoveryAnswer('');
        setMasterKeyInput('');
        setNewPin('');
        setConfirmPin('');
        setRecoverySuccess('');
      }, 1500);
    } else {
      setRecoveryError(res.message || 'Verification failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className={`w-full max-w-md bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative transition-transform ${isShaking ? 'animate-shake' : ''}`}>
        
        {/* Top Close Button (if allowed) */}
        {!isInitialLock && onClose && (
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        )}

        {/* Lock Screen Header */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto mb-3 bg-gradient-to-tr from-[#5B8DEF]/20 to-orange-500/20 border border-blue-200 dark:border-blue-500/40 rounded-2xl flex items-center justify-center shadow-inner">
            <Lock size={26} className="text-blue-600 dark:text-blue-400" />
          </div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white tracking-wide">
            SHIVAJI <span className="text-orange-500">MOBILE</span>
          </h2>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
            Counter Security Lock
          </p>
        </div>

        {/* User Selection Chips */}
        <div className="mb-6">
          <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider block text-center mb-2 font-bold">
            Select Login User:
          </label>
          <div className="grid grid-cols-2 gap-2">
            {users.map(u => {
              const isSelected = selectedUser?.id === u.id;
              const isAdmin = u.role === 'admin';
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setSelectedUser(u);
                    setPin('');
                    setErrorMessage('');
                  }}
                  className={`flex flex-col items-center p-3 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? isAdmin
                        ? 'bg-orange-50 dark:bg-orange-500/15 border-orange-500/80 shadow-[0_0_15px_rgba(249,115,22,0.2)]'
                        : 'bg-blue-50 dark:bg-blue-500/15 border-[#5B8DEF]/80 shadow-[0_0_15px_rgba(91,141,239,0.2)]'
                      : 'bg-white/95 dark:bg-[#111827]/90 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    {isAdmin ? (
                      <span className="text-xs font-bold text-orange-700 dark:text-orange-400 flex items-center gap-1">
                        👑 Admin
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        👤 Staff
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-[120px]">
                    {u.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* PIN Input Dots Indicator */}
        <div className="flex flex-col items-center mb-6">
          <div className="flex gap-3 mb-2">
            {[0, 1, 2, 3].map(idx => (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full border transition-all ${
                  pin.length > idx
                    ? 'bg-[#5B8DEF] border-[#5B8DEF] shadow-[0_0_8px_rgba(91,141,239,0.6)] scale-110'
                    : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700'
                }`}
              />
            ))}
          </div>

          {isLockedOut ? (
            <p className="text-xs text-amber-700 dark:text-amber-400 font-mono font-semibold mt-1 text-center">
              🔒 Too many attempts. Try again in {lockoutRemainingSec}s
            </p>
          ) : errorMessage ? (
            <p className="text-xs text-rose-700 dark:text-rose-400 font-mono font-semibold mt-1 animate-bounce text-center">
              {errorMessage}
            </p>
          ) : null}
        </div>

        {/* Tactile Numpad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[280px] mx-auto mb-5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
            <button
              key={num}
              type="button"
              disabled={isLockedOut}
              onClick={() => handleNumpadClick(num)}
              className="h-12 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-900 dark:text-white font-mono text-xl font-bold rounded-2xl transition-all flex items-center justify-center cursor-pointer shadow-sm"
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            disabled={isLockedOut}
            onClick={handleClear}
            className="h-12 bg-white/95 dark:bg-[#111827]/90 hover:bg-rose-100 dark:hover:bg-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-slate-500 dark:text-slate-400 hover:text-rose-400 font-mono text-xs font-bold rounded-2xl transition-all flex items-center justify-center cursor-pointer"
          >
            CLEAR
          </button>
          <button
            type="button"
            disabled={isLockedOut}
            onClick={() => handleNumpadClick('0')}
            className="h-12 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-900 dark:text-white font-mono text-xl font-bold rounded-2xl transition-all flex items-center justify-center cursor-pointer shadow-sm"
          >
            0
          </button>
          <button
            type="button"
            disabled={isLockedOut}
            onClick={handleBackspace}
            className="h-12 bg-white/95 dark:bg-[#111827]/90 hover:bg-orange-100 dark:hover:bg-orange-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-slate-500 dark:text-slate-400 hover:text-orange-400 font-mono text-xs font-bold rounded-2xl transition-all flex items-center justify-center cursor-pointer"
          >
            ⌫ BACK
          </button>
        </div>

        {/* Action / Recovery Bar */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => {
              setShowRecoveryModal(true);
              setRecoveryError('');
              setRecoverySuccess('');
            }}
            className="text-orange-700 dark:text-orange-400 hover:text-orange-300 font-mono hover:underline flex items-center gap-1.5 cursor-pointer font-bold"
          >
            <Key size={13} />
            <span>Forgot PIN / Reset</span>
          </button>

          <button
            type="button"
            onClick={handleManualUnlock}
            disabled={pin.length < 4 || isLockedOut}
            className="bg-[#5B8DEF] hover:bg-[#5B8DEF]/90 disabled:opacity-40 disabled:cursor-not-allowed text-[#0F1117] font-bold px-4 py-1.5 rounded-xl transition-all flex items-center gap-1 cursor-pointer"
          >
            <Unlock size={13} />
            <span>Unlock</span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* FORGOT PASSWORD / PIN RESET MODAL */}
      {/* ========================================================= */}
      {showRecoveryModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/90 backdrop-blur-lg animate-in zoom-in-95 duration-200">
          <div className="w-full max-w-md bg-slate-100/80 dark:bg-[#090D16] border border-orange-200 dark:border-orange-500/35 rounded-3xl p-6 sm:p-7 shadow-2xl relative">
            <button
              onClick={() => setShowRecoveryModal(false)}
              className="absolute top-4 right-4 p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-full transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/35 rounded-xl flex items-center justify-center text-orange-700 dark:text-orange-400">
                <Key size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  PIN Reset Wizard
                </h3>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {selectedUser?.name} ({selectedUser?.role.toUpperCase()})
                </p>
              </div>
            </div>

            {/* Recovery Method Switch */}
            <div className="flex gap-2 p-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl mb-4">
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod('security_question');
                  setRecoveryError('');
                }}
                className={`flex-1 py-1.5 text-xs font-mono rounded-lg transition-colors cursor-pointer ${
                  recoveryMethod === 'security_question'
                    ? 'bg-orange-500 text-black font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                1. Security Question
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod('master_key');
                  setRecoveryError('');
                }}
                className={`flex-1 py-1.5 text-xs font-mono rounded-lg transition-colors cursor-pointer ${
                  recoveryMethod === 'master_key'
                    ? 'bg-orange-500 text-black font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                2. Master Key
              </button>
            </div>

            <form onSubmit={handlePerformReset} className="space-y-4">
              {recoveryMethod === 'security_question' ? (
                <div className="space-y-2">
                  <div className="bg-white/95 dark:bg-[#111827]/90 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] font-mono text-orange-700 dark:text-orange-400 uppercase font-bold block mb-1">
                      Security Question:
                    </span>
                    <p className="text-xs font-medium text-slate-900 dark:text-white">
                      {securityConfig.securityQuestion || 'What is the shop name or your favorite city?'}
                    </p>
                  </div>

                  <div>
                    <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                      Enter Your Answer:
                    </label>
                    <input
                      type="text"
                      required
                      value={recoveryAnswer}
                      onChange={e => setRecoveryAnswer(e.target.value)}
                      placeholder="Enter your secret answer"
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-sm outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="bg-orange-50 dark:bg-orange-500/15 p-3 rounded-xl border border-orange-200 dark:border-orange-500/35">
                    <span className="text-[10px] font-mono text-orange-700 dark:text-orange-400 uppercase font-bold block mb-1">
                      🛡️ DEVICE RECOVERY KEY
                    </span>
                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      Enter the unique Device Recovery Key saved in Owner Security Settings:
                    </p>
                  </div>
                  <div>
                    <input
                      type="text"
                      required
                      value={masterKeyInput}
                      onChange={e => setMasterKeyInput(e.target.value)}
                      placeholder="SHV-XXXX-XXXX-XXXX"
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-sm font-mono outline-none uppercase"
                    />
                  </div>
                </div>
              )}

              {/* New PIN & Confirm PIN */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                    New 4-Digit PIN:
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPin ? 'text' : 'password'}
                      maxLength={6}
                      required
                      value={newPin}
                      onChange={e => setNewPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234"
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-sm font-mono outline-none tracking-widest"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                    Confirm PIN:
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPin ? 'text' : 'password'}
                      maxLength={6}
                      required
                      value={confirmPin}
                      onChange={e => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234"
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-sm font-mono outline-none tracking-widest"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowNewPin(!showNewPin)}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  {showNewPin ? <EyeOff size={12} /> : <Eye size={12} />}
                  <span>{showNewPin ? 'Hide PIN' : 'Show PIN'}</span>
                </button>
              </div>

              {recoveryError && (
                <div className="p-2.5 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 rounded-xl text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>{recoveryError}</span>
                </div>
              )}

              {recoverySuccess && (
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 rounded-xl text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>{recoverySuccess}</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRecoveryModal(false)}
                  className="flex-1 py-2.5 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-orange-500 hover:bg-orange-600 text-black font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-lg shadow-orange-500/20"
                >
                  <span>Save & Reset PIN</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
