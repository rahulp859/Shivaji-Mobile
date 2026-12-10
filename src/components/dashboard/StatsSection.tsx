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
    <div className="grid grid-cols-2 gap-2">
      {/* REVENUE */}
      <div className="bg-[#171A24] border border-[#202533] p-2 rounded-xl relative overflow-hidden flex flex-col justify-between h-[70px]">
        <div className="absolute top-0 right-0 w-8 h-8 bg-[#5B8DEF]/5 rounded-bl-full flex items-center justify-center pointer-events-none">
          <TrendingUp className="text-[#5B8DEF] opacity-25" size={10} />
        </div>
        <div className="flex items-center gap-1">
          <div className="w-1.5 h-1.5 rounded-full bg-[#5B8DEF]"></div>
          <span className="text-[8px] font-mono font-bold text-gray-500 uppercase tracking-tighter">Gross Revenue</span>
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-display font-black text-white leading-none">
            {formatCurrency(stats.revenue)}
          </span>
          <span className="text-[7px] font-mono text-[#5B8DEF] font-bold mt-0.5">NET_YIELD: OK</span>
        </div>
      </div>

      {/* PROFIT (Owner-only) */}
      {isAdmin && (
        <div className="bg-[#171A24] border border-[#202533] p-2 rounded-xl relative overflow-hidden flex flex-col justify-between h-[70px]">
          <div className="absolute top-0 right-0 w-8 h-8 bg-[#2DD4BF]/5 rounded-bl-full flex items-center justify-center pointer-events-none">
            <TrendingUp className="text-[#2DD4BF] opacity-25" size={10} />
          </div>
          <div className="flex items-center gap-1">
            <div className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF]"></div>
            <span className="text-[8px] font-mono font-bold text-gray-500 uppercase tracking-tighter">Net Profit</span>
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-display font-black text-[#2DD4BF] leading-none">
              {formatCurrency(stats.netProfit)}
            </span>
            <span className="text-[7px] font-mono text-gray-500 mt-0.5 uppercase tracking-tight">Margin: {Math.round(stats.profitMargin)}%</span>
          </div>
        </div>
      )}

      {/* ASSET VALUATION (Owner-only) */}
      {isAdmin && (
        <div className="bg-[#171A24] border border-[#202533] p-2 rounded-xl relative overflow-hidden flex flex-col justify-between h-[70px]">
          <div className="absolute top-0 right-0 w-8 h-8 bg-[#8B5CF6]/5 rounded-bl-full flex items-center justify-center pointer-events-none">
            <Package className="text-[#8B5CF6] opacity-25" size={10} />
          </div>
          <div className="flex items-center gap-1">
            <div className="w-1.5 h-1.5 rounded-full bg-[#8B5CF6]"></div>
            <span className="text-[8px] font-mono font-bold text-gray-500 uppercase tracking-tighter">Stock Valuation</span>
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-display font-black text-white leading-none">
              {formatCurrency(stats.valuation)}
            </span>
            <span className="text-[7px] font-mono text-gray-500 mt-0.5 uppercase tracking-tight">In-Cockpit Assets</span>
          </div>
        </div>
      )}

      {/* DEFICITS / LOW STOCK */}
      <button 
        onClick={() => setActiveTab('inventory')}
        className="bg-[#171A24] border border-[#202533] p-2 rounded-xl relative overflow-hidden flex flex-col justify-between h-[70px] text-left active:scale-95 transition-transform"
      >
        <div className="absolute top-0 right-0 w-8 h-8 bg-amber-500/5 rounded-bl-full flex items-center justify-center pointer-events-none">
          <AlertTriangle className={`text-amber-500 opacity-25 ${stats.lowStockCount > 0 ? 'animate-pulse' : ''}`} size={10} />
        </div>
        <div className="flex items-center gap-1">
          <div className={`w-1.5 h-1.5 rounded-full ${stats.lowStockCount > 0 ? 'bg-amber-500' : 'bg-[#2DD4BF]'}`}></div>
          <span className="text-[8px] font-mono font-bold text-gray-500 uppercase tracking-tighter">Stock Deficits</span>
        </div>
        <div className="flex flex-col">
          <span className={`text-sm font-display font-black leading-none ${stats.lowStockCount > 0 ? 'text-amber-500' : 'text-white'}`}>
            {stats.lowStockCount} Items
          </span>
          <span className={`text-[7px] font-mono mt-0.5 uppercase tracking-tight ${stats.lowStockCount > 0 ? 'text-amber-500' : 'text-gray-500'}`}>
            {stats.lowStockCount > 0 ? 'REFILL REQUIRED' : 'Levels Optimal'}
          </span>
        </div>
      </button>
    </div>
  );
};
