import React, { useState, useMemo } from 'react';
import {
  Transaction,
  KhataParty,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile
} from '../types';
import { KhataBookView } from './KhataBookView';
import { GallaExpenseView } from './GallaExpenseView';
import { BookOpen, Landmark } from 'lucide-react';

interface AccountsHubViewProps {
  isAdmin: boolean;
  activeUserName: string;
  transactions: Transaction[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  shopExpenses: ShopExpense[];
  gallaClosings: GallaClosing[];
  repairJobs: RepairJob[];
  shopUpiId: string;
  shopProfile?: ShopProfile;
  onUpdateShopUpiId: (upiId: string) => void;
  onAddParty: (
    party: Omit<KhataParty, 'id' | 'createdAt' | 'updatedAt'>,
    openingUdhaar?: { amount: number; description: string; recordedBy?: string }
  ) => KhataParty;
  onUpdateParty: (id: string, updates: Partial<KhataParty>) => void;
  onDeleteParty: (id: string) => void;
  onAddEntry: (entry: Omit<KhataEntry, 'id' | 'date'> & { date?: string }) => KhataEntry | null;
  onDeleteEntry: (id: string) => void;
  onAddExpense: (exp: Omit<ShopExpense, 'id' | 'date'> & { date?: string }) => ShopExpense | null;
  onDeleteExpense: (id: string) => void;
  onSaveClosing: (closing: Omit<GallaClosing, 'id' | 'closedAt'>) => GallaClosing;
  onDeleteClosing: (id: string) => void;
  initialSubTab?: 'khata' | 'galla';
}

export const AccountsHubView: React.FC<AccountsHubViewProps> = ({
  isAdmin,
  activeUserName,
  transactions,
  khataParties,
  khataEntries,
  shopExpenses,
  gallaClosings,
  repairJobs,
  shopUpiId,
  shopProfile,
  onUpdateShopUpiId,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onAddEntry,
  onDeleteEntry,
  onAddExpense,
  onDeleteExpense,
  onSaveClosing,
  onDeleteClosing,
  initialSubTab = 'khata'
}) => {
  const [subTab, setSubTab] = useState<'khata' | 'galla'>(initialSubTab);

  // Compute quick live indicators for the segmented switcher
  const totalPendingUdhaar = useMemo(() => {
    const map = new Map<string, number>();
    khataEntries.forEach((e) => {
      const cur = map.get(e.partyId) || 0;
      map.set(e.partyId, cur + (e.entryType === 'udhaar' ? e.amount : -e.amount));
    });
    let sum = 0;
    map.forEach((bal) => {
      if (bal > 0) sum += bal;
    });
    return Math.round(sum);
  }, [khataEntries]);

  const todayExpensesTotal = useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return shopExpenses
      .filter((ex) => {
        const d = new Date(ex.date);
        if (isNaN(d.getTime())) return false;
        const ek = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        return ek === key;
      })
      .reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
  }, [shopExpenses]);

  return (
    <div className="space-y-4">
      {/* Unified Phase 1 Header & Segmented Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white tracking-tight">
            {subTab === 'khata' ? 'Udhaar & Khata Book' : 'Daily Galla & Shop Expenses'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subTab === 'khata'
              ? 'Manage customer & dealer credit, partial payments, and WhatsApp UPI reminders.'
              : 'Reconcile daily drawer cash, count notes, and track shop kharcha.'}
          </p>
        </div>

        <div className="flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-1 rounded-xl shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('khata')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'khata'
                ? 'bg-blue-600 text-white font-bold'
                : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen size={14} />
            <span>Khata Book</span>
            {totalPendingUdhaar > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  subTab === 'khata' ? 'text-white/85' : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                ₹{totalPendingUdhaar.toLocaleString('en-IN')}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('galla')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'galla'
                ? 'bg-teal-600 text-white font-bold'
                : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Landmark size={14} />
            <span>Galla & Kharcha</span>
            {todayExpensesTotal > 0 && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  subTab === 'galla' ? 'text-white/85' : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                -₹{todayExpensesTotal.toLocaleString('en-IN')}
              </span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'khata' ? (
        <KhataBookView
          isAdmin={isAdmin}
          activeUserName={activeUserName}
          khataParties={khataParties}
          khataEntries={khataEntries}
          shopUpiId={shopUpiId}
          shopName={shopProfile?.shopName}
          onUpdateShopUpiId={onUpdateShopUpiId}
          onAddParty={onAddParty}
          onUpdateParty={onUpdateParty}
          onDeleteParty={onDeleteParty}
          onAddEntry={onAddEntry}
          onDeleteEntry={onDeleteEntry}
        />
      ) : (
        <GallaExpenseView
          isAdmin={isAdmin}
          activeUserName={activeUserName}
          transactions={transactions}
          khataEntries={khataEntries}
          shopExpenses={shopExpenses}
          gallaClosings={gallaClosings}
          repairJobs={repairJobs}
          onAddExpense={onAddExpense}
          onDeleteExpense={onDeleteExpense}
          onSaveClosing={onSaveClosing}
          onDeleteClosing={onDeleteClosing}
        />
      )}
    </div>
  );
};
