import React, { useMemo, useState } from 'react';
import { Category, Product, Transaction } from '../../types';
import { CategoryIcon } from '../CategoryIcon';
import {
  BarChart3,
  Calendar,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft
} from 'lucide-react';

interface CategorySalesBreakdownProps {
  transactions: Transaction[];
  products: Product[];
  categories: Category[];
  isAdmin?: boolean;
  formatCurrency: (val: number) => string;
}

type DatePreset = 'today' | 'yesterday' | '7days' | 'month' | 'all' | 'custom';

interface CategorySummary {
  key: string;
  name: string;
  icon: string;
  gradientFrom: string;
  gradientTo: string;
  isService: boolean;
  qty: number;
  billCount: number;
  revenue: number;
  profit: number;
  cashAmount: number;
  upiAmount: number;
  creditAmount: number;
  transactions: Transaction[];
}

interface ItemGroup {
  name: string;
  qty: number;
  billCount: number;
  revenue: number;
  profit: number;
  avgRate: number;
}

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const CategorySalesBreakdown: React.FC<CategorySalesBreakdownProps> = ({
  transactions,
  products,
  categories,
  isAdmin = false,
  formatCurrency
}) => {
  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState<string>(() => getLocalDateKey(new Date()));
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string>('all');
  const [showZeroCategories, setShowZeroCategories] = useState<boolean>(false);
  const [showBillsList, setShowBillsList] = useState<boolean>(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  // Detect if user has a custom Software / FRP category in their category list
  const softwareCategory = useMemo(() => {
    return categories.find((c) => {
      const k = (c.key || '').toLowerCase();
      const n = (c.name || '').toLowerCase();
      return k.includes('software') || k.includes('frp') || n.includes('software') || n.includes('frp');
    });
  }, [categories]);

  // Fast product & procurement lookup for accurate profit math
  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const latestProcurementCostByProductId = useMemo(() => {
    const map = new Map<string, number>();
    transactions.forEach((t) => {
      if (t.type === 'procurement' && t.productId && !map.has(t.productId)) {
        map.set(t.productId, t.unitPrice);
      }
    });
    return map;
  }, [transactions]);

  // Resolve the effective category bucket for any sale transaction
  const resolveCategoryKey = (tx: Transaction): string => {
    const isFrpTx = tx.productId === 'repairing_frp_service';
    if (isFrpTx) {
      if (tx.categoryKey && tx.categoryKey !== 'repairing') {
        return tx.categoryKey;
      }
      return softwareCategory ? softwareCategory.key : 'software_frp';
    }
    if (tx.categoryKey) return tx.categoryKey;
    const prod = productById.get(tx.productId);
    if (prod?.categoryKey) return prod.categoryKey;
    if (tx.productId === 'repair_service') return 'repairing';
    return 'other';
  };

  // Compute human-readable active date label
  const activePeriodLabel = useMemo(() => {
    const now = new Date();
    if (datePreset === 'today') {
      return `Aaj (${now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`;
    }
    if (datePreset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return `Kal (${y.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`;
    }
    if (datePreset === '7days') return '7 Din';
    if (datePreset === 'month') {
      return now.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    }
    if (datePreset === 'custom' && customDate) {
      const parsed = new Date(`${customDate}T00:00:00`);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      }
    }
    return 'All Time';
  }, [datePreset, customDate]);

  // Filter sales transactions by selected date preset
  const periodSales = useMemo(() => {
    const now = new Date();
    const todayKey = getLocalDateKey(now);

    const yesterdayDate = new Date(now);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayKey = getLocalDateKey(yesterdayDate);

    const sevenDaysStart = new Date(now);
    sevenDaysStart.setDate(sevenDaysStart.getDate() - 6);
    sevenDaysStart.setHours(0, 0, 0, 0);

    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    return transactions.filter((t) => {
      if (t.type !== 'sale') return false;
      const d = new Date(t.date);
      if (isNaN(d.getTime())) return false;

      if (datePreset === 'today') {
        return getLocalDateKey(d) === todayKey;
      }
      if (datePreset === 'yesterday') {
        return getLocalDateKey(d) === yesterdayKey;
      }
      if (datePreset === '7days') {
        return d.getTime() >= sevenDaysStart.getTime();
      }
      if (datePreset === 'month') {
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      }
      if (datePreset === 'custom') {
        return customDate ? getLocalDateKey(d) === customDate : true;
      }
      return true;
    });
  }, [transactions, datePreset, customDate]);

  // Aggregate sales by category
  const categorySummaries = useMemo<CategorySummary[]>(() => {
    const map = new Map<string, CategorySummary>();

    categories.forEach((cat) => {
      const lowerName = (cat.name || '').toLowerCase();
      const lowerKey = (cat.key || '').toLowerCase();
      const isService =
        lowerKey.includes('repair') ||
        lowerName.includes('repair') ||
        lowerKey.includes('software') ||
        lowerName.includes('software') ||
        lowerKey.includes('frp') ||
        lowerName.includes('frp');

      map.set(cat.key, {
        key: cat.key,
        name: cat.name,
        icon: cat.icon || 'Layers',
        gradientFrom: cat.gradientFrom || '#5B8DEF',
        gradientTo: cat.gradientTo || '#2DD4BF',
        isService,
        qty: 0,
        billCount: 0,
        revenue: 0,
        profit: 0,
        cashAmount: 0,
        upiAmount: 0,
        creditAmount: 0,
        transactions: []
      });
    });

    periodSales.forEach((tx) => {
      const catKey = resolveCategoryKey(tx);
      if (!map.has(catKey)) {
        const isSoft = catKey === 'software_frp';
        map.set(catKey, {
          key: catKey,
          name: isSoft ? 'Software / FRP' : catKey.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()),
          icon: isSoft ? 'Smartphone' : 'Layers',
          gradientFrom: isSoft ? '#8B5CF6' : '#64748B',
          gradientTo: isSoft ? '#EC4899' : '#475569',
          isService: isSoft || catKey.toLowerCase().includes('repair'),
          qty: 0,
          billCount: 0,
          revenue: 0,
          profit: 0,
          cashAmount: 0,
          upiAmount: 0,
          creditAmount: 0,
          transactions: []
        });
      }

      const bucket = map.get(catKey)!;
      const qty = Math.max(1, Number(tx.quantity) || 1);
      const rev = qty * (Number(tx.unitPrice) || 0);

      const prod = productById.get(tx.productId);
      let unitCost = prod ? prod.purchaseCost : 0;
      if (!prod) {
        const isPureService =
          tx.productId === 'repair_service' ||
          tx.productId === 'repairing_frp_service' ||
          bucket.isService;
        if (isPureService) {
          unitCost = 0;
        } else {
          const procCost = latestProcurementCostByProductId.get(tx.productId);
          unitCost = procCost !== undefined ? procCost : (Number(tx.unitPrice) || 0) * 0.65;
        }
      }
      const profit = (Number(tx.unitPrice) - unitCost) * qty;

      bucket.qty += qty;
      bucket.billCount += 1;
      bucket.revenue += rev;
      bucket.profit += profit;

      const mode = (tx.paymentMode || 'Cash').toLowerCase();
      if (mode.includes('upi') || mode.includes('online') || mode.includes('bank') || mode.includes('card')) {
        bucket.upiAmount += rev;
      } else if (mode.includes('credit') || mode.includes('udhaar')) {
        bucket.creditAmount += rev;
      } else {
        bucket.cashAmount += rev;
      }

      bucket.transactions.push(tx);
    });

    return Array.from(map.values()).sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      if (b.qty !== a.qty) return b.qty - a.qty;
      return a.name.localeCompare(b.name);
    });
  }, [categories, periodSales, productById, latestProcurementCostByProductId, softwareCategory]);

  const activeCategory = useMemo(() => {
    if (selectedCategoryKey === 'all') return null;
    return categorySummaries.find((c) => c.key === selectedCategoryKey) || null;
  }, [categorySummaries, selectedCategoryKey]);

  const totals = useMemo(() => {
    if (activeCategory) {
      return {
        qty: activeCategory.qty,
        billCount: activeCategory.billCount,
        revenue: activeCategory.revenue,
        profit: activeCategory.profit,
        cashAmount: activeCategory.cashAmount,
        upiAmount: activeCategory.upiAmount,
        creditAmount: activeCategory.creditAmount
      };
    }
    return categorySummaries.reduce(
      (acc, c) => {
        acc.qty += c.qty;
        acc.billCount += c.billCount;
        acc.revenue += c.revenue;
        acc.profit += c.profit;
        acc.cashAmount += c.cashAmount;
        acc.upiAmount += c.upiAmount;
        acc.creditAmount += c.creditAmount;
        return acc;
      },
      { qty: 0, billCount: 0, revenue: 0, profit: 0, cashAmount: 0, upiAmount: 0, creditAmount: 0 }
    );
  }, [activeCategory, categorySummaries]);

  // Item-wise / work-wise grouping when a specific category is selected
  const itemBreakdown = useMemo<ItemGroup[]>(() => {
    if (!activeCategory) return [];
    const map = new Map<string, ItemGroup>();

    activeCategory.transactions.forEach((tx) => {
      const label = (tx.productName || 'Item').trim();
      const key = label.toLowerCase();
      const qty = Math.max(1, Number(tx.quantity) || 1);
      const rev = qty * (Number(tx.unitPrice) || 0);

      const prod = productById.get(tx.productId);
      let unitCost = prod ? prod.purchaseCost : 0;
      if (!prod) {
        const isPureService =
          tx.productId === 'repair_service' ||
          tx.productId === 'repairing_frp_service' ||
          activeCategory.isService;
        if (isPureService) {
          unitCost = 0;
        } else {
          const procCost = latestProcurementCostByProductId.get(tx.productId);
          unitCost = procCost !== undefined ? procCost : (Number(tx.unitPrice) || 0) * 0.65;
        }
      }
      const profit = (Number(tx.unitPrice) - unitCost) * qty;

      if (!map.has(key)) {
        map.set(key, {
          name: label,
          qty: 0,
          billCount: 0,
          revenue: 0,
          profit: 0,
          avgRate: 0
        });
      }
      const grp = map.get(key)!;
      grp.qty += qty;
      grp.billCount += 1;
      grp.revenue += rev;
      grp.profit += profit;
      grp.avgRate = grp.qty > 0 ? Math.round(grp.revenue / grp.qty) : 0;
    });

    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [activeCategory, productById, latestProcurementCostByProductId]);

  const visibleCategories = useMemo(() => {
    if (showZeroCategories) return categorySummaries;
    return categorySummaries.filter((c) => c.billCount > 0);
  }, [categorySummaries, showZeroCategories]);

  const totalPeriodRevenue = useMemo(
    () => categorySummaries.reduce((sum, c) => sum + c.revenue, 0),
    [categorySummaries]
  );

  const presets: { id: DatePreset; label: string }[] = [
    { id: 'today', label: 'Aaj' },
    { id: 'yesterday', label: 'Kal' },
    { id: '7days', label: '7 Din' },
    { id: 'month', label: 'Mahina' },
    { id: 'all', label: 'All' }
  ];

  const profitMarginPct = totals.revenue > 0 ? Math.round((totals.profit / totals.revenue) * 100) : 0;

  return (
    <section
      id="category-sales-breakdown-section"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 sm:p-3 shadow-md space-y-2 mt-2"
    >
      {/* COMPACT HEADER + DATE PRESETS + COLLAPSE */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-6 h-6 rounded-lg bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/35 flex items-center justify-center shrink-0">
              <BarChart3 className="text-orange-700 dark:text-orange-400" size={13} />
            </div>
            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
              <h3 className="font-display font-bold text-slate-900 dark:text-white text-xs sm:text-[13px] leading-none group-hover:text-orange-300 transition-colors">
                Category-Wise Sales
              </h3>
              <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 px-1.5 py-0.5 rounded">
                {activePeriodLabel}
              </span>
            </div>
          </button>

          {/* Mobile Collapse Button */}
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="md:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
            title={isCollapsed ? 'Expand report' : 'Collapse report'}
          >
            <span>{isCollapsed ? 'Show' : 'Hide'}</span>
            {isCollapsed ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
          </button>
        </div>

        {/* Date Filter Controls + Desktop Collapse */}
        <div className="flex items-center justify-between md:justify-end gap-1.5 flex-wrap">
          <div className="inline-flex items-center bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
            {presets.map((p) => {
              const active = datePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-orange-500 text-[#0F1117]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <label
            className={`inline-flex items-center gap-1 bg-slate-100/80 dark:bg-[#090D16] border rounded-lg px-1.5 py-0.5 text-[10px] font-mono transition-colors cursor-pointer ${
              datePreset === 'custom'
                ? 'border-orange-500 text-orange-700 dark:text-orange-400'
                : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Koi bhi tarikh chunein"
          >
            <Calendar size={10} />
            <input
              type="date"
              value={customDate}
              max={getLocalDateKey(new Date())}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setDatePreset('custom');
              }}
              className="bg-transparent text-[10px] font-mono text-slate-900 dark:text-white focus:outline-none w-[96px] cursor-pointer [color-scheme:dark]"
            />
          </label>

          {/* Desktop Collapse Toggle */}
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="hidden md:inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
            title={isCollapsed ? 'Expand report' : 'Collapse report'}
          >
            <span>{isCollapsed ? 'Show' : 'Hide'}</span>
            {isCollapsed ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
          </button>
        </div>
      </div>

      {/* SLIM 1-LINE INLINE SUMMARY + CATEGORY PICKER */}
      <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
        <div className="flex items-center flex-wrap gap-x-3 gap-y-1">
          <span className="text-slate-500 dark:text-slate-400">
            Sold: <strong className="text-slate-900 dark:text-white tabular-nums">{totals.qty}</strong>{' '}
            <span className="text-[9.5px] text-slate-500 dark:text-slate-400">({totals.billCount}b)</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Sale: <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(totals.revenue)}</strong>
          </span>
          {isAdmin ? (
            <span className="text-slate-500 dark:text-slate-400">
              Profit: <strong className="text-orange-700 dark:text-orange-400 tabular-nums">{formatCurrency(Math.round(totals.profit))}</strong>{' '}
              <span className="text-[9.5px] text-slate-500 dark:text-slate-400">({profitMarginPct}%)</span>
            </span>
          ) : (
            totals.creditAmount > 0 && (
              <span className="text-slate-500 dark:text-slate-400">
                Udhaar: <strong className="text-amber-700 dark:text-amber-400 tabular-nums">{formatCurrency(totals.creditAmount)}</strong>
              </span>
            )
          )}
          {(totals.cashAmount > 0 || totals.upiAmount > 0) && (
            <span className="hidden sm:inline text-[9.5px] text-slate-500 dark:text-slate-400">
              Cash {formatCurrency(totals.cashAmount)} · UPI {formatCurrency(totals.upiAmount)}
            </span>
          )}
        </div>

        {/* Compact Category Dropdown (Instant Jump to Any Category) */}
        <select
          aria-label="Select Category"
          value={selectedCategoryKey}
          onChange={(e) => {
            setSelectedCategoryKey(e.target.value);
            setShowBillsList(false);
            if (isCollapsed) setIsCollapsed(false);
          }}
          className="bg-white dark:bg-[#111827] border border-[#2B344D] rounded-md px-2 py-0.5 text-[10px] font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 cursor-pointer max-w-[165px]"
        >
          <option value="all">All Categories ({periodSales.length})</option>
          {categorySummaries.map((cat) => (
            <option key={cat.key} value={cat.key}>
              {cat.name} ({cat.qty})
            </option>
          ))}
        </select>
      </div>

      {/* EXPANDABLE COMPACT BODY */}
      {!isCollapsed && (
        <>
          {!activeCategory ? (
            <div className="space-y-1.5">
              {visibleCategories.length === 0 ? (
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-dashed border-[#2B344D] rounded-lg px-3 py-3 text-center">
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {activePeriodLabel} me koi sale nahi hai — upar se <span className="text-slate-800 dark:text-slate-100">Kal / 7 Din / Mahina</span> select karein.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {visibleCategories.map((cat) => {
                    const sharePct =
                      totalPeriodRevenue > 0 ? Math.round((cat.revenue / totalPeriodRevenue) * 100) : 0;
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => {
                          setSelectedCategoryKey(cat.key);
                          setShowBillsList(false);
                        }}
                        className="w-full text-left bg-slate-100/80 dark:bg-[#090D16] hover:bg-[#141825] border border-slate-200 dark:border-slate-800 hover:border-[#3b445e] rounded-lg px-2.5 py-2 transition-all group cursor-pointer flex items-center justify-between gap-2"
                      >
                        {/* Left: Icon + Name + Qty */}
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div
                            className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                            }}
                          >
                            <CategoryIcon name={cat.icon} className="text-white" size={12} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11.5px] font-bold text-slate-900 dark:text-white truncate group-hover:text-orange-300 transition-colors">
                                {cat.name}
                              </span>
                              <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                {cat.qty} {cat.isService ? (cat.qty === 1 ? 'job' : 'jobs') : cat.qty === 1 ? 'pc' : 'pcs'}
                              </span>
                            </div>
                            {/* Compact Share Bar */}
                            <div className="flex items-center gap-1.5 mt-1">
                              <div className="flex-1 max-w-[110px] h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.max(cat.revenue > 0 ? 5 : 0, sharePct)}%`,
                                    background: `linear-gradient(90deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                                  }}
                                />
                              </div>
                              <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                {sharePct}%
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Right: Revenue + Profit + Arrow */}
                        <div className="flex items-center gap-1.5 shrink-0 text-right">
                          <div>
                            <p className="text-[11.5px] font-mono font-bold text-emerald-700 dark:text-emerald-400 leading-tight tabular-nums">
                              {formatCurrency(cat.revenue)}
                            </p>
                            {isAdmin && (
                              <p className="text-[9px] font-mono text-orange-400/90 leading-tight tabular-nums">
                                +{formatCurrency(Math.round(cat.profit))}
                              </p>
                            )}
                          </div>
                          <ChevronRight
                            size={13}
                            className="text-slate-500 dark:text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {categorySummaries.length > visibleCategories.length && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowZeroCategories((prev) => !prev)}
                    className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    {showZeroCategories
                      ? 'Zero-sale chhupayein'
                      : `+ ${categorySummaries.length - visibleCategories.length} zero-sale categories`}
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* COMPACT DRILL-DOWN VIEW */
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategoryKey('all');
                      setShowBillsList(false);
                    }}
                    className="px-1.5 py-0.5 rounded bg-white dark:bg-[#111827] border border-[#2B344D] text-[10px] font-mono text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft size={10} /> All
                  </button>
                  <div
                    className="w-5 h-5 rounded flex items-center justify-center shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${activeCategory.gradientFrom}, ${activeCategory.gradientTo})`
                    }}
                  >
                    <CategoryIcon name={activeCategory.icon} className="text-white" size={11} />
                  </div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{activeCategory.name}</span>
                </div>

                {activeCategory.transactions.length > 0 && (
                  <div className="inline-flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-md p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowBillsList(false)}
                      className={`px-2 py-0.5 rounded text-[9.5px] font-mono font-semibold cursor-pointer ${
                        !showBillsList ? 'bg-blue-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Items ({itemBreakdown.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBillsList(true)}
                      className={`px-2 py-0.5 rounded text-[9.5px] font-mono font-semibold cursor-pointer ${
                        showBillsList ? 'bg-blue-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Bills ({activeCategory.billCount})
                    </button>
                  </div>
                )}
              </div>

              {activeCategory.transactions.length === 0 ? (
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-dashed border-[#2B344D] rounded-lg p-3 text-center">
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {activePeriodLabel} me "{activeCategory.name}" me koi sale nahi hui.
                  </p>
                </div>
              ) : !showBillsList ? (
                <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
                  {itemBreakdown.map((item, idx) => (
                    <div
                      key={`${item.name}_${idx}`}
                      className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">{item.name}</p>
                        <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                          {item.qty} {activeCategory.isService ? (item.qty === 1 ? 'job' : 'jobs') : item.qty === 1 ? 'pc' : 'pcs'} · Avg {formatCurrency(item.avgRate)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatCurrency(item.revenue)}
                        </p>
                        {isAdmin && (
                          <p className="text-[9px] font-mono text-orange-700 dark:text-orange-400 tabular-nums">
                            +{formatCurrency(Math.round(item.profit))}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
                  {activeCategory.transactions
                    .slice()
                    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                    .map((tx) => {
                      const qty = Math.max(1, Number(tx.quantity) || 1);
                      const total = qty * (Number(tx.unitPrice) || 0);
                      return (
                        <div
                          key={tx.id}
                          className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">{tx.productName}</p>
                            <p className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {new Date(tx.date).toLocaleString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                              {tx.customerName ? ` · ${tx.customerName}` : ''}
                              {tx.paymentMode ? ` · ${tx.paymentMode}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatCurrency(total)}
                            </p>
                            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                              {qty} × ₹{tx.unitPrice}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
