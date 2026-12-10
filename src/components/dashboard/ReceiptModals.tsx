import React from 'react';
import { X, Printer, Share2 } from 'lucide-react';
import { IndianRupee } from 'lucide-react';
import { openSafeUrl } from '../AppDialogProvider';

interface ReceiptModalProps {
  showReceiptModal: boolean;
  setShowReceiptModal: (val: boolean) => void;
  receiptDetails: any;
  setReceiptDetails: (val: any) => void;
  modalPhone: string;
  setModalPhone: (val: string) => void;
  isCopyingImage: boolean;
  customReceiptText: string;
  setCustomReceiptText: (val: string) => void;
  showAdvancedText: boolean;
  setShowAdvancedText: (val: boolean) => void;
  copySuccessNotification: string;
  handleCopyReceiptAndWhatsApp: (id: string, phone: string, text: string) => void;
  handlePrintSaleReceipt: (details: any) => void;
  formatWhatsAppPhone: (phone: string) => string;
  shopName?: string;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  showReceiptModal,
  setShowReceiptModal,
  receiptDetails,
  setReceiptDetails,
  modalPhone,
  setModalPhone,
  isCopyingImage,
  customReceiptText,
  setCustomReceiptText,
  showAdvancedText,
  setShowAdvancedText,
  copySuccessNotification,
  handleCopyReceiptAndWhatsApp,
  handlePrintSaleReceipt,
  formatWhatsAppPhone,
  shopName = 'SHIVAJI MOBILE'
}) => {
  if (!showReceiptModal || !receiptDetails) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111827] border-2 border-emerald-200 dark:border-emerald-500/35 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl relative animate-fadeIn text-slate-900 dark:text-white">
        {/* Close button */}
        <button 
          onClick={() => {
            setShowReceiptModal(false);
            setReceiptDetails(null);
          }}
          className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <X size={18} />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="w-11 h-11 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center p-1 shadow shrink-0">
            <img src="./logo.png" alt="Shivaji Mobile" className="w-full h-full object-contain" referrerPolicy="no-referrer" />
          </div>
          <div>
            <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-base tracking-tight uppercase">{shopName}</h3>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono">✓ Digital Bill Generated Successfully</p>
          </div>
        </div>

        {/* Quick Summary Box */}
        <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Customer:</span>
            <span className="font-semibold text-slate-900 dark:text-white">{receiptDetails.customerName || 'Walk-in Customer'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Product:</span>
            <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">{receiptDetails.productName}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Payment Mode:</span>
            <span className="font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded text-[10px] font-bold">
              {receiptDetails.paymentMode}
            </span>
          </div>
          <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5 text-sm font-extrabold text-teal-700 dark:text-teal-300">
            <span>Total Amount:</span>
            <span className="font-mono text-[15px]">₹{receiptDetails.totalPrice}</span>
          </div>
        </div>

        {/* Editable Phone Input Section inside the Modal */}
        <div className="space-y-1.5 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
          <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono uppercase tracking-wider">
            📱 Customer WhatsApp Number
          </label>
          <div className="flex">
            <span className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
              +91
            </span>
            <input
              type="tel"
              placeholder="Enter 10 or 12-digit number"
              value={modalPhone}
              onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">You can edit the customer's phone number here before sending!</p>
        </div>

        {/* WHATSAPP ACTION BUTTONS */}
        <div className="space-y-2.5 pt-1">
          {/* PRIMARY GREEN ACTION: WHATSAPP IMAGE */}
          <button
            type="button"
            disabled={isCopyingImage}
            onClick={() => handleCopyReceiptAndWhatsApp('sale-receipt-capture-area', modalPhone, customReceiptText)}
            className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/10 disabled:opacity-50"
          >
            {isCopyingImage ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin"></div>
                <span>Generating Photo Invoice...</span>
              </>
            ) : (
              <>
                <span className="text-sm">📸</span>
                <span>Send Photo Receipt on WhatsApp 🚀</span>
              </>
            )}
          </button>

          {/* SECONDARY WHATSAPP TEXT ACTION */}
          <button
            type="button"
            onClick={() => {
              const formattedPhone = formatWhatsAppPhone(modalPhone);
              const waUrl = formattedPhone 
                ? `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(customReceiptText)}`
                : `https://api.whatsapp.com/send?text=${encodeURIComponent(customReceiptText)}`;
              openSafeUrl(waUrl);
              setShowReceiptModal(false);
              setReceiptDetails(null);
            }}
            className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-gray-700 text-gray-200 font-semibold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-gray-700"
          >
            <span>💬 Send Text Receipt Only</span>
          </button>

          {/* PRINT PDF */}
          <button
            type="button"
            onClick={() => handlePrintSaleReceipt(receiptDetails)}
            className="w-full bg-[#1F2937] hover:bg-gray-700 text-gray-300 border border-gray-850 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all"
          >
            <Printer size={13} /> Print Invoice (PDF) 🖨️
          </button>
        </div>

        {/* Instruction Toast if successfully copied */}
        {copySuccessNotification && (
          <div className="bg-emerald-50 dark:bg-emerald-500/15 border-2 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl text-[11px] leading-relaxed animate-fadeIn">
            <strong>💡 Quick Tip:</strong> {copySuccessNotification}
          </div>
        )}

        {/* ADVANCED CUSTOMIZATION OPTION */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedText(!showAdvancedText)}
            className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 font-mono transition-all"
          >
            {showAdvancedText ? '▼ Hide Message Editor' : '▶ Edit WhatsApp Message Text'}
          </button>
          
          {showAdvancedText && (
            <div className="space-y-1.5 mt-2 animate-fadeIn">
              <textarea
                value={customReceiptText}
                onChange={(e) => setCustomReceiptText(e.target.value)}
                rows={4}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                placeholder="Customize your receipt template before sending..."
              />
            </div>
          )}
        </div>

        {/* SKIP/CLOSE BUTTON */}
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => {
              setShowReceiptModal(false);
              setReceiptDetails(null);
            }}
            className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline font-medium transition-colors"
          >
            Close & Skip Window
          </button>
        </div>
      </div>
    </div>
  );
};

