import React from 'react';
import { IndianRupee } from 'lucide-react';

interface ReceiptCaptureAreasProps {
  receiptDetails: any;
  claimReceiptDetails: any;
}

export const ReceiptCaptureAreas: React.FC<ReceiptCaptureAreasProps> = ({ receiptDetails, claimReceiptDetails }) => {
  return (
    <div className="fixed -left-[2000px] top-0 pointer-events-none overflow-hidden h-0 w-0">
      {/* 🚀 SALE RECEIPT CAPTURE TARGET (OFF-SCREEN) */}
      {receiptDetails && (
        <div 
          id="sale-receipt-capture-area" 
          className="bg-white text-black p-12 w-[600px] border-[12px] border-emerald-600 rounded-[60px] shadow-2xl font-sans"
          style={{ fontFamily: "'Inter', sans-serif" }}
        >
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center space-y-3 mb-10 border-b-4 border-emerald-500 pb-8">
            <div className="w-24 h-24 bg-gray-900 rounded-[28px] p-2 flex items-center justify-center shadow-xl border-2 border-orange-500/40">
              <img 
                src="./logo.png" 
                alt="Shivaji Mobile Logo" 
                className="w-full h-full object-contain filter drop-shadow" 
                referrerPolicy="no-referrer" 
              />
            </div>
            <div className="space-y-1">
              <h1 className="text-4xl font-black tracking-tighter uppercase text-emerald-900">Shivaji Mobile</h1>
              <p className="text-sm font-bold text-emerald-600 uppercase tracking-widest">Premium Mobile Accessories & Tech Solutions</p>
            </div>
          </div>

          {/* Receipt Info Body */}
          <div className="space-y-6">
            <div className="flex justify-between items-end border-b border-gray-100 pb-4">
              <div>
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Tax Invoice ID</span>
                <span className="text-xl font-bold font-mono text-gray-900">{receiptDetails.id.split('-').pop()?.toUpperCase()}</span>
              </div>
              <div className="text-right">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Billing Date</span>
                <span className="text-lg font-bold text-gray-900">{new Date(receiptDetails.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
              </div>
            </div>

            <div className="bg-gray-50 p-6 rounded-3xl space-y-4 border border-gray-100">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <span className="block text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1">Asset Description</span>
                  <h2 className="text-2xl font-extrabold text-gray-900 leading-tight">{receiptDetails.productName}</h2>
                </div>
                <div className="text-right ml-4">
                  <span className="block text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1">Qty</span>
                  <span className="text-2xl font-black text-gray-900">x{receiptDetails.quantity}</span>
                </div>
              </div>

              <div className="pt-4 border-t border-gray-200 flex justify-between items-center">
                <span className="text-sm font-bold text-gray-500">Unit Asset Price:</span>
                <span className="text-lg font-bold text-gray-900">₹{receiptDetails.unitPrice}</span>
              </div>
            </div>

            {/* Total Section */}
            <div className="bg-emerald-600 p-8 rounded-3xl text-white flex justify-between items-center shadow-lg shadow-emerald-200">
              <div className="space-y-1">
                <span className="block text-[10px] font-black text-emerald-200 uppercase tracking-widest">Total Amount Payable</span>
                <span className="text-xs font-bold text-emerald-100 italic">(Including All Service Charges)</span>
              </div>
              <div className="text-5xl font-black tracking-tight flex items-center gap-1">
                <span className="text-3xl font-light opacity-80">₹</span>
                {receiptDetails.totalPrice}
              </div>
            </div>

            {/* Customer Details */}
            <div className="flex justify-between items-center px-4 py-2">
              <div className="space-y-0.5">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Billed To</span>
                <span className="text-base font-bold text-gray-800">{receiptDetails.customerName || 'Loyal Patron'}</span>
              </div>
              <div className="text-right space-y-0.5">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Payment Sector</span>
                <span className="text-base font-black text-emerald-600 italic uppercase">{receiptDetails.paymentMode}</span>
              </div>
            </div>
          </div>

          {/* Footer Branding */}
          <div className="mt-12 text-center pt-8 border-t-2 border-emerald-50 shadow-inner">
            <p className="text-sm font-bold text-gray-800 mb-1">THANK YOU FOR CHOOSING QUALITY SOLUTIONS!</p>
            <p className="text-[10px] text-gray-400 font-mono">AUTHORIZED COCKPIT RECEIPT • SECURE TRANSACTION RECORD</p>
          </div>
        </div>
      )}

      {/* 🛡️ WARRANTY CLAIM RECEIPT CAPTURE TARGET (OFF-SCREEN) */}
      {claimReceiptDetails && (
        <div 
          id="claim-receipt-capture-area" 
          className="bg-white text-black p-12 w-[600px] border-[12px] border-amber-600 rounded-[60px] shadow-2xl font-sans"
          style={{ fontFamily: "'Inter', sans-serif" }}
        >
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center space-y-3 mb-10 border-b-4 border-amber-500 pb-8">
            <div className="w-24 h-24 bg-gray-900 rounded-[28px] p-2 flex items-center justify-center shadow-xl border-2 border-amber-500/40">
              <img 
                src="./logo.png" 
                alt="Shivaji Mobile Logo" 
                className="w-full h-full object-contain filter drop-shadow" 
                referrerPolicy="no-referrer" 
              />
            </div>
            <div className="space-y-1">
              <h1 className="text-4xl font-black tracking-tighter uppercase text-amber-900">Shivaji Mobile Warranty</h1>
              <p className="text-sm font-bold text-amber-600 uppercase tracking-widest">Asset Shield & Replacement Hub</p>
            </div>
          </div>

          {/* Body */}
          <div className="space-y-6">
            <div className="flex justify-between items-end border-b border-gray-100 pb-4">
              <div>
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Replacement ID</span>
                <span className="text-xl font-bold font-mono text-gray-900">WARR-{Math.random().toString(36).substring(7).toUpperCase()}</span>
              </div>
              <div className="text-right">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Claim Date</span>
                <span className="text-lg font-bold text-gray-900">{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
              </div>
            </div>

            <div className="bg-amber-50 p-6 rounded-3xl space-y-4 border border-amber-100">
              <div className="flex flex-col gap-1">
                <span className="block text-[10px] font-black text-amber-600 uppercase tracking-widest">Replacement Asset</span>
                <h2 className="text-2xl font-extrabold text-gray-900 leading-tight">{claimReceiptDetails.productName}</h2>
              </div>
              
              <div className="pt-4 border-t border-amber-200 flex flex-col gap-1">
                <span className="block text-[10px] font-black text-amber-600 uppercase tracking-widest">Failure Signature / Reason</span>
                <span className="text-lg font-bold italic text-gray-800">"{claimReceiptDetails.reason}"</span>
              </div>
            </div>

            {/* Total Section (FREE) */}
            <div className="bg-amber-600 p-8 rounded-3xl text-white flex justify-between items-center shadow-lg shadow-amber-200">
              <div className="space-y-1">
                <span className="block text-[10px] font-black text-amber-200 uppercase tracking-widest">Replacement Fee</span>
                <span className="text-xs font-bold text-amber-100 italic">(Warranty Coverage Applied)</span>
              </div>
              <div className="text-5xl font-black tracking-tight flex items-center gap-1">
                <span className="text-3xl font-light opacity-80">₹</span>
                0.00
              </div>
            </div>

            {/* Customer Details */}
            <div className="flex justify-between items-center px-4 py-2">
              <div className="space-y-0.5">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Billed To</span>
                <span className="text-base font-bold text-gray-800">{claimReceiptDetails.customerName || 'Shield Holder'}</span>
              </div>
              <div className="text-right space-y-0.5">
                <span className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Status</span>
                <span className="text-base font-black text-amber-600 italic uppercase">AUTHORIZED SWAP</span>
              </div>
            </div>
          </div>

          {/* Footer Branding */}
          <div className="mt-12 text-center pt-8 border-t-2 border-amber-50 shadow-inner">
            <p className="text-sm font-bold text-gray-800 mb-1">PROTECTING YOUR TECH INVESTMENTS!</p>
            <p className="text-[10px] text-gray-400 font-mono">WARRANTY HUB RECEIPT • OFFICIAL EXCHANGE VOUCHER</p>
          </div>
        </div>
      )}
    </div>
  );
};
