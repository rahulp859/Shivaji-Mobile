import React from 'react';
import { TrendingUp } from 'lucide-react';

interface SalesChartProps {
  chartData: Array<{ name: string; amount: number }>;
  maxAmount: number;
  formatCurrency: (val: number) => string;
}

export const SalesChart: React.FC<SalesChartProps> = ({ chartData, maxAmount, formatCurrency }) => {
  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-xs dark:shadow-none">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-mono text-blue-600 dark:text-blue-400 font-semibold tracking-wider uppercase">Outbound Sales Telemetry (Past 7 Days)</span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Live Sync</span>
      </div>
      
      {/* Custom Bar Chart */}
      <div className="w-full h-32 flex items-end justify-between pt-4 pb-1 px-1 relative">
        {/* Background Grid Lines */}
        <div className="absolute inset-x-0 top-4 border-t border-slate-200 dark:border-slate-800/70"></div>
        <div className="absolute inset-x-0 top-1/2 border-t border-slate-200 dark:border-slate-800/70"></div>
        <div className="absolute inset-x-0 bottom-6 border-t border-slate-200 dark:border-slate-800/70"></div>

        {chartData.map((d, idx) => {
          const heightPct = d.amount > 0 ? (d.amount / maxAmount) * 75 : 4;
          return (
            <div key={idx} className="flex flex-col items-center flex-1 group z-10">
              <div className="relative w-full flex justify-center h-20 items-end">
                {/* Bar */}
                <div 
                  style={{ height: `${heightPct}%` }}
                  className="w-4 bg-gradient-to-t from-blue-500/40 to-blue-600 dark:from-blue-500/30 dark:to-blue-400 rounded-t-sm group-hover:to-teal-500 group-hover:from-teal-500/40 transition-all duration-300 relative"
                >
                  {/* Tooltip */}
                  <div className="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 bg-slate-900 dark:bg-[#090D16] border border-slate-700 dark:border-slate-800 text-[10px] font-mono text-white px-1.5 py-0.5 rounded shadow-xl whitespace-nowrap transition-opacity pointer-events-none">
                    {formatCurrency(d.amount)}
                  </div>
                </div>
              </div>
              <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 mt-2">{d.name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
