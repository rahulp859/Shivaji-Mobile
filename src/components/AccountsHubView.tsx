import React, { useState, useMemo } from 'react';
import {
  Transaction,
  KhataParty,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile,
  ShopBrandingSettings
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
  brandingSettings?: ShopBrandingSettings;
  onUpdateShopUpiId: (upiId: string) => void;
  onUpdateShopProfile?: (updates: Partial<ShopProfile>) => void;
  onUpdateBrandingSettings?: (updates: Partial<ShopBrandingSettings>) => void;
  onAddParty: (
    party: Omit<KhataParty, 'id' | 'createdAt' | 'updatedAt'>,
    openingUdhaar?: { amount: number; description: string; recordedBy?: string }
  ) => KhataParty;
  onUpdateParty: (id: string, updates: Partial<KhataParty>) => void;
  onDeleteParty: (id: string) => void;
  onAddEntry: (entry: Omit<KhataEntry, 'id' | 'date'> & { date?: string }) => KhataEntry | null;
  onUpdateEntry?: (id: string, updates: Partial<Omit<KhataEntry, 'id' | 'partyId' | 'partyName'>>) => void;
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
  brandingSettings,
  onUpdateShopUpiId,
  onUpdateShopProfile,
  onUpdateBrandingSettings,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onAddEntry,
  onUpdateEntry,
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

        <div
          className="flex items-center gap-1 border p-1 rounded-full shrink-0 self-start sm:self-auto"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('khata')}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'khata'
                ? 'theme-accent-btn font-bold shadow-sm'
                : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
            }`}
          >
            <BookOpen size={14} />
            <span>Khata Book</span>
            {totalPendingUdhaar > 0 && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: subTab === 'khata' ? 'var(--theme-accent-fg)' : 'var(--theme-negative)' }}
              >
                ₹{totalPendingUdhaar.toLocaleString('en-IN')}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('galla')}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'galla'
                ? 'theme-accent-btn font-bold shadow-sm'
                : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
            }`}
          >
            <Landmark size={14} />
            <span>Galla & Kharcha</span>
            {todayExpensesTotal > 0 && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: subTab === 'galla' ? 'var(--theme-accent-fg)' : 'var(--theme-negative)' }}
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
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          onUpdateShopUpiId={onUpdateShopUpiId}
          onUpdateShopProfile={onUpdateShopProfile}
          onUpdateBrandingSettings={onUpdateBrandingSettings}
          onAddParty={onAddParty}
          onUpdateParty={onUpdateParty}
          onDeleteParty={onDeleteParty}
          onAddEntry={onAddEntry}
          onUpdateEntry={onUpdateEntry}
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
