import React from 'react';
import { ShoppingBag, ChevronRight, CheckCircle2, X, Wrench, RotateCcw, AlertTriangle } from 'lucide-react';
import { Product, Category } from '../../types';
import { CategoryIcon } from '../CategoryIcon';

interface SalesTerminalProps {
  categories: Category[];
  activeCategoryKey: string;
  setActiveCategoryKey: (key: string) => void;
  categoryProducts: Product[];
  selectedProductId: string;
  setSelectedProductId: (id: string) => void;
  selectedProduct: Product | undefined;
  saleQty: number;
  setSaleQty: (qty: number) => void;
  salePriceInput: string;
  setSalePriceInput: (val: string) => void;
  isRepairingCategory: boolean;
  repairWork: string;
  setRepairWork: (val: string) => void;
  paymentMode: string;
  setPaymentMode: (val: string) => void;
  customerName: string;
  setCustomerName: (val: string) => void;
  customerPhone: string;
  setCustomerPhone: (val: string) => void;
  sendWhatsApp: boolean;
  setSendWhatsApp: (val: boolean) => void;
  handleProcessSale: (e: React.FormEvent) => void;
  isBelowFloor: boolean;
  isOutOfStock: boolean;
  isInvalidQty: boolean;
  priceFloor: number;
  terminalDraft: { revenue: number; profit: number; margin: number };
  formatCurrency: (val: number) => string;
}

