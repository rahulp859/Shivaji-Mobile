import React, { useState, useMemo, useEffect } from 'react';
import {
  Transaction,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob,
  EXPENSE_CATEGORIES,
  ExpensePaymentMode
} from '../types';
import {
  Calendar,
  Calculator,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  Banknote,
  Smartphone,
  Receipt,
  Save,
  X,
  ChevronLeft,
  ChevronRight,
  Lock
} from 'lucide-react';

interface GallaExpenseViewProps {
  isAdmin: boolean;
  activeUserName: string;
  transactions: Transaction[];
  khataEntries: KhataEntry[];
  shopExpenses: ShopExpense[];
  gallaClosings: GallaClosing[];
  repairJobs?: RepairJob[];
  onAddExpense: (exp: Omit<ShopExpense, 'id' | 'date'> & { date?: string }) => ShopExpense | null;
  onDeleteExpense: (id: string) => void;
  onSaveClosing: (closing: Omit<GallaClosing, 'id' | 'closedAt'>) => GallaClosing;
  onDeleteClosing: (id: string) => void;
}

const getLocalDateKey = (dateInput?: string | Date): string => {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const shiftDateKey = (dateKey: string, deltaDays: number): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return getLocalDateKey(dt);
};

const formatDisplayDate = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const DENOMINATIONS = [500, 200, 100, 50, 20, 10] as const;

