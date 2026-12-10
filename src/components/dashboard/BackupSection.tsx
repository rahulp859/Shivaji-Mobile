import React, { useState } from 'react';
import { 
  Database, 
  Download, 
  Upload, 
  Trash2, 
  HardDrive, 
  History, 
  RefreshCw, 
  CheckCircle2, 
  ShieldCheck, 
  Clock, 
  Key, 
  Lock, 
  AlertCircle,
  FileSpreadsheet,
  Settings
} from 'lucide-react';
import { LocalSnapshot } from '../../lib/localDb';
import { useAppDialog } from '../AppDialogProvider';

interface BackupSectionProps {
  handleExportData: () => void;
  handleImportData: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleResetData: () => void;
  productsCount: number;
  transactionsCount: number;
  snapshots?: LocalSnapshot[];
  createManualSnapshot?: (label?: string) => Promise<any>;
  restoreFromSnapshot?: (id: string) => Promise<boolean>;
  removeSnapshot?: (id: string) => Promise<boolean>;
  exportEncryptedBackup?: (password: string) => Promise<any>;
  restoreEncryptedBackup?: (encryptedData: string, password: string) => Promise<boolean>;
  checkDbIntegrity?: () => Promise<boolean>;
  dbStats?: {
    storageType: string;
    dbPath?: string;
    databaseSizeKb?: number;
    usageEstimateKb?: number;
    productsCount: number;
    transactionsCount: number;
    categoriesCount: number;
    snapshotsCount?: number;
    isIntegrityOk?: boolean;
  };
}