interface WarrantyClaimModalProps {
  showClaimReceiptModal: boolean;
  setShowClaimReceiptModal: (val: boolean) => void;
  claimReceiptDetails: any;
  setClaimReceiptDetails: (val: any) => void;
  modalPhone: string;
  setModalPhone: (val: string) => void;
  isCopyingImage: boolean;
  claimReceiptText: string;
  setClaimReceiptText: (val: string) => void;
  handleCopyReceiptAndWhatsApp: (id: string, phone: string, text: string) => void;
  handlePrintClaimReceipt: (details: any) => void;
  formatWhatsAppPhone: (phone: string) => string;
  shopName?: string;
}

export const WarrantyClaimModal: React.FC<WarrantyClaimModalProps> = ({
  showClaimReceiptModal,
  setShowClaimReceiptModal,
  claimReceiptDetails,
  setClaimReceiptDetails,
  modalPhone,
  setModalPhone,
  isCopyingImage,
  claimReceiptText,
  setClaimReceiptText,
  handleCopyReceiptAndWhatsApp,
  handlePrintClaimReceipt,
  formatWhatsAppPhone,
  shopName = 'SHIVAJI MOBILE'
}) => {
  if (!showClaimReceiptModal || !claimReceiptDetails) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111827] border-2 border-amber-200 dark:border-amber-500/35 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl relative animate-fadeIn text-slate-900 dark:text-white">
        <button 
          onClick={() => {
            setShowClaimReceiptModal(false);
            setClaimReceiptText('');
            setClaimReceiptDetails(null);
          }}
          className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="w-11 h-11 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center p-1 shadow shrink-0">
            <img src="./logo.png" alt="Shivaji Mobile" className="w-full h-full object-contain" referrerPolicy="no-referrer" />
          </div>
          <div>
            <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-base tracking-tight uppercase">{shopName}</h3>
            <p className="text-xs text-amber-700 dark:text-amber-400 font-mono">🛡️ Warranty Exchange Successful</p>
          </div>
        </div>

        <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Customer Name:</span>
            <span className="font-semibold text-slate-900 dark:text-white">{claimReceiptDetails.customerName || 'Walk-in Customer'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Swapped Product:</span>
            <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">{claimReceiptDetails.productName}</span>
          </div>
          <div className="flex justify-between text-amber-700 dark:text-amber-300">
            <span className="text-slate-500 dark:text-slate-400">Defect Reason:</span>
            <span className="font-semibold italic truncate max-w-[180px]">{claimReceiptDetails.reason}</span>
          </div>
          <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5 text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
            <span>Swap Fee:</span>
            <span className="font-mono text-[14px]">₹0 (Complimentary)</span>
          </div>
        </div>

        <div className="space-y-1.5 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
          <label className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400 font-mono uppercase tracking-wider">
            📱 Customer WhatsApp Number
          </label>
          <div className="flex">
            <span className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
              +91
            </span>
            <input
              type="tel"
              placeholder="Enter 10 or 12-digit number"
              value={modalPhone}
              onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={isCopyingImage}
            onClick={() => handleCopyReceiptAndWhatsApp('claim-receipt-capture-area', modalPhone, claimReceiptText)}
            className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/10 disabled:opacity-50"
          >
            {isCopyingImage ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin"></div>
                <span>Generating Exchange Receipt...</span>
              </>
            ) : (
              <>
                <span className="text-sm">📸</span>
                <span>Send Photo Exchange Receipt on WhatsApp 🚀</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              const formattedPhone = formatWhatsAppPhone(modalPhone);
              const waUrl = formattedPhone 
                ? `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(claimReceiptText)}`
                : `https://api.whatsapp.com/send?text=${encodeURIComponent(claimReceiptText)}`;
              openSafeUrl(waUrl);
              setShowClaimReceiptModal(false);
              setClaimReceiptText('');
              setClaimReceiptDetails(null);
            }}
            className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-gray-700 text-gray-200 font-semibold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-gray-700"
          >
            <span>💬 Send Text Receipt Only</span>
          </button>

          <button
            type="button"
            onClick={() => handlePrintClaimReceipt(claimReceiptDetails)}
            className="w-full bg-[#1F2937] hover:bg-gray-700 text-gray-300 border border-gray-850 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all"
          >
            <Printer size={13} /> Print Replacement Slip (PDF)
          </button>
        </div>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => {
              setShowClaimReceiptModal(false);
              setClaimReceiptDetails(null);
            }}
            className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline font-medium transition-colors"
          >
            Close & Skip Window
          </button>
        </div>
      </div>
    </div>
  );
};
