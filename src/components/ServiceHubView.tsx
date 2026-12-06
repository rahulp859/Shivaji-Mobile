import React, { useState, useMemo } from 'react';
import { FrpRecord, RepairJob, Transaction, ShopProfile } from '../types';
import { RepairJobsView } from './RepairJobsView';
import { FrpRegisterView } from './FrpRegisterView';
import { Wrench, ShieldCheck } from 'lucide-react';

interface ServiceHubViewProps {
  isAdmin: boolean;
  activeUserName: string;
  shopUpiId: string;
  shopProfile?: ShopProfile;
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
    addToLedger?: boolean
  ) => FrpRecord;
  updateFrpRecord: (id: string, updates: Partial<FrpRecord>) => void;
  deleteFrpRecord: (id: string) => void;
  formatCurrency?: (val: number) => string;
  initialSubTab?: 'jobs' | 'frp';
}

export const ServiceHubView: React.FC<ServiceHubViewProps> = ({
  isAdmin,
  activeUserName,
  shopUpiId,
  shopProfile,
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
  formatCurrency,
  initialSubTab = 'jobs'
}) => {
  const [subTab, setSubTab] = useState<'jobs' | 'frp'>(initialSubTab);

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#202533]">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-white tracking-tight">
            {subTab === 'jobs' ? 'Mobile Repair Job Cards' : 'FRP & Software Unlock Register'}
          </h2>
          <p className="text-xs text-gray-400">
            {subTab === 'jobs'
              ? 'Create JOB tokens, print 58mm/80mm slips, send WhatsApp ready alerts, and post bills.'
              : 'Police-compliant KYC register with Aadhaar/ID photo proof, IMEI log, and undertaking slips.'}
          </p>
        </div>

        <div className="flex items-center bg-[#171A24] border border-[#202533] p-1 rounded-xl shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('jobs')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'jobs'
                ? 'bg-[#5B8DEF] text-[#0F1117] font-bold'
                : 'text-gray-300 hover:text-white'
            }`}
          >
            <Wrench size={14} />
            <span>Repair Job Cards</span>
            {activeJobsCount > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  subTab === 'jobs' ? 'text-[#0F1117]/80' : 'text-emerald-400'
                }`}
              >
                {activeJobsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('frp')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'frp'
                ? 'bg-[#2DD4BF] text-[#0F1117] font-bold'
                : 'text-gray-300 hover:text-white'
            }`}
          >
            <ShieldCheck size={14} />
            <span>FRP / Software</span>
            {frpRecords.length > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  subTab === 'frp' ? 'text-[#0F1117]/80' : 'text-gray-400'
                }`}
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
          shopUpiId={shopUpiId}
          shopProfile={shopProfile}
          onAddRepairJob={onAddRepairJob}
          onUpdateRepairJob={onUpdateRepairJob}
          onDeleteRepairJob={onDeleteRepairJob}
          onAddTransaction={onAddTransaction}
          onRecordCreditSaleToKhata={onRecordCreditSaleToKhata}
        />
      ) : (
        <FrpRegisterView
          isAdmin={isAdmin}
          frpRecords={frpRecords}
          addFrpRecord={addFrpRecord}
          updateFrpRecord={updateFrpRecord}
          deleteFrpRecord={deleteFrpRecord}
          formatCurrency={formatCurrency}
          shopProfile={shopProfile}
        />
      )}
    </div>
  );
};
