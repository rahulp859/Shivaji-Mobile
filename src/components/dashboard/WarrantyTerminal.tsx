import React from 'react';
import { ShieldAlert, Search, X, RotateCcw, AlertTriangle, Calendar } from 'lucide-react';
import { Product, Transaction } from '../../types';

interface WarrantyTerminalProps {
  isWarrantyTerminalOpen: boolean;
  setIsWarrantyTerminalOpen: (val: boolean) => void;
  warrantyProducts: Product[];
  claimProductId: string;
  setClaimProductId: (id: string) => void;
  claimCustomerSearch: string;
  setClaimCustomerSearch: (val: string) => void;
  claimNotes: string;
  setClaimNotes: (val: string) => void;
  matchedSales: Transaction[];
  handleProcessWarrantyClaim: (selectedTx: Transaction | null, customerNameVal?: string, customerPhoneVal?: string) => void;
}

export const WarrantyTerminal: React.FC<WarrantyTerminalProps> = ({
  isWarrantyTerminalOpen,
  setIsWarrantyTerminalOpen,
  warrantyProducts,
  claimProductId,
  setClaimProductId,
  claimCustomerSearch,
  setClaimCustomerSearch,
  claimNotes,
  setClaimNotes,
  matchedSales,
  handleProcessWarrantyClaim,
}) => {
  if (!isWarrantyTerminalOpen) return null;

  return (
    <div className="bg-white dark:bg-[#111827] border border-amber-200 dark:border-amber-500/35 rounded-2xl overflow-hidden shadow-xl animate-fadeIn">
      <div className="bg-amber-50 dark:bg-amber-500/15 px-4 py-2.5 border-b border-amber-200 dark:border-amber-500/35 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldAlert size={14} className="text-amber-500" />
          <span className="text-[10px] font-mono font-bold text-amber-500 uppercase tracking-widest">Warranty Replacement Cockpit</span>
        </div>
        <button onClick={() => setIsWarrantyTerminalOpen(false)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white">
          <X size={14} />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Step 1: Pick Warranty Covered Asset */}
        <div>
          <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-2">1. Select Coverage Asset</label>
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {warrantyProducts.length === 0 ? (
              <p className="text-[9px] text-gray-600 italic">No warranty-eligible assets found in registry.</p>
            ) : (
              warrantyProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setClaimProductId(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold border transition-all active:scale-95 flex-shrink-0 ${
                    claimProductId === p.id
                      ? 'bg-amber-500 border-amber-500 text-[#0F1117]'
                      : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.name.toUpperCase()}
                </button>
              ))
            )}
          </div>
        </div>

        {claimProductId && (
          <div className="space-y-4 animate-fadeIn">
            {/* Step 2: Search Original Order */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400">2. Authenticate Original Order</label>
                <span className="text-[8px] text-gray-600 font-mono">Verify purchase date & customer</span>
              </div>
              
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600" size={13} />
                <input
                  type="text"
                  placeholder="Enter Mobile, Name or Order ID..."
                  value={claimCustomerSearch}
                  onChange={(e) => setClaimCustomerSearch(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Matched Sales List */}
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1 no-scrollbar">
                {matchedSales.length > 0 ? (
                  matchedSales.map(tx => (
                    <button
                      key={tx.id}
                      onClick={() => handleProcessWarrantyClaim(tx)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl flex items-center justify-between text-left transition-colors active:scale-[0.98]"
                    >
                      <div>
                        <p className="text-[10px] font-bold text-slate-900 dark:text-white">{tx.customerName || 'Valued Customer'}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase">{tx.id}</span>
                          <span className="text-gray-700 text-[8px]">•</span>
                          <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400">
                            {new Date(tx.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        </div>
                      </div>
                      <RotateCcw size={14} className="text-amber-500 opacity-60" />
                    </button>
                  ))
                ) : (
                  <div className="text-center py-4 bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                    <p className="text-[9px] text-gray-600 italic">No matching sales record found.</p>
                    <button 
                      onClick={() => handleProcessWarrantyClaim(null, claimCustomerSearch)}
                      className="mt-2 text-[9px] text-blue-600 dark:text-blue-400 underline font-bold"
                    >
                      Process Direct Overwrite Swap
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Defect Reason */}
            <div>
              <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1.5">3. Record Fault Signature</label>
              <textarea
                value={claimNotes}
                onChange={(e) => setClaimNotes(e.target.value)}
                placeholder="Describe why the product is being returned..."
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[10px] text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 h-14 resize-none italic"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