export const SalesTerminal: React.FC<SalesTerminalProps> = ({
  categories,
  activeCategoryKey,
  setActiveCategoryKey,
  categoryProducts,
  selectedProductId,
  setSelectedProductId,
  selectedProduct,
  saleQty,
  setSaleQty,
  salePriceInput,
  setSalePriceInput,
  isRepairingCategory,
  repairWork,
  setRepairWork,
  paymentMode,
  setPaymentMode,
  customerName,
  setCustomerName,
  customerPhone,
  setCustomerPhone,
  sendWhatsApp,
  setSendWhatsApp,
  handleProcessSale,
  isBelowFloor,
  isOutOfStock,
  isInvalidQty,
  priceFloor,
  terminalDraft,
  formatCurrency,
}) => {
  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
        <ShoppingBag size={14} className="text-blue-600 dark:text-blue-400" />
        <span className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest">Active POS Terminal</span>
      </div>

      <div className="p-4 space-y-4">
        {/* Step 1: Category Selection Chips */}
        <div>
          <span className="block text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2">1. Sector Select</span>
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {categories.map((cat) => (
              <button
                key={cat.key}
                onClick={() => {
                  setActiveCategoryKey(cat.key);
                  setSelectedProductId('');
                }}
                className={`px-3 py-1.5 rounded-lg text-[9px] font-bold border transition-all active:scale-95 flex-shrink-0 ${
                  activeCategoryKey === cat.key
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat.name.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Product Select OR Repair Input */}
        {isRepairingCategory ? (
          <div className="space-y-3 animate-fadeIn">
            <div>
              <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">2. Describe Work Done</label>
              <textarea
                value={repairWork}
                onChange={(e) => setRepairWork(e.target.value)}
                placeholder="e.g. Display Combo Change + Charging Pin..."
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 h-16 resize-none"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[
                  'IC Change',
                  'Charging Connector',
                  'Display Combo Replace',
                  'Mic & Speaker Repaired',
                  'Battery Change',
                  'Software Flashing',
                  'FRP / Unlocking'
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRepairWork(preset)}
                    className={`px-2 py-0.5 text-[9px] rounded-lg transition-all border ${
                      repairWork === preset
                        ? 'bg-teal-50 dark:bg-teal-500/15 border-[#2DD4BF] text-teal-700 dark:text-teal-300 font-semibold'
                        : 'bg-white dark:bg-[#111827] hover:bg-gray-800 text-gray-400 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">3. Repairing Charge ₹</label>
              <input
                type="number"
                value={salePriceInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) {
                    setSalePriceInput(val.replace(/^0+/, ''));
                  } else {
                    setSalePriceInput(val);
                  }
                }}
                placeholder="Enter amount..."
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono font-bold"
              />
            </div>
          </div>
        ) : (
          <>
            <div>
              <span className="block text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2">2. Asset Pick</span>
              <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar min-h-[34px]">
                {categoryProducts.length === 0 ? (
                  <span className="text-[9px] text-gray-600 italic py-1">No assets found in this sector. Add them in Inventory.</span>
                ) : (
                  categoryProducts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedProductId(p.id)}
                      className={`px-3 py-1.5 rounded-lg text-[9px] font-bold border transition-all active:scale-95 flex-shrink-0 flex items-center gap-1.5 ${
                        selectedProductId === p.id
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {p.name.toUpperCase()}
                      {p.quantity < 5 && <AlertTriangle size={10} className="text-amber-500" />}
                    </button>
                  ))
                )}
              </div>
            </div>

            {selectedProduct && (
              <div className="grid grid-cols-2 gap-3 animate-fadeIn">
                <div>
                  <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">3. Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={saleQty}
                    onChange={(e) => setSaleQty(parseInt(e.target.value) || 0)}
                    className={`w-full bg-slate-100/80 dark:bg-[#090D16] border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono ${isOutOfStock ? 'border-rose-500 text-rose-500' : 'border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400'}`}
                  />
                  {isOutOfStock && <span className="text-[8px] text-rose-500 font-mono mt-0.5 block">LIMIT EXCEEDED ({selectedProduct.quantity} MAX)</span>}
                </div>
                <div>
                  <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">4. Unit Sale Price</label>
                  <input
                    type="number"
                    value={salePriceInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) {
                        setSalePriceInput(val.replace(/^0+/, ''));
                      } else {
                        setSalePriceInput(val);
                      }
                    }}
                    className={`w-full bg-slate-100/80 dark:bg-[#090D16] border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none font-mono font-bold ${isBelowFloor ? 'border-amber-500 text-amber-500' : 'border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400'}`}
                  />
                  {isBelowFloor && <span className="text-[8px] text-amber-700 dark:text-amber-400 font-mono mt-0.5 block">SAFEGUARD FLOOR: ₹{priceFloor}</span>}
                </div>
              </div>
            )}
          </>
        )}

        {/* CUSTOMER & PAYMENT - Show if product/repair is selected */}
        {(selectedProduct || isRepairingCategory) && (
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800 animate-fadeIn">
            {/* Customer Details */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Optional..."
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-[10px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">WhatsApp Number</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit..."
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-[10px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                />
              </div>
            </div>

            {/* Payment & WhatsApp Toggle */}
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                {['Cash', 'UPI', 'Credit'].map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`px-3 py-1 rounded-full text-[9px] font-mono font-bold border transition-all ${
                      paymentMode === mode 
                        ? 'bg-white dark:bg-[#111827] border-[#5B8DEF] text-blue-600 dark:text-blue-400' 
                        : 'bg-[#0A0B0E] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setSendWhatsApp(!sendWhatsApp)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all ${
                  sendWhatsApp 
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-400' 
                    : 'bg-[#0A0B0E] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                <CheckCircle2 size={10} className={sendWhatsApp ? 'opacity-100' : 'opacity-20'} />
                <span className="text-[9px] font-bold font-mono">WA RECEIPT</span>
              </button>
            </div>

            {/* DRAFT PREVIEW BANNER */}
            {!isRepairingCategory && selectedProduct && (
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase">Gross Draft</span>
                  <span className="text-sm font-display font-black text-slate-900 dark:text-white">{formatCurrency(terminalDraft.revenue)}</span>
                </div>
                <div className="text-right flex flex-col">
                  <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase">Est. Net Profit</span>
                  <span className={`text-[10px] font-mono font-bold ${terminalDraft.profit >= 0 ? 'text-teal-700 dark:text-teal-300' : 'text-rose-700 dark:text-rose-400'}`}>
                    {terminalDraft.profit >= 0 ? '+' : ''}{formatCurrency(terminalDraft.profit)}
                  </span>
                </div>
              </div>
            )}

            {/* PROCESS CHECKOUT BUTTON */}
            <button
              type="button"
              onClick={handleProcessSale}
              disabled={!isRepairingCategory && (!selectedProduct || isOutOfStock || isInvalidQty)}
              className="w-full bg-[#5B8DEF] hover:bg-[#5B8DEF]/90 disabled:opacity-30 text-[#0F1117] font-black text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-[0_4px_20px_rgba(91,141,239,0.2)]"
            >
              <span>FINALIZE & SETTLE TRANSACTION</span>
              <ChevronRight size={16} strokeWidth={3} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
