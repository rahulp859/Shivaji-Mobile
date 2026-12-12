import React, { useState, useEffect } from 'react';
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  Key, 
  Lock, 
  Unlock, 
  Trash2, 
  Edit3, 
  CheckCircle2, 
  AlertTriangle, 
  X, 
  HelpCircle, 
  Copy, 
  Eye, 
  EyeOff, 
  Save, 
  Clock, 
  Smartphone,
  Check,
  Shield,
  FileText,
  RefreshCw,
  Mail,
  Crown,
  UserX,
  Loader2
} from 'lucide-react';
import { AllowedStaffMember } from '../types';
import { OWNER_EMAILS } from '../hooks/useFirebase';
import { 
  AppUser, 
  SecurityConfig, 
  UserRole, 
  getStoredUsers, 
  getStoredSecurityConfig, 
  saveStoredSecurityConfig, 
  regenerateDeviceRecoveryKey,
  verifyMasterKey,
  verifySecurityAnswer,
  addUser, 
  updateUser, 
  deleteUser, 
  getActiveSessionUser, 
  setActiveSessionUser,
  resetPinWithVerification
} from '../services/userService';
import { useAppDialog } from './AppDialogProvider';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface UserManagementModalProps {
  isOpen: boolean;
  isOwner: boolean;
  ownerEmail?: string | null;
  allowedStaff: AllowedStaffMember[];
  onAddAllowedStaff: (name: string, email: string) => Promise<{ success: boolean; error?: string }>;
  onRemoveAllowedStaff: (email: string) => Promise<{ success: boolean; error?: string }>;
  onClose: () => void;
  onUserSwitched: (user: AppUser) => void;
  onRequestPinUnlock?: () => void;
}

