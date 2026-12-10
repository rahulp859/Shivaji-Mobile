import React from 'react';
import { Wrench, CheckCircle2, RotateCcw } from 'lucide-react';
import { Transaction } from '../../types';

interface RepairTrackerProps {
  recentRepairs: Transaction[];
  formatCurrency: (val: number) => string;
}

export const RepairTracker: React.FC<RepairTrackerProps> = ({ recentRepairs, formatCurrency }) => {
  if (recentRepairs.length === 0) return null;

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
      <div className="flex items-center justify-between mb-3 border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <Wrench size={14} className="text-teal-700 dark:text-teal-300" />
          <span className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest">Recent Repairing History (7 Days)</span>
        </div>
        <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400">{recentRepairs.length} Services</span>
      </div>

      <div className="space-y-2.5 max-h-[160px] overflow-y-auto no-scrollbar">
        {recentRepairs.map((tx) => (
          <div key={tx.id} className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl flex items-center justify-between group">
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-slate-900 dark:text-white truncate">{tx.productName}</span>
                <span className="text-[8px] font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-500 px-1 rounded border border-emerald-500/10 uppercase">COMPLETED</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-[9px] text-slate-500 dark:text-slate-400 font-medium truncate max-w-[150px]">
                  {tx.customerName || 'Walk-in'} • {tx.paymentMode || 'Cash'}
                </p>
                <span className="text-[8px] text-gray-600 font-mono">
                  {new Date(tx.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                </span>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-mono font-bold text-teal-700 dark:text-teal-300">{formatCurrency(tx.unitPrice)}</p>
              <div className="flex items-center justify-end gap-1 text-[8px] text-gray-600 font-mono">
                <CheckCircle2 size={8} /> <span>Settled</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