export const GallaExpenseView: React.FC<GallaExpenseViewProps> = ({
  isAdmin,
  activeUserName,
  transactions,
  khataEntries,
  shopExpenses,
  gallaClosings,
  repairJobs = [],
  onAddExpense,
  onDeleteExpense,
  onSaveClosing,
  onDeleteClosing
}) => {
  const todayKey = getLocalDateKey();
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3200);
  };

  // Existing closing for selected date
  const existingClosing = useMemo(
    () => gallaClosings.find((c) => c.dateKey === selectedDateKey) || null,
    [gallaClosings, selectedDateKey]
  );

  // Suggest opening cash from the most recent closing BEFORE selectedDateKey
  const previousClosingCash = useMemo(() => {
    const prev = gallaClosings
      .filter((c) => c.dateKey < selectedDateKey)
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))[0];
    return prev ? prev.actualCashCounted : 0;
  }, [gallaClosings, selectedDateKey]);

  // Galla form state
  const [openingCashInput, setOpeningCashInput] = useState<string>('0');
  const [actualCashInput, setActualCashInput] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [showNoteCounter, setShowNoteCounter] = useState<boolean>(false);
  const [noteCounts, setNoteCounts] = useState<Record<number, string>>({
    500: '',
    200: '',
    100: '',
    50: '',
    20: '',
    10: ''
  });
  const [coinsAmount, setCoinsAmount] = useState<string>('');

  // Sync opening/actual cash inputs when date changes or saved closing loads
  useEffect(() => {
    if (existingClosing) {
      setOpeningCashInput(String(existingClosing.openingCash));
      setActualCashInput(String(existingClosing.actualCashCounted));
      setClosingNotes(existingClosing.notes || '');
    } else {
      setOpeningCashInput(String(previousClosingCash));
      setActualCashInput('');
      setClosingNotes('');
    }
    setNoteCounts({ 500: '', 200: '', 100: '', 50: '', 20: '', 10: '' });
    setCoinsAmount('');
  }, [selectedDateKey, existingClosing?.id, previousClosingCash]);

  // Quick Add Expense state
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expAmount, setExpAmount] = useState('');
  const [expPaymentMode, setExpPaymentMode] = useState<ExpensePaymentMode>('Cash');
  const [expNotes, setExpNotes] = useState('');
  const [confirmDeleteExpId, setConfirmDeleteExpId] = useState<string | null>(null);
  const [confirmDeleteClosingId, setConfirmDeleteClosingId] = useState<string | null>(null);

  // Auto-calculate day's live cash & digital figures for selectedDateKey
  const dayMetrics = useMemo(() => {
    let cashSales = 0;
    let upiSales = 0;
    let creditSales = 0;
    let totalBills = 0;
    let repairAdvanceCash = 0;
    let repairAdvanceUpi = 0;

    // Map delivered repair jobs by their linked sale transaction ID to avoid double-counting Day-1 advance on delivery day
    const billedJobByTxId = new Map<string, RepairJob>();
    repairJobs.forEach((job) => {
      if (job.billedTransactionId) {
        billedJobByTxId.set(job.billedTransactionId, job);
      }
      // Count repair advance received ON selectedDateKey
      const adv = Number(job.advancePaid) || 0;
      if (adv > 0 && job.status !== 'Cancelled' && getLocalDateKey(job.createdAt) === selectedDateKey) {
        const advMode = (job.advanceMode || 'Cash').toLowerCase();
        if (advMode === 'cash') {
          repairAdvanceCash += adv;
        } else {
          repairAdvanceUpi += adv;
        }
      }
    });

    transactions.forEach((tx) => {
      if (tx.type !== 'sale') return;
      if (getLocalDateKey(tx.date) !== selectedDateKey) return;
      const grossAmt = (Number(tx.quantity) || 0) * (Number(tx.unitPrice) || 0);
      totalBills += 1;

      // If this bill settles a Repair Job that had an upfront advance, only the net balance was collected at delivery
      const linkedJob = billedJobByTxId.get(tx.id);
      const priorAdvance = linkedJob && linkedJob.advancePaid > 0 ? Number(linkedJob.advancePaid) || 0 : 0;
      const netAtDelivery = Math.max(0, grossAmt - priorAdvance);

      const mode = (tx.paymentMode || 'Cash').toLowerCase();
      if (mode === 'cash') {
        cashSales += netAtDelivery;
      } else if (
        mode.includes('credit') ||
        mode === 'pending' ||
        mode.includes('udhaar') ||
        mode.includes('udhar') ||
        mode.includes('khata')
      ) {
        // Credit / Khata-settled bills are counted in Cash/UPI on the exact day each payment is received (via khataCashIn / khataUpiIn)
        creditSales += netAtDelivery;
      } else {
        upiSales += netAtDelivery;
      }
    });

    let khataCashIn = 0;
    let khataUpiIn = 0;
    khataEntries.forEach((e) => {
      if (e.entryType !== 'payment') return;
      if (getLocalDateKey(e.date) !== selectedDateKey) return;
      const amt = Number(e.amount) || 0;
      if ((e.paymentMode || 'Cash') === 'Cash') {
        khataCashIn += amt;
      } else if (e.paymentMode !== 'Adjustment') {
        khataUpiIn += amt;
      }
    });

    const dayExpenses = shopExpenses.filter((ex) => getLocalDateKey(ex.date) === selectedDateKey);
    let cashExpenses = 0;
    let upiExpenses = 0;
    dayExpenses.forEach((ex) => {
      if (ex.paymentMode === 'Cash') cashExpenses += Number(ex.amount) || 0;
      else upiExpenses += Number(ex.amount) || 0;
    });

    const totalCashSalesAndAdv = cashSales + repairAdvanceCash;
    const totalUpiSalesAndAdv = upiSales + repairAdvanceUpi;
    const openingCash = Math.max(0, parseFloat(openingCashInput) || 0);
    const expectedCashInDrawer = Math.round((openingCash + totalCashSalesAndAdv + khataCashIn - cashExpenses) * 100) / 100;
    const actualCashCounted =
      actualCashInput.trim() === ''
        ? expectedCashInDrawer
        : Math.max(0, parseFloat(actualCashInput) || 0);
    const difference = Math.round((actualCashCounted - expectedCashInDrawer) * 100) / 100;
    const netDigitalInflow = Math.round((totalUpiSalesAndAdv + khataUpiIn - upiExpenses) * 100) / 100;

    return {
      openingCash,
      cashSales: Math.round(totalCashSalesAndAdv * 100) / 100,
      posCashSales: Math.round(cashSales * 100) / 100,
      repairAdvanceCash: Math.round(repairAdvanceCash * 100) / 100,
      repairAdvanceUpi: Math.round(repairAdvanceUpi * 100) / 100,
      upiSales: Math.round(totalUpiSalesAndAdv * 100) / 100,
      creditSales: Math.round(creditSales * 100) / 100,
      totalBills,
      khataCashIn: Math.round(khataCashIn * 100) / 100,
      khataUpiIn: Math.round(khataUpiIn * 100) / 100,
      cashExpenses: Math.round(cashExpenses * 100) / 100,
      upiExpenses: Math.round(upiExpenses * 100) / 100,
      dayExpenses,
      expectedCashInDrawer,
      actualCashCounted,
      difference,
      netDigitalInflow
    };
  }, [transactions, khataEntries, shopExpenses, repairJobs, selectedDateKey, openingCashInput, actualCashInput]);

  // Monthly Expense Breakdown (for the month of selectedDateKey)
  const monthlyExpenseSummary = useMemo(() => {
    const monthPrefix = selectedDateKey.slice(0, 7); // YYYY-MM
    const monthList = shopExpenses.filter((ex) => getLocalDateKey(ex.date).startsWith(monthPrefix));
    const total = monthList.reduce((sum, ex) => sum + (Number(ex.amount) || 0), 0);
    const byCatMap = new Map<string, number>();
    monthList.forEach((ex) => {
      byCatMap.set(ex.category, (byCatMap.get(ex.category) || 0) + (Number(ex.amount) || 0));
    });
    const breakdown = Array.from(byCatMap.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
    return { total, count: monthList.length, breakdown };
  }, [shopExpenses, selectedDateKey]);

  // Note Denomination Calculator sum
  const denominationTotal = useMemo(() => {
    let total = 0;
    DENOMINATIONS.forEach((note) => {
      const cnt = parseInt(noteCounts[note] || '0', 10);
      if (!isNaN(cnt) && cnt > 0) total += note * cnt;
    });
    const coins = parseFloat(coinsAmount) || 0;
    if (coins > 0) total += coins;
    return Math.round(total * 100) / 100;
  }, [noteCounts, coinsAmount]);

  const applyDenominationTotal = () => {
    setActualCashInput(String(denominationTotal));
    setShowNoteCounter(false);
    showFeedback(`Applied counted drawer cash: ₹${denominationTotal.toLocaleString('en-IN')}`);
  };

  const handleAddExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(expAmount);
    if (!expTitle.trim() || isNaN(amt) || amt <= 0) {
      showFeedback('Enter expense title and a valid amount.', 'error');
      return;
    }

    const expDateIso =
      selectedDateKey === todayKey
        ? new Date().toISOString()
        : new Date(`${selectedDateKey}T13:00:00`).toISOString();

    onAddExpense({
      title: expTitle.trim(),
      category: expCategory,
      amount: amt,
      paymentMode: expPaymentMode,
      date: expDateIso,
      notes: expNotes.trim(),
      recordedBy: activeUserName
    });

    setExpTitle('');
    setExpAmount('');
    setExpNotes('');
    showFeedback(`Expense ₹${amt.toLocaleString('en-IN')} (${expPaymentMode}) recorded.`);
  };

  const handleSaveGallaClosing = () => {
    if (!isAdmin) {
      showFeedback('Only Owner / Admin can finalize Daily Galla Closing.', 'error');
      return;
    }
    const countedVal =
      actualCashInput.trim() === ''
        ? dayMetrics.expectedCashInDrawer
        : Math.max(0, parseFloat(actualCashInput) || 0);
    const diffVal = Math.round((countedVal - dayMetrics.expectedCashInDrawer) * 100) / 100;

    onSaveClosing({
      dateKey: selectedDateKey,
      openingCash: dayMetrics.openingCash,
      cashSales: dayMetrics.cashSales,
      upiSales: dayMetrics.upiSales,
      creditSales: dayMetrics.creditSales,
      khataCashIn: dayMetrics.khataCashIn,
      khataUpiIn: dayMetrics.khataUpiIn,
      cashExpenses: dayMetrics.cashExpenses,
      upiExpenses: dayMetrics.upiExpenses,
      expectedCashInDrawer: dayMetrics.expectedCashInDrawer,
      actualCashCounted: countedVal,
      difference: diffVal,
      notes: closingNotes.trim(),
      closedBy: activeUserName
    });

    setActualCashInput(String(countedVal));
    showFeedback(`Daily Galla saved for ${formatDisplayDate(selectedDateKey)}.`);
  };

  return (
    <div className="space-y-4">
      {/* Feedback Toast */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Date Navigation Bar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Calendar size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">{formatDisplayDate(selectedDateKey)}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {existingClosing
                ? `Closed by ${existingClosing.closedBy || 'Owner'} · Reconciled`
                : selectedDateKey === todayKey
                ? 'Live Today Cashflow · Not closed yet'
                : 'Open Register · Not closed yet'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedDateKey((d) => shiftDateKey(d, -1))}
            className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            title="Previous day"
          >
            <ChevronLeft size={14} />
          </button>
          <input
            type="date"
            value={selectedDateKey}
            onChange={(e) => e.target.value && setSelectedDateKey(e.target.value)}
            className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
          />
          <button
            type="button"
            onClick={() => setSelectedDateKey((d) => shiftDateKey(d, 1))}
            className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            title="Next day"
          >
            <ChevronRight size={14} />
          </button>
          {selectedDateKey !== todayKey && (
            <button
              type="button"
              onClick={() => setSelectedDateKey(todayKey)}
              className="px-2.5 py-1.5 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400 text-xs font-semibold rounded-lg cursor-pointer"
            >
              Today
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Workspace: LEFT = Daily Galla Closing, RIGHT = Shop Expense Book */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (7 cols): DAILY GALLA CASH DRAWER RECONCILIATION */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Banknote size={16} className="text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Daily Galla Cash Reconciliation</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {dayMetrics.totalBills} POS bills
              </span>
            </div>

            <div className="p-4 space-y-4">
              {/* Cash Flow Formula Breakdown */}
              <div className="space-y-2.5 text-xs">
                {/* Opening Cash Row */}
                <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="font-medium text-slate-800 dark:text-slate-100">Opening Cash in Drawer</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Subah ka cash {previousClosingCash > 0 ? `(Prev close: ₹${previousClosingCash.toLocaleString('en-IN')})` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400 font-mono">₹</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={openingCashInput}
                      onChange={(e) => setOpeningCashInput(e.target.value)}
                      className="w-28 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>
                </div>

                {/* Auto-Calculated Cash Inflows & Outflows */}
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-700 dark:text-slate-300">+ Cash Sales (POS &amp; Repair Balance)</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +₹{dayMetrics.posCashSales.toLocaleString('en-IN')}
                  </span>
                </div>

                {dayMetrics.repairAdvanceCash > 0 && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-700 dark:text-slate-300">+ Repair Job Advances (Cash)</span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      +₹{dayMetrics.repairAdvanceCash.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-700 dark:text-slate-300">+ Khata Cash Collected (Udhaar Wasooli)</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +₹{dayMetrics.khataCashIn.toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <span className="text-slate-700 dark:text-slate-300">- Cash Expenses (Dukaan Kharcha)</span>
                  <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                    -₹{dayMetrics.cashExpenses.toLocaleString('en-IN')}
                  </span>
                </div>

                {/* Expected Drawer Total */}
                <div className="flex items-center justify-between py-2 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">Expected Cash in Galla</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">Opening + Cash Sales + Cash Wasooli - Cash Kharcha</div>
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300">
                    ₹{dayMetrics.expectedCashInDrawer.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Physical Cash Counted + Denomination Calculator */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Actual Physical Cash Counted (₹)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNoteCounter((v) => !v)}
                    className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px] font-medium text-blue-600 dark:text-blue-400 cursor-pointer"
                  >
                    <Calculator size={13} />
                    <span>{showNoteCounter ? 'Hide Note Counter' : 'Count Notes (₹500/200/100)'}</span>
                  </button>
                </div>

                {showNoteCounter && (
                  <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {DENOMINATIONS.map((note) => {
                        const count = parseInt(noteCounts[note] || '0', 10) || 0;
                        return (
                          <div key={note} className="flex items-center justify-between gap-1.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5">
                            <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">₹{note} ×</span>
                            <input
                              type="number"
                              min="0"
                              value={noteCounts[note]}
                              onChange={(e) =>
                                setNoteCounts((prev) => ({ ...prev, [note]: e.target.value }))
                              }
                              placeholder="0"
                              className="w-14 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-right text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                            />
                            <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 min-w-[36px] text-right">
                              {(note * count).toLocaleString('en-IN')}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400">Coins / Loose ₹</span>
                        <input
                          type="number"
                          min="0"
                          value={coinsAmount}
                          onChange={(e) => setCoinsAmount(e.target.value)}
                          placeholder="0"
                          className="w-24 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={applyDenominationTotal}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer font-mono tabular-nums"
                      >
                        Apply ₹{denominationTotal.toLocaleString('en-IN')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 font-mono text-sm">₹</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={actualCashInput}
                      onChange={(e) => setActualCashInput(e.target.value)}
                      placeholder={String(dayMetrics.expectedCashInDrawer)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg pl-7 pr-3 py-2.5 text-base font-mono font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>

                  {/* Live Mismatch / Difference Status */}
                  <div
                    className={`px-3 py-2 rounded-lg border flex items-center justify-between text-xs ${
                      dayMetrics.difference === 0
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : dayMetrics.difference > 0
                        ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300'
                        : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    <span className="font-semibold">
                      {dayMetrics.difference === 0
                        ? 'Exact Match'
                        : dayMetrics.difference > 0
                        ? 'Cash Excess'
                        : 'Cash Shortage'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-sm">
                      {dayMetrics.difference > 0 ? '+' : ''}₹{dayMetrics.difference.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                <input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Closing note (e.g. ₹2,000 owner withdrawal or bank deposit)"
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>

              {/* Online / UPI & Credit Side Summary */}
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                    <Smartphone size={11} className="text-blue-600 dark:text-blue-400" />
                    <span>UPI / Bank In</span>
                  </div>
                  <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    ₹{(dayMetrics.upiSales + dayMetrics.khataUpiIn).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Net: ₹{dayMetrics.netDigitalInflow.toLocaleString('en-IN')}
                  </div>
                </div>

                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                    <Wallet size={11} className="text-amber-700 dark:text-amber-400" />
                    <span>Credit Sales</span>
                  </div>
                  <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
                    ₹{dayMetrics.creditSales.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Billed on Udhaar</div>
                </div>

                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                    <Receipt size={11} className="text-rose-700 dark:text-rose-400" />
                    <span>Online Kharcha</span>
                  </div>
                  <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    ₹{dayMetrics.upiExpenses.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">UPI/Bank paid</div>
                </div>
              </div>

              {/* Save / Close Button */}
              <div className="flex items-center justify-between gap-2 pt-1">
                {!isAdmin ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <Lock size={13} />
                    <span>Switch to Owner PIN to finalize Galla Closing</span>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saved closing becomes next morning's suggested opening cash.
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSaveGallaClosing}
                  disabled={!isAdmin}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    isAdmin
                      ? 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Save size={14} />
                  <span>{existingClosing ? 'Update Closing' : 'Close Day Galla'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Past Galla Closings History */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">Recent Galla Closings ({gallaClosings.length})</h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Click row to inspect</span>
            </div>
            {gallaClosings.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No daily closings saved yet. Count your drawer cash at night and save your first Galla closing above.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[240px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-100/80 dark:bg-[#090D16] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium text-right">Expected</th>
                      <th className="py-2 px-3 font-medium text-right">Counted</th>
                      <th className="py-2 px-3 font-medium text-right">Diff</th>
                      {isAdmin && <th className="py-2 px-2 w-8"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {gallaClosings.slice(0, 15).map((gc) => (
                      <tr
                        key={gc.id}
                        onClick={() => setSelectedDateKey(gc.dateKey)}
                        className={`cursor-pointer transition-colors ${
                          gc.dateKey === selectedDateKey ? 'bg-blue-50 dark:bg-blue-500/15' : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">{gc.dateKey}</div>
                          {gc.notes && <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">{gc.notes}</div>}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          ₹{gc.expectedCashInDrawer.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          ₹{gc.actualCashCounted.toLocaleString('en-IN')}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                            gc.difference === 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : gc.difference > 0
                              ? 'text-sky-700 dark:text-sky-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {gc.difference > 0 ? '+' : ''}₹{gc.difference.toLocaleString('en-IN')}
                        </td>
                        {isAdmin && (
                          <td className="py-2 px-2 text-right" onClick={(e) => e.stopPropagation()}>
                            {confirmDeleteClosingId === gc.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteClosing(gc.id);
                                  setConfirmDeleteClosingId(null);
                                  showFeedback('Closing record deleted.');
                                }}
                                className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] rounded cursor-pointer"
                              >
                                Sure?
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteClosingId(gc.id)}
                                className="p-1 text-slate-500 dark:text-slate-400 hover:text-rose-400 cursor-pointer"
                                title="Delete closing"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): SHOP EXPENSE BOOK (DAILY KHARCHA) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Add Expense Form */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt size={16} className="text-rose-700 dark:text-rose-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Log Shop Expense</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{selectedDateKey}</span>
            </div>

            <form onSubmit={handleAddExpenseSubmit} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">Category</label>
                <div className="flex flex-wrap gap-1.5">
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setExpCategory(cat);
                        if (!expTitle.trim()) setExpTitle(cat);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                        expCategory === cat
                          ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-200 dark:border-blue-500/40 text-slate-900 dark:text-white'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Expense Title *</label>
                  <input
                    type="text"
                    required
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    placeholder="e.g. Chai & Nashta"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Paid From</label>
                  <select
                    value={expPaymentMode}
                    onChange={(e) => setExpPaymentMode(e.target.value as ExpensePaymentMode)}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    <option value="Cash">Cash (Galla Drawer)</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Notes</label>
                  <input
                    type="text"
                    value={expNotes}
                    onChange={(e) => setExpNotes(e.target.value)}
                    placeholder="Optional remark"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-rose-500/90 hover:bg-rose-500 text-white font-bold rounded-lg transition-colors cursor-pointer"
              >
                <Plus size={15} />
                <span>Add Expense</span>
              </button>
            </form>
          </div>

          {/* Selected Date's Expenses List */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Day Expenses ({dayMetrics.dayExpenses.length})
              </h4>
              <span className="text-xs font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                ₹{(dayMetrics.cashExpenses + dayMetrics.upiExpenses).toLocaleString('en-IN')}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[240px] overflow-y-auto">
              {dayMetrics.dayExpenses.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No expenses logged for {selectedDateKey}.
                </div>
              ) : (
                dayMetrics.dayExpenses.map((ex) => (
                  <div key={ex.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{ex.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ex.category} · {ex.paymentMode}
                        {ex.notes ? ` · ${ex.notes}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                        ₹{ex.amount.toLocaleString('en-IN')}
                      </span>
                      {isAdmin && (
                        confirmDeleteExpId === ex.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteExpense(ex.id);
                              setConfirmDeleteExpId(null);
                              showFeedback('Expense removed.');
                            }}
                            className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] rounded cursor-pointer"
                          >
                            Sure?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpId(ex.id)}
                            className="p-1 text-slate-500 dark:text-slate-400 hover:text-rose-400 cursor-pointer"
                            title="Delete expense"
                          >
                            <Trash2 size={13} />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Monthly Expense Breakdown */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Month Expense Summary ({selectedDateKey.slice(0, 7)})</h4>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{monthlyExpenseSummary.count} expense entries</div>
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                ₹{monthlyExpenseSummary.total.toLocaleString('en-IN')}
              </div>
            </div>

            {monthlyExpenseSummary.breakdown.length > 0 && (
              <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                {monthlyExpenseSummary.breakdown.slice(0, 6).map(({ category, amount }) => {
                  const pct = monthlyExpenseSummary.total > 0 ? Math.round((amount / monthlyExpenseSummary.total) * 100) : 0;
                  return (
                    <div key={category} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-700 dark:text-slate-300">{category}</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          ₹{amount.toLocaleString('en-IN')} <span className="text-slate-500 dark:text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100/80 dark:bg-[#090D16] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-rose-500/75 rounded-full"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