export const UserManagementModal: React.FC<UserManagementModalProps> = ({
  isOpen,
  isOwner,
  ownerEmail,
  allowedStaff,
  onAddAllowedStaff,
  onRemoveAllowedStaff,
  onClose,
  onUserSwitched,
  onRequestPinUnlock
}) => {
  const { confirmAction } = useAppDialog();
  const [activeTab, setActiveTab] = useState<'cloud_staff' | 'users' | 'security' | 'permissions'>('cloud_staff');

  useModalBackHandler(isOpen, onClose, 'user-management');
  const [users, setUsers] = useState<AppUser[]>([]);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(getStoredSecurityConfig());
  const [showRecoveryKey, setShowRecoveryKey] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Zero-Trust Cloud Staff (Google Gmail Allowlist) form state
  const [staffNameInput, setStaffNameInput] = useState<string>('');
  const [staffEmailInput, setStaffEmailInput] = useState<string>('');
  const [staffSubmitting, setStaffSubmitting] = useState<boolean>(false);
  const [revokingEmail, setRevokingEmail] = useState<string | null>(null);
  const [staffFeedback, setStaffFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Add user form state
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newUserName, setNewUserName] = useState<string>('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('staff');
  const [newUserPin, setNewUserPin] = useState<string>('');
  const [newUserPhone, setNewUserPhone] = useState<string>('');
  const [addError, setAddError] = useState<string>('');
  const [addSuccess, setAddSuccess] = useState<string>('');

  // Edit user state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editPin, setEditPin] = useState<string>('');
  const [editPhone, setEditPhone] = useState<string>('');
  const [editRole, setEditRole] = useState<UserRole>('staff');

  // Security config form state
  const [secQuestion, setSecQuestion] = useState<string>('');
  const [secAnswer, setSecAnswer] = useState<string>('');
  const [autoLockMin, setAutoLockMin] = useState<number>(0);
  const [requireOnStart, setRequireOnStart] = useState<boolean>(false);
  const [secSavedMessage, setSecSavedMessage] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<boolean>(false);

  // Quick reset tool inside modal
  const [showQuickResetModal, setShowQuickResetModal] = useState<boolean>(false);
  const [resetTargetUser, setResetTargetUser] = useState<AppUser | null>(null);
  const [resetKeyOrAnswer, setResetKeyOrAnswer] = useState<string>('');
  const [resetNewPin, setResetNewPin] = useState<string>('');
  const [resetStatus, setResetStatus] = useState<{ type: 'err' | 'ok'; msg: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      refreshData();
    }
  }, [isOpen]);

  const refreshData = () => {
    const uList = getStoredUsers();
    setUsers(uList);
    const active = getActiveSessionUser();
    setCurrentUser(active);
    const sec = getStoredSecurityConfig();
    setSecurityConfig(sec);
    setSecQuestion(sec.securityQuestion || 'What is the shop name or your favorite city?');
    setSecAnswer('');
    setAutoLockMin(sec.autoLockMinutes || 0);
    setRequireOnStart(!!sec.requirePinOnStartup);
    setShowRecoveryKey(false);
    setAddError('');
    setAddSuccess('');
    setSecSavedMessage('');
    setActionFeedback(null);
  };

  if (!isOpen || !isOwner) return null;

  const isCurrentAdmin = isOwner;

  const handleAddCloudStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (staffSubmitting) return;
    setStaffFeedback(null);
    setStaffSubmitting(true);
    try {
      const res = await onAddAllowedStaff(staffNameInput, staffEmailInput);
      if (res.success) {
        setStaffFeedback({
          type: 'ok',
          msg: `Access granted for ${staffNameInput.trim()} (${staffEmailInput.trim().toLowerCase()}). They can now sign in with Google.`
        });
        setStaffNameInput('');
        setStaffEmailInput('');
      } else {
        setStaffFeedback({ type: 'err', msg: res.error || 'Could not add staff member.' });
      }
    } finally {
      setStaffSubmitting(false);
    }
  };

  const handleRevokeCloudStaff = async (member: AllowedStaffMember) => {
    const ok = await confirmAction({
      title: 'Revoke Staff Access?',
      message: `Remove "${member.name}" (${member.email}) from Shivaji Mobile? They will be logged out immediately and blocked from signing in.`,
      confirmLabel: 'Revoke Access',
      destructive: true
    });
    if (!ok) return;
    setRevokingEmail(member.email);
    setStaffFeedback(null);
    try {
      const res = await onRemoveAllowedStaff(member.email);
      if (res.success) {
        setStaffFeedback({
          type: 'ok',
          msg: `Revoked access for ${member.name} (${member.email}).`
        });
      } else {
        setStaffFeedback({ type: 'err', msg: res.error || 'Failed to revoke staff access.' });
      }
    } finally {
      setRevokingEmail(null);
    }
  };

  if (!isCurrentAdmin) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
        <div className="w-full max-w-md bg-slate-100/80 dark:bg-[#090D16] border border-orange-200 dark:border-orange-500/35 rounded-3xl p-6 shadow-2xl text-center space-y-4">
          <div className="w-12 h-12 mx-auto bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/35 rounded-2xl flex items-center justify-center text-orange-700 dark:text-orange-400">
            <Lock size={22} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Owner / Admin Verification Required</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Staff sessions cannot modify accounts, view recovery keys, or switch to Admin without entering the Owner PIN.
            </p>
          </div>
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-mono rounded-xl cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestPinUnlock?.();
              }}
              className="flex-1 py-2 bg-orange-500 hover:bg-orange-600 text-black font-bold text-xs rounded-xl cursor-pointer"
            >
              Enter Owner PIN
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');
    setAddSuccess('');

    const res = addUser(newUserName, newUserRole, newUserPin, newUserPhone);
    if (res.success) {
      setAddSuccess('🎉 User added successfully!');
      refreshData();
      setTimeout(() => {
        setShowAddForm(false);
        setNewUserName('');
        setNewUserPin('');
        setNewUserPhone('');
        setNewUserRole('staff');
        setAddSuccess('');
      }, 1000);
    } else {
      setAddError(res.message);
    }
  };

  const handleStartEdit = (user: AppUser) => {
    setEditingUserId(user.id);
    setEditName(user.name);
    setEditPin('');
    setEditPhone(user.phone || '');
    setEditRole(user.role);
    setActionFeedback(null);
  };

  const handleSaveEdit = (userId: string) => {
    const updates: Partial<Omit<AppUser, 'id' | 'createdAt'>> = {
      name: editName.trim(),
      phone: editPhone.trim(),
      role: editRole,
    };
    if (editPin.trim().length > 0) {
      updates.pin = editPin.trim();
    }
    const res = updateUser(userId, updates);
    if (res.success) {
      setEditingUserId(null);
      refreshData();
      setActionFeedback({ type: 'ok', msg: 'User updated successfully.' });
    } else {
      setActionFeedback({ type: 'err', msg: res.message });
    }
  };

  const handleDelete = async (userId: string, userName: string) => {
    const ok = await confirmAction({
      title: 'Delete User Account',
      message: `Are you sure you want to delete "${userName}"?`,
      confirmLabel: 'Delete User',
      destructive: true
    });
    if (ok) {
      const res = deleteUser(userId);
      if (res.success) {
        refreshData();
        setActionFeedback({ type: 'ok', msg: `Deleted "${userName}".` });
      } else {
        setActionFeedback({ type: 'err', msg: res.message });
      }
    }
  };

  const handleSwitchUser = (user: AppUser) => {
    // Only an already-authenticated Admin may switch sessions directly from inside this modal
    if (!isCurrentAdmin) {
      onClose();
      onRequestPinUnlock?.();
      return;
    }
    setActiveSessionUser(user);
    setCurrentUser(user);
    onUserSwitched(user);
    onClose();
  };

  const handleSaveSecurity = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveStoredSecurityConfig({
      securityQuestion: secQuestion.trim(),
      newSecurityAnswer: secAnswer.trim() || undefined,
      autoLockMinutes: autoLockMin,
      requirePinOnStartup: requireOnStart,
    });
    setSecurityConfig(updated);
    setSecAnswer('');
    setSecSavedMessage('✅ Security settings saved & encrypted successfully!');
    setTimeout(() => setSecSavedMessage(''), 3000);
  };

  const handleCopyMasterKey = () => {
    const keyVal = securityConfig.deviceRecoveryKeyPreview;
    if (!keyVal) return;
    navigator.clipboard.writeText(keyVal);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleRegenerateRecoveryKey = async () => {
    const ok = await confirmAction({
      title: 'Regenerate Recovery Key',
      message: 'Generate a new Device Recovery Key? The old key will immediately stop working.',
      confirmLabel: 'Generate New Key',
      destructive: true
    });
    if (!ok) return;
    regenerateDeviceRecoveryKey();
    setSecurityConfig(getStoredSecurityConfig());
    setShowRecoveryKey(true);
    setSecSavedMessage('✅ New Device Recovery Key generated! Save it safely.');
    setTimeout(() => setSecSavedMessage(''), 3500);
  };

  const handleExecuteQuickReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetUser) return;
    setResetStatus(null);

    const isMaster = verifyMasterKey(resetKeyOrAnswer);
    const isAnswer = verifySecurityAnswer(resetKeyOrAnswer);

    if (!isMaster && !isAnswer) {
      setResetStatus({ type: 'err', msg: 'Invalid Device Recovery Key or Security Answer!' });
      return;
    }

    if (resetNewPin.length < 4) {
      setResetStatus({ type: 'err', msg: 'PIN must be at least 4 digits!' });
      return;
    }

    const type = isMaster ? 'master_key' : 'security_question';
    const res = resetPinWithVerification(resetTargetUser.id, type, resetKeyOrAnswer, resetNewPin);

    if (res.success) {
      setResetStatus({ type: 'ok', msg: '🎉 PIN updated successfully!' });
      refreshData();
      setTimeout(() => {
        setShowQuickResetModal(false);
        setResetTargetUser(null);
        setResetKeyOrAnswer('');
        setResetNewPin('');
        setResetStatus(null);
      }, 1200);
    } else {
      setResetStatus({ type: 'err', msg: res.message });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-4xl max-h-[90vh] bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-6 py-4 bg-white/95 dark:bg-[#111827]/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/35 rounded-2xl flex items-center justify-center text-orange-700 dark:text-orange-400">
              <Crown size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Owner Mode Settings</span>
                <span className="text-xs font-mono font-normal text-slate-500 dark:text-slate-400">(Manage Staff & Security)</span>
              </h2>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Verified Owner: <span className="text-orange-700 dark:text-orange-400 font-bold">{ownerEmail || currentUser?.name}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 pt-3 bg-slate-100/80 dark:bg-[#090D16] border-b border-slate-200 dark:border-slate-800 flex gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('cloud_staff')}
            className={`pb-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold transition-all border-b-2 flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTab === 'cloud_staff'
                ? 'border-orange-500 text-orange-700 dark:text-orange-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Mail size={14} />
            <span>1. Manage Staff ({allowedStaff.filter((s) => s.active).length})</span>
          </button>

          <button
            onClick={() => setActiveTab('users')}
            className={`pb-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold transition-all border-b-2 flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTab === 'users'
                ? 'border-orange-500 text-orange-700 dark:text-orange-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users size={14} />
            <span>2. Counter PINs ({users.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('security')}
            className={`pb-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold transition-all border-b-2 flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTab === 'security'
                ? 'border-orange-500 text-orange-700 dark:text-orange-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck size={14} />
            <span>3. Lock & Security</span>
          </button>

          <button
            onClick={() => setActiveTab('permissions')}
            className={`pb-2.5 px-4 text-xs font-mono uppercase tracking-wider font-bold transition-all border-b-2 flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTab === 'permissions'
                ? 'border-orange-500 text-orange-700 dark:text-orange-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Shield size={14} />
            <span>4. Role Matrix</span>
          </button>
        </div>

        {/* Tab Content Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* ========================================================= */}
          {/* TAB 1: ZERO-TRUST MANAGE STAFF (GOOGLE GMAIL ALLOWLIST) */}
          {/* ========================================================= */}
          {activeTab === 'cloud_staff' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck size={16} className="text-orange-700 dark:text-orange-400" />
                  <span>Manage Staff (Zero-Trust Google Access)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Add a staff member&apos;s Name and Gmail below to grant counter access to the shared Shivaji Mobile workspace. Purchase costs, profit margins, Owner Settings, and delete buttons stay strictly hidden from Staff.
                </p>
              </div>

              {/* Add Staff Form */}
              <form
                onSubmit={handleAddCloudStaff}
                className="bg-white dark:bg-[#111827] border border-orange-200 dark:border-orange-500/35 rounded-2xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-orange-700 dark:text-orange-400 uppercase">
                  <UserPlus size={14} />
                  <span>Add Authorized Staff Gmail</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Staff Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={staffNameInput}
                      onChange={(e) => setStaffNameInput(e.target.value)}
                      placeholder="e.g. Amit Verma"
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Staff Gmail Address
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={254}
                      value={staffEmailInput}
                      onChange={(e) => setStaffEmailInput(e.target.value)}
                      placeholder="e.g. staff.member@gmail.com"
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                {staffFeedback && (
                  <div
                    role="alert"
                    className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs border ${
                      staffFeedback.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {staffFeedback.type === 'ok' ? (
                      <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-700 dark:text-rose-400" />
                    )}
                    <span>{staffFeedback.msg}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={staffSubmitting}
                    className="bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-[#07080B] font-bold text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer shadow-lg shadow-orange-500/20"
                  >
                    {staffSubmitting ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Saving to Cloud...</span>
                      </>
                    ) : (
                      <>
                        <UserPlus size={14} />
                        <span>Grant Staff Access</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Active Authorized Staff List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Authorized Staff Accounts ({allowedStaff.filter((s) => s.active).length})
                  </h4>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    Firestore: allowed_staff
                  </span>
                </div>

                {allowedStaff.filter((s) => s.active).length === 0 ? (
                  <div className="bg-white/95 dark:bg-[#111827]/90 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No staff Gmail accounts added yet. Only the Shivaji Mobile Owners can sign in right now.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {allowedStaff
                      .filter((s) => s.active)
                      .map((member) => (
                        <div
                          key={member.email}
                          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {member.name}
                              </span>
                              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-500/40">
                                Staff
                              </span>
                              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35">
                                Active
                              </span>
                            </div>
                            <p className="text-xs font-mono text-slate-700 dark:text-slate-300 mt-1 break-all">
                              {member.email}
                            </p>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              Added: {new Date(member.addedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRevokeCloudStaff(member)}
                            disabled={revokingEmail === member.email}
                            className="shrink-0 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 font-mono text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {revokingEmail === member.email ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <UserX size={13} />
                            )}
                            <span>Revoke Access</span>
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Protected Permanent Owners */}
              <div className="bg-white/95 dark:bg-[#111827]/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase text-orange-700 dark:text-orange-400">
                  <Crown size={13} />
                  <span>Permanent Owner Accounts (Protected)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {OWNER_EMAILS.map((ownerAddr) => (
                    <span
                      key={ownerAddr}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/35 text-xs font-mono text-orange-200"
                    >
                      <ShieldCheck size={12} className="text-orange-700 dark:text-orange-400 shrink-0" />
                      <span>{ownerAddr}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
          
          {/* ========================================================= */}
          {/* TAB 2: LOCAL COUNTER PIN ACCOUNTS */}
          {/* ========================================================= */}
          {activeTab === 'users' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Staff & Admin Accounts</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Manage counter staff, roles, and login PINs for your store.</p>
                </div>
                {!showAddForm && (
                  <button
                    onClick={() => setShowAddForm(true)}
                    className="bg-orange-500 hover:bg-orange-600 text-black font-bold text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-orange-500/20"
                  >
                    <UserPlus size={14} />
                    <span>Add New Staff</span>
                  </button>
                )}
              </div>

              {/* Add User Card Form */}
              {showAddForm && (
                <form onSubmit={handleCreateUser} className="bg-white dark:bg-[#111827] border border-orange-200 dark:border-orange-500/35 rounded-2xl p-5 space-y-4 animate-in slide-in-from-top-2 duration-200">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                    <h4 className="text-xs font-mono font-bold text-orange-700 dark:text-orange-400 uppercase flex items-center gap-2">
                      <UserPlus size={14} />
                      <span>Create User Account</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                        Staff Name *:
                      </label>
                      <input
                        type="text"
                        required
                        value={newUserName}
                        onChange={e => setNewUserName(e.target.value)}
                        placeholder="e.g. Rahul (Counter)"
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                        Role *:
                      </label>
                      <select
                        value={newUserRole}
                        onChange={e => setNewUserRole(e.target.value as UserRole)}
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none cursor-pointer"
                      >
                        <option value="staff">👤 Staff (Counter Boy - Secret Cost Price)</option>
                        <option value="admin">👑 Admin (Shop Owner - Full Access)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                        4-Digit Login PIN *:
                      </label>
                      <input
                        type="password"
                        maxLength={6}
                        required
                        value={newUserPin}
                        onChange={e => setNewUserPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="0000"
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs font-mono outline-none tracking-widest"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                        Mobile Number (Optional):
                      </label>
                      <input
                        type="tel"
                        value={newUserPhone}
                        onChange={e => setNewUserPhone(e.target.value)}
                        placeholder="98XXXXXXXX"
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs font-mono outline-none"
                      />
                    </div>
                  </div>

                  {addError && (
                    <p className="text-xs text-rose-700 dark:text-rose-400 font-mono">{addError}</p>
                  )}
                  {addSuccess && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono">{addSuccess}</p>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="px-3.5 py-1.5 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 text-black font-bold text-xs rounded-xl cursor-pointer"
                    >
                      Save User
                    </button>
                  </div>
                </form>
              )}

              {actionFeedback && (
                <div className={`p-2.5 rounded-xl text-xs font-mono border ${
                  actionFeedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                }`}>
                  {actionFeedback.msg}
                </div>
              )}

              {/* Users Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {users.map(u => {
                  const isCurrent = currentUser?.id === u.id;
                  const isEditing = editingUserId === u.id;
                  const isAdmin = u.role === 'admin';

                  return (
                    <div
                      key={u.id}
                      className={`p-4 rounded-2xl border transition-all ${
                        isCurrent
                          ? 'bg-white dark:bg-[#111827] border-orange-500/80 shadow-[0_0_20px_rgba(249,115,22,0.15)]'
                          : 'bg-white/95 dark:bg-[#111827]/90 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-mono font-bold text-orange-700 dark:text-orange-400">Edit User: {u.name}</span>
                            <button onClick={() => setEditingUserId(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs">✕</button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400">Name:</label>
                              <input
                                type="text"
                                value={editName}
                                onChange={e => setEditName(e.target.value)}
                                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-2 py-1 rounded text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400">New PIN (optional):</label>
                              <input
                                type="password"
                                maxLength={6}
                                value={editPin}
                                placeholder="Leave blank to keep"
                                onChange={e => setEditPin(e.target.value.replace(/\D/g, ''))}
                                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-2 py-1 rounded text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400">Role:</label>
                              <select
                                value={editRole}
                                onChange={e => setEditRole(e.target.value as UserRole)}
                                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-2 py-1 rounded text-xs"
                              >
                                <option value="staff">Staff</option>
                                <option value="admin">Admin</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400">Phone:</label>
                              <input
                                type="tel"
                                value={editPhone}
                                onChange={e => setEditPhone(e.target.value)}
                                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-2 py-1 rounded text-xs font-mono"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => setEditingUserId(null)}
                              className="px-2.5 py-1 text-xs bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 rounded cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleSaveEdit(u.id)}
                              className="px-3 py-1 text-xs bg-orange-500 text-black font-bold rounded cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm ${
                                isAdmin 
                                  ? 'bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-200 dark:border-orange-500/35' 
                                  : 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-500/40'
                              }`}>
                                {isAdmin ? '👑' : '👤'}
                              </div>
                              <div>
                                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                  <span>{u.name}</span>
                                  {isCurrent && (
                                    <span className="text-[9px] font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/35 px-1.5 py-0.2 rounded-full">
                                      Active
                                    </span>
                                  )}
                                </h4>
                                <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  {isAdmin ? 'ADMIN / OWNER' : 'STAFF / CASHIER'} • PIN: ••••
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleStartEdit(u)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                                title="Edit User"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                onClick={() => {
                                  setResetTargetUser(u);
                                  setShowQuickResetModal(true);
                                  setResetKeyOrAnswer('');
                                  setResetNewPin('');
                                  setResetStatus(null);
                                }}
                                className="p-1.5 text-orange-700 dark:text-orange-400 hover:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-500/25 rounded-lg transition-colors cursor-pointer"
                                title="Reset PIN"
                              >
                                <Key size={13} />
                              </button>
                              {users.length > 1 && (
                                <button
                                  onClick={() => handleDelete(u.id, u.name)}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/25 rounded-lg transition-colors cursor-pointer"
                                  title="Delete User"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono">
                            <span className="text-slate-500 dark:text-slate-400">
                              {u.phone ? `📞 ${u.phone}` : 'No phone registered'}
                            </span>
                            {!isCurrent && (
                              <button
                                onClick={() => handleSwitchUser(u)}
                                className="text-orange-700 dark:text-orange-400 hover:text-orange-300 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <span>Switch Login ➔</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 2: SECURITY & PIN RESET CONFIG */}
          {/* ========================================================= */}
          {activeTab === 'security' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Password Reset & Shop Security Settings</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">If you or your staff ever forget your PIN, you can reset it instantly with these recovery tools.</p>
              </div>

              {/* Per-Device Recovery Key Banner */}
              <div className="bg-gradient-to-r from-orange-500/15 via-[#171A24] to-[#171A24] border border-orange-200 dark:border-orange-500/35 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={18} className="text-orange-700 dark:text-orange-400" />
                    <span className="text-xs font-mono font-bold text-orange-700 dark:text-orange-400 uppercase">
                      Unique Device Recovery Key
                    </span>
                  </div>
                  <span className="text-[10px] font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35 px-2 py-0.5 rounded-full font-bold">
                    PER-DEVICE • HASHED
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  This unique key was randomly generated for this device (never hardcoded in app source). Write it down offline for emergency PIN resets:
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-3 rounded-xl">
                  <code className="text-sm font-mono font-bold text-orange-700 dark:text-orange-400 select-all">
                    {showRecoveryKey
                      ? (securityConfig.deviceRecoveryKeyPreview || 'Regenerate to view new key')
                      : 'SHV-••••-••••-••••'}
                  </code>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRecoveryKey(prev => !prev)}
                      className="flex items-center gap-1 text-xs font-mono bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 px-2.5 py-1.5 rounded-lg text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                    >
                      {showRecoveryKey ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{showRecoveryKey ? 'Hide' : 'Reveal'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyMasterKey}
                      className="flex items-center gap-1 text-xs font-mono bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 px-2.5 py-1.5 rounded-lg text-slate-900 dark:text-white transition-colors cursor-pointer"
                    >
                      {copiedKey ? <Check size={13} className="text-emerald-700 dark:text-emerald-400" /> : <Copy size={13} />}
                      <span>{copiedKey ? 'Copied!' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRegenerateRecoveryKey}
                      className="flex items-center gap-1 text-xs font-mono bg-orange-50 dark:bg-orange-500/15 hover:bg-orange-100 dark:hover:bg-orange-500/25 border border-orange-200 dark:border-orange-500/35 px-2.5 py-1.5 rounded-lg text-orange-700 dark:text-orange-300 transition-colors cursor-pointer"
                      title="Generate a brand new random recovery key"
                    >
                      <RefreshCw size={12} />
                      <span>Rotate</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Security Question & Auto Lock Form */}
              <form onSubmit={handleSaveSecurity} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
                <h4 className="text-xs font-mono font-bold text-slate-900 dark:text-white uppercase flex items-center gap-2">
                  <Key size={14} className="text-orange-700 dark:text-orange-400" />
                  <span>Security Question & Lock Timeout Configuration</span>
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                      Security Question:
                    </label>
                    <input
                      type="text"
                      required
                      value={secQuestion}
                      onChange={e => setSecQuestion(e.target.value)}
                      placeholder="e.g. What is your shop's founding year?"
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                      New Security Answer (Leave blank to keep current):
                    </label>
                    <input
                      type="password"
                      value={secAnswer}
                      onChange={e => setSecAnswer(e.target.value)}
                      placeholder="Enter new secret answer..."
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                      Auto-Lock Timeout on Inactivity:
                    </label>
                    <select
                      value={autoLockMin}
                      onChange={e => setAutoLockMin(Number(e.target.value))}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-orange-500 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none cursor-pointer"
                    >
                      <option value={0}>❌ Never Auto-Lock</option>
                      <option value={2}>⏱️ Lock after 2 minutes</option>
                      <option value={5}>⏱️ Lock after 5 minutes (Recommended)</option>
                      <option value={15}>⏱️ Lock after 15 minutes</option>
                      <option value={30}>⏱️ Lock after 30 minutes</option>
                    </select>
                  </div>

                  <div className="flex items-center pt-5">
                    <label className="flex items-center gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={requireOnStart}
                        onChange={e => setRequireOnStart(e.target.checked)}
                        className="w-4 h-4 rounded text-orange-500 bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800"
                      />
                      <span>Require PIN on software startup (Lock on Startup)</span>
                    </label>
                  </div>
                </div>

                {secSavedMessage && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono">{secSavedMessage}</p>
                )}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="bg-orange-500 hover:bg-orange-600 text-black font-bold text-xs px-5 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-orange-500/20"
                  >
                    <Save size={14} />
                    <span>Save Security Settings</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB 3: ROLE PERMISSIONS MATRIX */}
          {/* ========================================================= */}
          {activeTab === 'permissions' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Role & Permissions Matrix</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Clear breakdown of permissions between Owner and Counter Staff:</p>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 font-mono uppercase text-[10px] border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-3.5">Feature / Operation</th>
                      <th className="p-3.5 text-center text-orange-700 dark:text-orange-400 font-bold">👑 Admin (Shop Owner)</th>
                      <th className="p-3.5 text-center text-blue-600 dark:text-blue-400 font-bold">👤 Staff (Counter Boy)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">POS Billing & Receipt Printing</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Full Access</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Full Access</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">Stock Checking & Quantity View</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Visible</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Visible</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">Purchase Cost Price & Margins</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">👁️ Full Visibility</td>
                      <td className="p-3 text-center text-rose-700 dark:text-rose-400 font-bold">🔒 Hidden & Locked</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">Daily / Monthly Net Profit Analytics</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">👁️ Full Visibility</td>
                      <td className="p-3 text-center text-rose-700 dark:text-rose-400 font-bold">🔒 Hidden & Locked</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">FRP / Flashing Police Register Entry</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Full Access</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Add Entry Only</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">Delete Old Invoices, Stock or Police Records</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">✅ Allowed</td>
                      <td className="p-3 text-center text-rose-700 dark:text-rose-400 font-bold">❌ Restricted (Locked)</td>
                    </tr>
                    <tr className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <td className="p-3 font-medium">Database Backup, Restore & Full Reset</td>
                      <td className="p-3 text-center text-emerald-700 dark:text-emerald-400 font-bold">💾 Full Access</td>
                      <td className="p-3 text-center text-rose-700 dark:text-rose-400 font-bold">❌ No Access</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-white/95 dark:bg-[#111827]/90 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            🔒 Local Hardware Security Engine
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-[#2A3144] text-slate-900 dark:text-white text-xs font-mono rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Quick Reset Modal */}
      {showQuickResetModal && resetTargetUser && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm bg-slate-100/80 dark:bg-[#090D16] border border-orange-200 dark:border-orange-500/35 rounded-3xl p-6 shadow-2xl">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              Reset PIN: {resetTargetUser.name}
            </h4>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mb-4">
              Enter Master Key or Security Answer:
            </p>

            <form onSubmit={handleExecuteQuickReset} className="space-y-3">
              <div>
                <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                  Master Key / Security Answer:
                </label>
                <input
                  type="text"
                  required
                  value={resetKeyOrAnswer}
                  onChange={e => setResetKeyOrAnswer(e.target.value)}
                  placeholder="Master Key or Answer..."
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block mb-1">
                  New 4-Digit PIN:
                </label>
                <input
                  type="password"
                  maxLength={6}
                  required
                  value={resetNewPin}
                  onChange={e => setResetNewPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="1234"
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-3 py-2 rounded-xl text-xs font-mono outline-none tracking-widest"
                />
              </div>

              {resetStatus && (
                <p className={`text-xs font-mono ${resetStatus.type === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                  {resetStatus.msg}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickResetModal(false)}
                  className="px-3 py-1.5 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 text-xs rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-orange-500 text-black font-bold text-xs rounded-xl cursor-pointer"
                >
                  Update PIN
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
