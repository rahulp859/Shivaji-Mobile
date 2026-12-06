import React, { useMemo, useState } from 'react';
import { Category, Product, Transaction } from '../../types';
import { CategoryIcon } from '../CategoryIcon';
import {
  BarChart3,
  Calendar,
  ChevronRight,
  ArrowLeft,
  Package,
  IndianRupee,
  TrendingUp,
  Receipt,
  Layers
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
    if (datePreset === '7days') return 'Pichle 7 Din';
    if (datePreset === 'month') {
      return now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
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

    // Seed all defined categories so they appear in selector chips & optional zero list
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

      // Compute purchase cost identically to DashboardView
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
    { id: 'month', label: 'Is Mahine' },
    { id: 'all', label: 'All Time' }
  ];

  return (
    <section
      id="category-sales-breakdown-section"
      className="bg-[#171A24] border border-[#202533] rounded-2xl p-3.5 sm:p-4 shadow-lg space-y-3.5 mt-3"
    >
      {/* HEADER + DATE RANGE FILTERS */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 border-b border-[#202533] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500/20 to-emerald-500/20 border border-orange-500/30 flex items-center justify-center shrink-0">
            <BarChart3 className="text-orange-400" size={16} />
          </div>
          <div>
            <h3 className="font-display font-bold text-white text-sm leading-tight">
              Category-Wise Kamai &amp; Sales Report
            </h3>
            <p className="text-[10px] font-mono text-gray-400 mt-0.5">
              {activePeriodLabel} • {activeCategory ? `${activeCategory.name} ka hisaab` : 'Har category se kitne item bike aur kitni kamai hui'}
            </p>
          </div>
        </div>

        {/* Date Preset Buttons + Custom Date */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-[#0F1117] border border-[#202533] rounded-xl p-0.5 flex-wrap">
            {presets.map((p) => {
              const active = datePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-orange-500 text-[#0F1117] shadow-sm'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <label
            className={`flex items-center gap-1 bg-[#0F1117] border rounded-xl px-2 py-1 text-[10px] font-mono transition-colors cursor-pointer ${
              datePreset === 'custom'
                ? 'border-orange-500 text-orange-400'
                : 'border-[#202533] text-gray-400 hover:text-white'
            }`}
            title="Koi bhi tarikh chunein"
          >
            <Calendar size={11} />
            <input
              type="date"
              value={customDate}
              max={getLocalDateKey(new Date())}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setDatePreset('custom');
              }}
              className="bg-transparent text-[10px] font-mono text-white focus:outline-none w-[104px] cursor-pointer [color-scheme:dark]"
            />
          </label>
        </div>
      </div>

      {/* CATEGORY QUICK SELECTOR BAR */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
        <button
          type="button"
          onClick={() => {
            setSelectedCategoryKey('all');
            setShowBillsList(false);
          }}
          className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[10px] font-mono font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
            selectedCategoryKey === 'all'
              ? 'bg-[#5B8DEF]/15 border-[#5B8DEF] text-[#5B8DEF]'
              : 'bg-[#0F1117] border-[#202533] text-gray-400 hover:text-white hover:border-[#343c52]'
          }`}
        >
          <Layers size={11} />
          All Categories
          <span className="px-1.5 py-0.2 rounded-md bg-black/30 text-[9px]">
            {periodSales.reduce((s, t) => s + Math.max(1, Number(t.quantity) || 1), 0)}
          </span>
        </button>

        {categorySummaries.map((cat) => {
          const isSelected = selectedCategoryKey === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => {
                setSelectedCategoryKey(cat.key);
                setShowBillsList(false);
              }}
              className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[10px] font-mono font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                isSelected
                  ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                  : cat.billCount > 0
                    ? 'bg-[#0F1117] border-[#202533] text-gray-200 hover:border-[#3b445e]'
                    : 'bg-[#0F1117]/60 border-[#202533]/60 text-gray-500 hover:text-gray-300'
              }`}
            >
              <CategoryIcon name={cat.icon} size={11} />
              <span>{cat.name}</span>
              {cat.qty > 0 && (
                <span
                  className={`px-1.5 rounded-md text-[9px] font-bold ${
                    isSelected ? 'bg-emerald-500/30 text-emerald-200' : 'bg-[#171A24] text-orange-400'
                  }`}
                >
                  {cat.qty}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* LIVE KPI SUMMARY STRIP FOR SELECTED DATE + CATEGORY */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <div className="bg-[#0F1117] border border-[#202533] rounded-xl p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-mono uppercase text-gray-400">
              {activeCategory?.isService ? 'Total Jobs Done' : 'Total Items / Jobs Sold'}
            </span>
            <Package size={12} className="text-[#5B8DEF]" />
          </div>
          <p className="text-base sm:text-lg font-display font-bold text-white mt-1 leading-none">
            {totals.qty}{' '}
            <span className="text-[10px] font-mono font-normal text-gray-400">
              {activeCategory?.isService ? 'jobs' : 'pcs/jobs'}
            </span>
          </p>
          <p className="text-[9px] font-mono text-gray-500 mt-1">
            {totals.billCount} {totals.billCount === 1 ? 'bill entry' : 'bill entries'}
          </p>
        </div>

        <div className="bg-[#0F1117] border border-[#202533] rounded-xl p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-mono uppercase text-gray-400">Total Kamai (Sale)</span>
            <IndianRupee size={12} className="text-emerald-400" />
          </div>
          <p className="text-base sm:text-lg font-display font-bold text-emerald-400 mt-1 leading-none font-mono">
            {formatCurrency(totals.revenue)}
          </p>
          <p className="text-[9px] font-mono text-gray-500 mt-1 truncate">
            Cash {formatCurrency(totals.cashAmount)} • UPI {formatCurrency(totals.upiAmount)}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-[#0F1117] border border-[#202533] rounded-xl p-2.5">
          {isAdmin ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-mono uppercase text-gray-400">Estimated Profit</span>
                <TrendingUp size={12} className="text-orange-400" />
              </div>
              <p className="text-base sm:text-lg font-display font-bold text-orange-400 mt-1 leading-none font-mono">
                {formatCurrency(Math.round(totals.profit))}
              </p>
              <p className="text-[9px] font-mono text-gray-500 mt-1">
                {totals.revenue > 0
                  ? `${Math.round((totals.profit / totals.revenue) * 100)}% margin`
                  : '0% margin'}
              </p>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-mono uppercase text-gray-400">Udhaar / Credit</span>
                <Receipt size={12} className="text-amber-400" />
              </div>
              <p className="text-base sm:text-lg font-display font-bold text-amber-400 mt-1 leading-none font-mono">
                {formatCurrency(totals.creditAmount)}
              </p>
              <p className="text-[9px] font-mono text-gray-500 mt-1">
                Cash + UPI: {formatCurrency(totals.cashAmount + totals.upiAmount)}
              </p>
            </>
          )}
        </div>
      </div>

      {/* BODY: ALL CATEGORIES OVERVIEW OR DRILL-DOWN VIEW */}
      {!activeCategory ? (
        <div className="space-y-2.5">
          {visibleCategories.length === 0 ? (
            <div className="bg-[#0F1117] border border-dashed border-[#2B344D] rounded-xl p-6 text-center space-y-1.5">
              <p className="text-xs font-semibold text-gray-300">
                {activePeriodLabel} me abhi koi sale record nahi hai
              </p>
              <p className="text-[10px] font-mono text-gray-500">
                Upar se "Kal", "7 Din", "Is Mahine" ya koi aur tarikh select karke purana hisaab dekh sakte hain.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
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
                    className="text-left bg-[#0F1117] hover:bg-[#131722] border border-[#202533] hover:border-[#3b445e] rounded-xl p-3 transition-all group cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm"
                          style={{
                            background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                          }}
                        >
                          <CategoryIcon name={cat.icon} className="text-white" size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate group-hover:text-orange-300 transition-colors">
                            {cat.name}
                          </p>
                          <p className="text-[10px] font-mono text-gray-400">
                            <span className="text-white font-semibold">{cat.qty}</span>{' '}
                            {cat.isService ? (cat.qty === 1 ? 'job' : 'jobs') : cat.qty === 1 ? 'item' : 'items'} sold
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-center gap-1">
                        <div>
                          <p className="text-xs font-mono font-bold text-emerald-400">
                            {formatCurrency(cat.revenue)}
                          </p>
                          {isAdmin && (
                            <p className="text-[9px] font-mono text-orange-400/90">
                              Profit {formatCurrency(Math.round(cat.profit))}
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          size={14}
                          className="text-gray-500 group-hover:text-white group-hover:translate-x-0.5 transition-all"
                        />
                      </div>
                    </div>

                    {/* Revenue share bar */}
                    <div className="space-y-1">
                      <div className="w-full h-1.5 bg-[#1B2030] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(cat.revenue > 0 ? 4 : 0, sharePct)}%`,
                            background: `linear-gradient(90deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[9px] font-mono text-gray-500">
                        <span>{cat.billCount} {cat.billCount === 1 ? 'bill' : 'bills'}</span>
                        <span>{sharePct}% share</span>
                      </div>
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
                className="text-[10px] font-mono text-gray-400 hover:text-white underline cursor-pointer"
              >
                {showZeroCategories
                  ? 'Zero-sale categories chhupayein'
                  : `+ ${categorySummaries.length - visibleCategories.length} categories with ₹0 sale dikhayein`}
              </button>
            </div>
          )}
        </div>
      ) : (
        /* SPECIFIC CATEGORY DRILL-DOWN */
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryKey('all');
                  setShowBillsList(false);
                }}
                className="px-2 py-1 rounded-lg bg-[#171A24] border border-[#2B344D] text-[10px] font-mono text-gray-300 hover:text-white flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <ArrowLeft size={11} /> All
              </button>
              <div
                className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${activeCategory.gradientFrom}, ${activeCategory.gradientTo})`
                }}
              >
                <CategoryIcon name={activeCategory.icon} className="text-white" size={12} />
              </div>
              <span className="text-xs font-bold text-white truncate">{activeCategory.name}</span>
              <span className="text-[10px] font-mono text-gray-400 hidden sm:inline">
                ({activePeriodLabel})
              </span>
            </div>

            {activeCategory.transactions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBillsList((prev) => !prev)}
                className="text-[10px] font-mono text-[#5B8DEF] hover:text-[#2DD4BF] shrink-0 cursor-pointer"
              >
                {showBillsList ? 'Item Summary dikhayein' : `All ${activeCategory.billCount} Bills dekhein`}
              </button>
            )}
          </div>

          {activeCategory.transactions.length === 0 ? (
            <div className="bg-[#0F1117] border border-dashed border-[#2B344D] rounded-xl p-5 text-center space-y-1">
              <p className="text-xs font-semibold text-gray-300">
                {activePeriodLabel} me "{activeCategory.name}" me koi sale nahi hui
              </p>
              <p className="text-[10px] font-mono text-gray-500">
                Koi aur din (Kal / 7 Din / Is Mahine) select karke check kar sakte hain.
              </p>
            </div>
          ) : !showBillsList ? (
            /* Item-wise / Work-wise breakdown */
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {itemBreakdown.map((item, idx) => (
                <div
                  key={`${item.name}_${idx}`}
                  className="bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{item.name}</p>
                    <p className="text-[10px] font-mono text-gray-400 mt-0.5">
                      Sold: <span className="text-white font-semibold">{item.qty}</span>{' '}
                      {activeCategory.isService ? (item.qty === 1 ? 'job' : 'jobs') : item.qty === 1 ? 'pc' : 'pcs'}
                      {' • '}Avg {formatCurrency(item.avgRate)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-bold text-emerald-400">
                      {formatCurrency(item.revenue)}
                    </p>
                    {isAdmin && (
                      <p className="text-[9px] font-mono text-orange-400">
                        Profit {formatCurrency(Math.round(item.profit))}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* Individual Bills / Entries timeline for this category */
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {activeCategory.transactions
                .slice()
                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                .map((tx) => {
                  const qty = Math.max(1, Number(tx.quantity) || 1);
                  const total = qty * (Number(tx.unitPrice) || 0);
                  return (
                    <div
                      key={tx.id}
                      className="bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{tx.productName}</p>
                        <p className="text-[10px] font-mono text-gray-400 mt-0.5 truncate">
                          {new Date(tx.date).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                          {tx.customerName ? ` • ${tx.customerName}` : ''}
                          {tx.paymentMode ? ` • ${tx.paymentMode}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-mono font-bold text-emerald-400">
                          {formatCurrency(total)}
                        </p>
                        <p className="text-[9px] font-mono text-gray-500">
                          Qty {qty} × ₹{tx.unitPrice}
                        </p>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
