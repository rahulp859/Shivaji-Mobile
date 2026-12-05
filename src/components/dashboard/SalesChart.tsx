import React from 'react';
import { TrendingUp } from 'lucide-react';

interface SalesChartProps {
  chartData: Array<{ name: string; amount: number }>;
  maxAmount: number;
  formatCurrency: (val: number) => string;
}

export const SalesChart: React.FC<SalesChartProps> = ({ chartData, maxAmount, formatCurrency }) => {
  return (
    <div className="bg-[#171A24] border border-[#202533] p-4 rounded-2xl">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-mono text-[#5B8DEF] font-semibold tracking-wider uppercase">Outbound Sales Telemetry (Past 7 Days)</span>
        <span className="text-[10px] text-gray-400 font-mono">Live Sync</span>
      </div>
      
      {/* Custom SVG Line Chart */}
      <div className="w-full h-32 flex items-end justify-between pt-4 pb-1 px-1 relative">
        {/* Background Grid Lines */}
        <div className="absolute inset-x-0 top-4 border-t border-gray-800/50"></div>
        <div className="absolute inset-x-0 top-1/2 border-t border-gray-800/50"></div>
        <div className="absolute inset-x-0 bottom-6 border-t border-gray-800/50"></div>

        {chartData.map((d, idx) => {
          const heightPct = d.amount > 0 ? (d.amount / maxAmount) * 75 : 4;
          return (
            <div key={idx} className="flex flex-col items-center flex-1 group z-10">
              <div className="relative w-full flex justify-center h-20 items-end">
                {/* Glowing Bar */}
                <div 
                  style={{ height: `${heightPct}%` }}
                  className="w-4 bg-gradient-to-t from-[#5B8DEF]/30 to-[#5B8DEF] rounded-t-sm group-hover:to-[#2DD4BF] group-hover:from-[#2DD4BF]/30 transition-all duration-300 relative"
                >
                  {/* Tooltip */}
                  <div className="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 bg-[#0F1117] border border-[#202533] text-[10px] font-mono text-white px-1.5 py-0.5 rounded shadow-xl whitespace-nowrap transition-opacity pointer-events-none">
                    {formatCurrency(d.amount)}
                  </div>
                </div>
              </div>
              <span className="text-[9px] font-mono text-gray-500 mt-2">{d.name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
