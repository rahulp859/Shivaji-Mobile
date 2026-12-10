import React from 'react';
import { TrendingUp, Package, AlertTriangle, IndianRupee } from 'lucide-react';
import { Product } from '../../types';

interface StatsSectionProps {
  isAdmin?: boolean;
  stats: {
    revenue: number;
    netProfit: number;
    valuation: number;
    lowStockCount: number;
    profitMargin: number;
  };
  formatCurrency: (val: number) => string;
  setActiveTab: (tab: string) => void;
}

export const StatsSection: React.FC<StatsSectionProps> = ({ isAdmin = false, stats, formatCurrency, setActiveTab }) => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {/* REVENUE */}
      <div
        className="p-4 sm:p-5 rounded-2xl border flex flex-col justify-between gap-3 transition-all"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          boxShadow: 'var(--theme-shadow)'
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--theme-text-muted)' }}>
            Gross Revenue
          </span>
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--theme-accent-soft)', color: 'var(--theme-accent)' }}
          >
            <IndianRupee size={15} />
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-lg sm:text-xl font-bold tabular-nums leading-tight" style={{ color: 'var(--theme-text)' }}>
            {formatCurrency(stats.revenue)}
          </span>
          <span className="text-[11px] font-medium" style={{ color: 'var(--theme-accent)' }}>
            Live Sales Total
          </span>
        </div>
      </div>

      {/* PROFIT (Owner-only) */}
      {isAdmin && (
        <div
          className="p-4 sm:p-5 rounded-2xl border flex flex-col justify-between gap-3 transition-all"
          style={{
            backgroundColor: 'var(--theme-card)',
            borderColor: 'var(--theme-border)',
            boxShadow: 'var(--theme-shadow)'
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--theme-text-muted)' }}>
              Net Profit
            </span>
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--theme-positive-soft)', color: 'var(--theme-positive)' }}
            >
              <TrendingUp size={15} />
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-lg sm:text-xl font-bold tabular-nums leading-tight" style={{ color: 'var(--theme-positive)' }}>
              {formatCurrency(stats.netProfit)}
            </span>
            <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--theme-text-muted)' }}>
              Margin: {Math.round(stats.profitMargin)}%
            </span>
          </div>
        </div>
      )}

      {/* ASSET VALUATION (Owner-only) */}
      {isAdmin && (
        <div
          className="p-4 sm:p-5 rounded-2xl border flex flex-col justify-between gap-3 transition-all"
          style={{
            backgroundColor: 'var(--theme-card)',
            borderColor: 'var(--theme-border)',
            boxShadow: 'var(--theme-shadow)'
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--theme-text-muted)' }}>
              Stock Value
            </span>
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--theme-accent-soft)', color: 'var(--theme-accent)' }}
            >
              <Package size={15} />
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-lg sm:text-xl font-bold tabular-nums leading-tight" style={{ color: 'var(--theme-text)' }}>
              {formatCurrency(stats.valuation)}
            </span>
            <span className="text-[11px] font-medium" style={{ color: 'var(--theme-text-muted)' }}>
              Active Inventory
            </span>
          </div>
        </div>
      )}

      {/* LOW STOCK */}
      <button
        type="button"
        onClick={() => setActiveTab('inventory')}
        className="p-4 sm:p-5 rounded-2xl border flex flex-col justify-between gap-3 text-left active:scale-[0.98] transition-all cursor-pointer"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: stats.lowStockCount > 0 ? 'var(--theme-negative-border)' : 'var(--theme-border)',
          boxShadow: 'var(--theme-shadow)'
        }}
      >
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--theme-text-muted)' }}>
            Low Stock
          </span>
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={
              stats.lowStockCount > 0
                ? { backgroundColor: 'var(--theme-negative-soft)', color: 'var(--theme-negative)' }
                : { backgroundColor: 'var(--theme-positive-soft)', color: 'var(--theme-positive)' }
            }
          >
            <AlertTriangle size={15} />
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span
            className="text-lg sm:text-xl font-bold tabular-nums leading-tight"
            style={{ color: stats.lowStockCount > 0 ? 'var(--theme-negative)' : 'var(--theme-text)' }}
          >
            {stats.lowStockCount} Items
          </span>
          <span
            className="text-[11px] font-medium"
            style={{ color: stats.lowStockCount > 0 ? 'var(--theme-negative)' : 'var(--theme-positive)' }}
          >
            {stats.lowStockCount > 0 ? 'Refill Required' : 'Stock Healthy'}
          </span>
        </div>
      </button>
    </div>
  );
};