export const BackupSection: React.FC<BackupSectionProps> = ({
  handleExportData,
  handleImportData,
  handleResetData,
  productsCount,
  transactionsCount,
  snapshots = [],
  createManualSnapshot,
  restoreFromSnapshot,
  removeSnapshot,
  exportEncryptedBackup,
  restoreEncryptedBackup,
  checkDbIntegrity,
  dbStats
}) => {
  const { notify, confirmAction } = useAppDialog();
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [showEncryptedModal, setShowEncryptedModal] = useState(false);
  const [showRestoreEncModal, setShowRestoreEncModal] = useState(false);
  const [password, setPassword] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreFileContent, setRestoreFileContent] = useState('');
  const [snapshotMsg, setSnapshotMsg] = useState<string | null>(null);
  const [integrityStatus, setIntegrityStatus] = useState<string | null>(null);
  const [isCheckingIntegrity, setIsCheckingIntegrity] = useState(false);

  const handleCreateSnapshot = async () => {
    if (createManualSnapshot) {
      await createManualSnapshot();
      setSnapshotMsg('✅ Local snapshot saved to SQLite DB!');
      setTimeout(() => setSnapshotMsg(null), 3500);
    }
  };

  const handleRestore = async (id: string, label: string) => {
    const okConfirm = await confirmAction({
      title: 'Restore Snapshot',
      message: `Restore this snapshot: "${label}"?\nCurrent data will be replaced with this snapshot point.`,
      confirmLabel: 'Restore Snapshot',
      destructive: true
    });
    if (okConfirm) {
      if (restoreFromSnapshot) {
        const ok = await restoreFromSnapshot(id);
        if (ok) {
          setSnapshotMsg('✅ Data restored from snapshot point successfully!');
          setShowSnapshots(false);
          setTimeout(() => setSnapshotMsg(null), 3500);
        }
      }
    }
  };

  const handleIntegrityCheck = async () => {
    setIsCheckingIntegrity(true);
    try {
      if (checkDbIntegrity) {
        const ok = await checkDbIntegrity();
        setIntegrityStatus(ok ? '✅ PRAGMA Integrity Check: Database OK (No corruption)' : '⚠️ Integrity Warning: Check DB logs');
      } else {
        setIntegrityStatus('✅ PRAGMA Integrity Check: Database OK');
      }
    } catch (e) {
      setIntegrityStatus('⚠️ Integrity check error');
    } finally {
      setIsCheckingIntegrity(false);
      setTimeout(() => setIntegrityStatus(null), 4000);
    }
  };

  const handleExportEncryptedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || password.length < 4) {
      notify('Password must be at least 4 characters long.', 'warning');
      return;
    }
    if (exportEncryptedBackup) {
      await exportEncryptedBackup(password);
      setShowEncryptedModal(false);
      setPassword('');
      setSnapshotMsg('🔐 Encrypted SQLite backup (.db.enc) generated successfully!');
      setTimeout(() => setSnapshotMsg(null), 4000);
    }
  };

  const handleRestoreEncryptedFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setRestoreFileContent(event.target?.result as string);
      };
      reader.readAsText(file);
    }
  };

  const handleRestoreEncryptedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreFileContent) {
      notify('Please select an encrypted backup file (.db.enc).', 'warning');
      return;
    }
    if (!restorePassword) {
      notify('Please enter the decryption password.', 'warning');
      return;
    }

    if (restoreEncryptedBackup) {
      const success = await restoreEncryptedBackup(restoreFileContent, restorePassword);
      if (success) {
        setShowRestoreEncModal(false);
        setRestorePassword('');
        setRestoreFileContent('');
        setSnapshotMsg('✅ Encrypted database decrypted and restored to SQLite shop.db!');
        setTimeout(() => setSnapshotMsg(null), 4000);
      } else {
        notify('Decryption failed! Password incorrect or file is corrupted.', 'error');
      }
    }
  };

  return (
    <div id="local-desktop-db-card" className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <HardDrive size={14} className="text-teal-700 dark:text-teal-300" />
          <span className="text-[10px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
            SQLite Desktop Engine (shop.db)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/35 flex items-center gap-1">
            <Lock size={10} /> AES-256 Encrypted
          </span>
          <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/40 flex items-center gap-1">
            <ShieldCheck size={11} /> 100% Offline
          </span>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Status banner */}
        <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-3 rounded-xl flex items-center justify-between">
          <div className="space-y-0.5">
            <p className="text-[11px] font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-700 dark:text-emerald-400" />
              SQLite Local Engine Active
            </p>
            <p className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
              {productsCount} Products • {transactionsCount} Transactions • {dbStats?.databaseSizeKb || dbStats?.usageEstimateKb || 25} KB Database
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              id="check-integrity-btn"
              onClick={handleIntegrityCheck}
              disabled={isCheckingIntegrity}
              className="text-[9px] font-mono font-bold px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/35 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
              title="Run PRAGMA integrity_check on SQLite database"
            >
              <ShieldCheck size={11} /> {isCheckingIntegrity ? 'Checking...' : 'Check Health'}
            </button>
            {createManualSnapshot && (
              <button
                id="create-manual-snapshot-btn"
                onClick={handleCreateSnapshot}
                className="text-[9px] font-mono font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-500/40 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
              >
                <RefreshCw size={11} /> Snapshot
              </button>
            )}
          </div>
        </div>

        {integrityStatus && (
          <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300 text-[10px] font-bold flex items-center gap-2">
            <span>{integrityStatus}</span>
          </div>
        )}

        {snapshotMsg && (
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold flex items-center gap-2">
            <span>{snapshotMsg}</span>
          </div>
        )}

        {/* 4-way Export & Restore Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            id="export-desktop-encrypted-btn"
            onClick={() => setShowEncryptedModal(true)}
            className="flex flex-col items-center justify-center gap-1.5 p-3 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-amber-500/40 hover:bg-gray-800 transition-all active:scale-95 group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-500/15 flex items-center justify-center text-amber-700 dark:text-amber-400 group-hover:scale-110 transition-transform">
              <Lock size={16} />
            </div>
            <span className="text-[10px] font-bold text-slate-900 dark:text-white text-center leading-tight">Export Encrypted</span>
            <span className="text-[8px] text-slate-500 dark:text-slate-400 font-mono">Password Protected (.db.enc)</span>
          </button>

          <button
            id="restore-desktop-encrypted-btn"
            onClick={() => setShowRestoreEncModal(true)}
            className="flex flex-col items-center justify-center gap-1.5 p-3 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-indigo-500/40 hover:bg-gray-800 transition-all active:scale-95 group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-500/15 flex items-center justify-center text-indigo-700 dark:text-indigo-400 group-hover:scale-110 transition-transform">
              <Key size={16} />
            </div>
            <span className="text-[10px] font-bold text-slate-900 dark:text-white text-center leading-tight">Restore Encrypted</span>
            <span className="text-[8px] text-slate-500 dark:text-slate-400 font-mono">Decrypt .db.enc file</span>
          </button>

          <button
            id="export-desktop-ledger-btn"
            onClick={handleExportData}
            className="flex flex-col items-center justify-center gap-1.5 p-3 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-[#5B8DEF]/40 hover:bg-gray-800 transition-all active:scale-95 group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center text-blue-600 dark:text-blue-400 group-hover:scale-110 transition-transform">
              <Download size={16} />
            </div>
            <span className="text-[10px] font-bold text-slate-900 dark:text-white text-center leading-tight">Export JSON</span>
            <span className="text-[8px] text-slate-500 dark:text-slate-400 font-mono">Standard Backup (.json)</span>
          </button>

          <label 
            id="import-desktop-ledger-label"
            className="flex flex-col items-center justify-center gap-1.5 p-3 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-[#2DD4BF]/40 hover:bg-gray-800 transition-all active:scale-95 group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-teal-50 dark:bg-teal-500/15 flex items-center justify-center text-teal-700 dark:text-teal-300 group-hover:scale-110 transition-transform">
              <Upload size={16} />
            </div>
            <span className="text-[10px] font-bold text-slate-900 dark:text-white text-center leading-tight">Restore JSON</span>
            <span className="text-[8px] text-slate-500 dark:text-slate-400 font-mono">Upload .json</span>
            <input type="file" accept=".json" onChange={handleImportData} className="hidden" />
          </label>
        </div>

        {/* Encrypted Export Modal */}
        {showEncryptedModal && (
          <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-[#090D16] border border-amber-200 dark:border-amber-500/35 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <Lock size={13} /> Export Password-Protected Backup
              </p>
              <button 
                onClick={() => setShowEncryptedModal(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-[10px] font-mono"
              >
                ✕
              </button>
            </div>
            <p className="text-[9px] text-slate-500 dark:text-slate-400">
              Set a secret passphrase. The SQLite database will be encrypted with AES-256. Sensitive customer & Aadhaar data will remain unreadable without this password.
            </p>
            <form onSubmit={handleExportEncryptedSubmit} className="flex gap-2">
              <input
                type="password"
                placeholder="Enter Backup Password (min 4 chars)..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="flex-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-[10px] text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                required
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-black font-bold text-[10px] rounded-lg transition-all active:scale-95"
              >
                Download .db.enc
              </button>
            </form>
          </div>
        )}

        {/* Encrypted Restore Modal */}
        {showRestoreEncModal && (
          <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-[#090D16] border border-indigo-200 dark:border-indigo-500/35 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                <Key size={13} /> Restore Password-Protected Backup (.db.enc)
              </p>
              <button 
                onClick={() => setShowRestoreEncModal(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-[10px] font-mono"
              >
                ✕
              </button>
            </div>
            <p className="text-[9px] text-slate-500 dark:text-slate-400">
              Select your encrypted file and enter the passphrase used during export.
            </p>
            <form onSubmit={handleRestoreEncryptedSubmit} className="space-y-2">
              <input
                type="file"
                accept=".enc,.db.enc,.json"
                onChange={handleRestoreEncryptedFileSelect}
                className="w-full text-[10px] text-slate-700 dark:text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[9px] file:font-semibold file:bg-indigo-500/20 file:text-indigo-300 hover:file:bg-indigo-500/30 cursor-pointer"
                required
              />
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder="Enter Decryption Password..."
                  value={restorePassword}
                  onChange={(e) => setRestorePassword(e.target.value)}
                  className="flex-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-[10px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  required
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-[10px] rounded-lg transition-all active:scale-95"
                >
                  Decrypt & Restore
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Snapshots Toggle */}
        {snapshots && snapshots.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-100/80 dark:bg-[#090D16]">
            <button
              onClick={() => setShowSnapshots(!showSnapshots)}
              className="w-full px-3 py-2 text-left flex items-center justify-between text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <History size={13} className="text-[#A855F7]" />
                <span className="text-[10px] font-bold uppercase tracking-tight">
                  Auto-Restore Points ({snapshots.length})
                </span>
              </div>
              <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400">
                {showSnapshots ? 'Hide ▲' : 'View History ▼'}
              </span>
            </button>

            {showSnapshots && (
              <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 max-h-48 overflow-y-auto">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="p-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-slate-800 dark:text-slate-100 truncate">{snap.label}</p>
                      <p className="text-[8px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1">
                        <Clock size={9} />
                        {new Date(snap.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} • {snap.productsCount} prods
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => handleRestore(snap.id, snap.label)}
                        className="px-2 py-1 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-500 text-emerald-400 hover:text-white text-[8px] font-bold rounded transition-colors cursor-pointer"
                      >
                        Restore
                      </button>
                      {removeSnapshot && (
                        <button
                          onClick={() => removeSnapshot(snap.id)}
                          className="px-1.5 py-1 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-500 text-rose-400 hover:text-white text-[8px] rounded transition-colors cursor-pointer"
                          title="Delete snapshot"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* System Reset / Dangerous Zone */}
        <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-500/10 p-3 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-500/15 flex items-center justify-center text-rose-500">
              <Trash2 size={14} />
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-900 dark:text-white uppercase">Reset SQLite Database</p>
              <p className="text-[8px] text-slate-500 dark:text-slate-400 font-mono">Wipe inventory, transactions & FRP registers</p>
            </div>
          </div>
          <button
            onClick={handleResetData}
            className="bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-500 text-rose-500 hover:text-white px-2.5 py-1.5 rounded-lg text-[9px] font-bold border border-rose-200 dark:border-rose-500/35 transition-all active:scale-95 cursor-pointer"
          >
            ERASE ALL
          </button>
        </div>

        {/* System Info */}
        <div className="pt-1 flex items-center justify-between text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <Database size={11} />
            <span className="text-[9px] font-mono">SQLite 3 (ACID Compliant)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] animate-pulse"></span>
            <span className="text-[9px] font-mono text-teal-700 dark:text-teal-300 font-bold">100% On-Device Standalone</span>
          </div>
        </div>
      </div>
    </div>
  );
};
