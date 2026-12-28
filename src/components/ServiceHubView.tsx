import React, { useState, useMemo, useEffect } from 'react';
import { FrpRecord, RepairJob, Transaction, ShopProfile, ShopBrandingSettings, Product, Category, KhataParty, KhataEntry } from '../types';
import { FrpAttachmentPayload } from '../services/frpDriveSync';
import { RepairJobsView } from './RepairJobsView';
import { FrpRegisterView } from './FrpRegisterView';
import { Wrench, ShieldCheck } from 'lucide-react';

interface ServiceHubViewProps {
  isAdmin: boolean;
  activeUserName: string;
  shopUpiId: string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  products?: Product[];
  categories?: Category[];
  // Repair Job Cards
  repairJobs: RepairJob[];
  onAddRepairJob: (job: Omit<RepairJob, 'id' | 'jobToken' | 'createdAt' | 'updatedAt'>) => RepairJob;
  onUpdateRepairJob: (id: string, updates: Partial<RepairJob>) => void;
  onDeleteRepairJob: (id: string) => void;
  onAddTransaction: (tx: Omit<Transaction, 'id'> & { date?: string; skipProductQuantityUpdate?: boolean }) => Transaction;
  onRecordCreditSaleToKhata: (params: {
    customerName: string;
    customerPhone?: string;
    amount: number;
    description: string;
    referenceTxId?: string;
    recordedBy?: string;
    paidNow?: number;
    paidNowMode?: 'Cash' | 'UPI' | 'Bank Transfer' | 'Card' | 'Adjustment';
  }) => void;
  // FRP / Software Register
  frpRecords: FrpRecord[];
  addFrpRecord: (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string },
    addToLedger?: boolean,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => FrpRecord;
  updateFrpRecord: (
    id: string,
    updates: Partial<FrpRecord>,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => void;
  deleteFrpRecord: (id: string) => void;
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  pendingFrpDriveCount?: number;
  pendingFrpPreviews?: Record<string, string>;
  retryFrpDriveSync?: (recordId?: string) => Promise<{ syncedCount: number; remainingCount: number; lastError?: string }>;
  uploadFrpSlipToDrive?: (
    record: FrpRecord,
    slipImageBase64?: string,
    docImageBase64?: string,
    attachments?: FrpAttachmentPayload[]
  ) => Promise<{
    status: 'synced' | 'pending' | 'failed';
    fileUrl?: string;
    slipDriveUrl?: string;
    docDriveUrl?: string;
    docDriveUrls?: string[];
    sheetUrl?: string;
    error?: string;
  }>;
  onPullFrpFromSheet?: () => Promise<{
    ok: boolean;
    message: string;
    sheetUrl?: string;
    addedCount?: number;
    updatedCount?: number;
  }>;
  missingFrpSalesCount?: number;
  onSyncMissingFrpSales?: () => Promise<{ ok: boolean; message: string; createdCount: number }>;
  formatCurrency?: (val: number) => string;
  initialSubTab?: 'jobs' | 'frp';
  autoOpenNewFrpNonce?: number;
}

export const ServiceHubView: React.FC<ServiceHubViewProps> = ({
  isAdmin,
  activeUserName,
  shopUpiId,
  shopProfile,
  brandingSettings,
  products = [],
  categories = [],
  repairJobs,
  onAddRepairJob,
  onUpdateRepairJob,
  onDeleteRepairJob,
  onAddTransaction,
  onRecordCreditSaleToKhata,
  frpRecords,
  addFrpRecord,
  updateFrpRecord,
  deleteFrpRecord,
  khataParties = [],
  khataEntries = [],
  pendingFrpDriveCount = 0,
  pendingFrpPreviews = {},
  retryFrpDriveSync,
  uploadFrpSlipToDrive,
  onPullFrpFromSheet,
  missingFrpSalesCount = 0,
  onSyncMissingFrpSales,
  formatCurrency,
  initialSubTab = 'jobs',
  autoOpenNewFrpNonce = 0
}) => {
  const [subTab, setSubTab] = useState<'jobs' | 'frp'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (autoOpenNewFrpNonce > 0) {
      setSubTab('frp');
    }
  }, [autoOpenNewFrpNonce]);

  const activeJobsCount = useMemo(
    () =>
      repairJobs.filter(
        (j) => j.status === 'Pending' || j.status === 'In Progress' || j.status === 'Waiting Parts' || j.status === 'Ready'
      ).length,
    [repairJobs]
  );

  return (
    <div className="space-y-4">
      {/* Unified Header & Segmented Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white tracking-tight">
            {subTab === 'jobs' ? 'Mobile Repair Job Cards' : 'FRP & Software Unlock Register'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subTab === 'jobs'
              ? 'Create JOB tokens, print 58mm/80mm slips, send WhatsApp ready alerts, and post bills.'
              : 'Police-compliant KYC register with Aadhaar/ID photo proof, IMEI log, and undertaking slips.'}
          </p>
        </div>

        <div
          className="flex items-center gap-1 border p-1 rounded-full shrink-0 self-start sm:self-auto"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('jobs')}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'jobs'
                ? 'theme-accent-btn font-bold shadow-sm'
                : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
            }`}
          >
            <Wrench size={14} />
            <span>Repair Job Cards</span>
            {activeJobsCount > 0 && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: subTab === 'jobs' ? 'var(--theme-accent-fg)' : 'var(--theme-positive)' }}
              >
                {activeJobsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('frp')}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'frp'
                ? 'theme-accent-btn font-bold shadow-sm'
                : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
            }`}
          >
            <ShieldCheck size={14} />
            <span>FRP / Software</span>
            {frpRecords.length > 0 && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: subTab === 'frp' ? 'var(--theme-accent-fg)' : 'var(--theme-text-muted)' }}
              >
                {frpRecords.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'jobs' ? (
        <RepairJobsView
          isAdmin={isAdmin}
          activeUserName={activeUserName}
          repairJobs={repairJobs}
          products={products}
          categories={categories}
          frpRecords={frpRecords}
          shopUpiId={shopUpiId}
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          onAddRepairJob={onAddRepairJob}
          onUpdateRepairJob={onUpdateRepairJob}
          onDeleteRepairJob={onDeleteRepairJob}
          onAddTransaction={onAddTransaction}
          onRecordCreditSaleToKhata={onRecordCreditSaleToKhata}
          onAddFrpRecord={addFrpRecord}
          onUpdateFrpRecord={updateFrpRecord}
        />
      ) : (
        <FrpRegisterView
          isAdmin={isAdmin}
          activeUserName={activeUserName}
          frpRecords={frpRecords}
          addFrpRecord={addFrpRecord}
          updateFrpRecord={updateFrpRecord}
          deleteFrpRecord={deleteFrpRecord}
          khataParties={khataParties}
          khataEntries={khataEntries}
          pendingFrpDriveCount={pendingFrpDriveCount}
          pendingFrpPreviews={pendingFrpPreviews}
          retryFrpDriveSync={retryFrpDriveSync}
          uploadFrpSlipToDrive={uploadFrpSlipToDrive}
          onPullFrpFromSheet={onPullFrpFromSheet}
          missingFrpSalesCount={missingFrpSalesCount}
          onSyncMissingFrpSales={onSyncMissingFrpSales}
          formatCurrency={formatCurrency}
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          autoOpenNewEntryNonce={autoOpenNewFrpNonce}
        />
      )}
    </div>
  );
};
