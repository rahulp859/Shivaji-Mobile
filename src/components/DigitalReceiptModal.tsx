import React, { useEffect, useState } from 'react';
import { X, Copy, Printer } from 'lucide-react';
import { ShopProfile, DEFAULT_SHOP_PROFILE } from '../types';
import {
  buildSaleWhatsAppReceipt,
  ReceiptLanguage,
  SaleReceiptTextPayload
} from '../utils/whatsappReceipt';
import { printThermalReceipt, ThermalPaperWidth } from '../utils/thermalPrint';
import { generateUpiQrDataUrl } from '../utils/offlineQr';
import { openSafeUrl, useAppDialog } from './AppDialogProvider';

interface DigitalReceiptModalProps {
  receipt: SaleReceiptTextPayload | null;
  shopProfile?: ShopProfile;
  shopUpiId?: string;
  captureId?: string;
  onClose: () => void;
  onSentSuccess?: (message: string) => void;
}

const formatWhatsAppPhone = (phone: string): string => {
  const clean = phone.replace(/\D/g, '');
  if (!clean) return '';
  if (clean.length === 10) return `91${clean}`;
  if (clean.length === 11 && clean.startsWith('0')) return `91${clean.slice(1)}`;
  if (clean.length >= 12 && clean.startsWith('91')) return clean;
  return clean;
};

export const extractTenDigitPhone = (phone?: string): string => {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(-10);
  return digits.slice(0, 10);
};

export const DigitalReceiptModal: React.FC<DigitalReceiptModalProps> = ({
  receipt,
  shopProfile,
  shopUpiId,
  captureId = 'repair-digital-receipt-capture-area',
  onClose,
  onSentSuccess
}) => {
  const { notify } = useAppDialog();
  const resolvedShop: ShopProfile = {
    ...DEFAULT_SHOP_PROFILE,
    ...(shopProfile || {}),
    upiId: (shopProfile?.upiId || shopUpiId || '').trim()
  };

  const [receiptLang, setReceiptLang] = useState<ReceiptLanguage>(() => {
    try {
      return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const [modalPhone, setModalPhone] = useState<string>('');
  const [customReceiptText, setCustomReceiptText] = useState<string>('');
  const [showReceiptPreviewBox, setShowReceiptPreviewBox] = useState<boolean>(false);
  const [isCopyingImage, setIsCopyingImage] = useState<boolean>(false);
  const [copySuccessNotification, setCopySuccessNotification] = useState<string>('');
  const [receiptQrDataUrl, setReceiptQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!receipt) return;
    setModalPhone(extractTenDigitPhone(receipt.customerPhone));
    setCustomReceiptText(buildSaleWhatsAppReceipt(receipt, resolvedShop, receiptLang));
    setShowReceiptPreviewBox(false);
    setCopySuccessNotification('');
  }, [receipt]);

  useEffect(() => {
    let active = true;
    const activeUpi = (resolvedShop.upiId || shopUpiId || '').trim();
    if (!receipt || !activeUpi) {
      setReceiptQrDataUrl('');
      return;
    }
    const payableAmount =
      typeof receipt.balanceDue === 'number' && receipt.balanceDue > 0
        ? receipt.balanceDue
        : receipt.totalPrice;
    generateUpiQrDataUrl(activeUpi, resolvedShop.shopName, payableAmount, 150).then((url) => {
      if (active) setReceiptQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [receipt, resolvedShop.upiId, resolvedShop.shopName, shopUpiId]);

  if (!receipt) return null;

  const handleLanguageChange = (lang: ReceiptLanguage) => {
    setReceiptLang(lang);
    try {
      localStorage.setItem('shivaji_receipt_lang', lang);
    } catch {
      // ignore storage errors
    }
    setCustomReceiptText(buildSaleWhatsAppReceipt(receipt, resolvedShop, lang));
  };

  const handleCopyReceiptAndWhatsApp = async () => {
    const element = document.getElementById(captureId);
    if (!element) {
      notify('Error: Receipt element not found.', 'error');
      return;
    }

    const formattedPhone = formatWhatsAppPhone(modalPhone);
    const waUrl = formattedPhone
      ? `https://api.whatsapp.com/send?phone=${formattedPhone}${
          customReceiptText ? `&text=${encodeURIComponent(customReceiptText)}` : ''
        }`
      : `https://api.whatsapp.com/send?${
          customReceiptText ? `text=${encodeURIComponent(customReceiptText)}` : ''
        }`;

    setIsCopyingImage(true);
    setCopySuccessNotification('');

    try {
      const [{ default: html2canvas }] = await Promise.all([
        import('html2canvas'),
        new Promise((resolve) => setTimeout(resolve, 150))
      ]);

      const canvas = await html2canvas(element, {
        useCORS: true,
        backgroundColor: '#ffffff',
        scale: 3,
        logging: false,
        onclone: (clonedDoc) => {
          const clonedElement = clonedDoc.getElementById(captureId);
          if (clonedElement) {
            clonedElement.style.position = 'relative';
            clonedElement.style.left = '0';
            clonedElement.style.top = '0';
            clonedElement.style.transform = 'none';
            clonedElement.style.display = 'block';
            clonedElement.style.visibility = 'visible';
            clonedElement.style.background = '#ffffff';
          }
        }
      });

      canvas.toBlob(async (blob) => {
        if (!blob) {
          setIsCopyingImage(false);
          notify('Could not generate receipt image.', 'error');
          return;
        }

        try {
          if (navigator.clipboard && navigator.clipboard.write) {
            await navigator.clipboard.write([
              new ClipboardItem({
                [blob.type]: blob
              })
            ]);
            setCopySuccessNotification(
              '📋 फ़ोटो रसीद कॉपी हो गई है! व्हाट्सएप खुलने पर बस Paste (Ctrl+V) करें और सेंड दबाएं।'
            );
          } else {
            throw new Error('Clipboard API not available');
          }
        } catch {
          const link = document.createElement('a');
          link.download = `Receipt_${receipt.id || Date.now()}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
          setCopySuccessNotification(
            '💾 रसीद इमेज डाउनलोड हो गई है! इसे व्हाट्सएप चैट में अटैच करके भेजें।'
          );
        } finally {
          setIsCopyingImage(false);
          openSafeUrl(waUrl);
        }
      }, 'image/png');
    } catch (err) {
      console.error('Image rendering failed:', err);
      setIsCopyingImage(false);
      notify('Image rendering failed. Try text receipt or thermal print instead.', 'error');
    }
  };

  const handleSendTextOnly = () => {
    const formattedPhone = formatWhatsAppPhone(modalPhone);
    const waUrl = formattedPhone
      ? `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(customReceiptText)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(customReceiptText)}`;
    openSafeUrl(waUrl);
    onSentSuccess?.('WhatsApp bill launched successfully!');
    onClose();
  };

  const handleThermalPrint = (width: ThermalPaperWidth) => {
    const itemsList =
      receipt.items && receipt.items.length > 0
        ? receipt.items.map((it) => ({
            name: it.productName,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            warrantyMonths: it.warrantyMonths,
            warrantyExpiry: it.warrantyExpiry
          }))
        : [
            {
              name: receipt.productName,
              quantity: receipt.quantity,
              unitPrice: receipt.unitPrice,
              warrantyMonths: receipt.warrantyMonths,
              warrantyExpiry: receipt.warrantyExpiry
            }
          ];

    printThermalReceipt(
      {
        invoiceId: receipt.id,
        date: receipt.date,
        customerName: receipt.customerName,
        customerPhone: modalPhone || receipt.customerPhone,
        paymentMode: receipt.paymentMode,
        notes: receipt.notes,
        totalAmount: receipt.totalPrice,
        paidAmount: receipt.paidAmount,
        paidMode: receipt.paidMode,
        balanceDue: receipt.balanceDue,
        items: itemsList
      },
      width,
      resolvedShop.upiId || shopUpiId,
      resolvedShop
    );
  };

  return (
    <>
      <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4">
        <div className="bg-white dark:bg-[#111827] border-2 border-emerald-200 dark:border-emerald-500/35 rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-3.5 shadow-2xl relative animate-fadeIn text-slate-900 dark:text-white">
          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>

          {/* Header */}
          <div className="text-center pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-lg tracking-tight uppercase">
              {resolvedShop.shopName}
            </h3>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono mt-1">
              ✓ Digital Bill Generated Successfully
            </p>
          </div>

          {/* Quick Summary Box */}
          <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Customer (ग्राहक):</span>
              <span className="font-semibold text-slate-900 dark:text-white text-right truncate">
                {receipt.customerName || 'Walk-in Customer'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Service / Item:</span>
              <span className="font-semibold text-slate-900 dark:text-white text-right truncate max-w-[200px]">
                {receipt.productName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Payment Mode (भुगतान):</span>
              <span className="font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded text-[10px] font-bold">
                {receipt.paymentMode}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5 text-sm font-extrabold text-teal-700 dark:text-teal-300">
              <span>Total Amount (कुल राशि):</span>
              <span className="font-mono text-[15px] tabular-nums">
                ₹{Math.round(receipt.totalPrice)}
              </span>
            </div>
            {typeof receipt.balanceDue === 'number' && receipt.balanceDue > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2 space-y-1 text-xs">
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Jama / Paid ({receipt.paidMode || 'Cash'}):</span>
                  <span className="font-mono tabular-nums">₹{Math.round(receipt.paidAmount || 0)}</span>
                </div>
                <div className="flex justify-between text-rose-700 dark:text-rose-400 font-bold">
                  <span>Udhaar Baaki (Khata Book):</span>
                  <span className="font-mono tabular-nums">₹{Math.round(receipt.balanceDue)}</span>
                </div>
              </div>
            )}
          </div>

          {/* BILL LANGUAGE SWITCHER (ENGLISH / हिंदी) + MESSAGE PREVIEW */}
          <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold">
                🌐 Bill Language (भाषा चुनें)
              </span>
              <div className="inline-flex items-center bg-white dark:bg-[#111827] border border-[#2B344D] rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => handleLanguageChange('en')}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    receiptLang === 'en'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => handleLanguageChange('hi')}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                    receiptLang === 'hi'
                      ? 'bg-orange-500 text-[#0F1117]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  हिंदी
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] pt-0.5">
              <button
                type="button"
                onClick={() => setShowReceiptPreviewBox((prev) => !prev)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-mono underline cursor-pointer"
              >
                {showReceiptPreviewBox ? 'Hide Bill Preview' : 'Preview / Edit Bill Message'}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(customReceiptText).then(() => {
                    notify(
                      receiptLang === 'hi'
                        ? 'हिंदी बिल मैसेज कॉपी हो गया!'
                        : 'Bill message copied to clipboard!',
                      'success'
                    );
                  });
                }}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-300 font-mono cursor-pointer"
              >
                <Copy size={11} /> Copy Text
              </button>
            </div>

            {showReceiptPreviewBox && (
              <textarea
                rows={8}
                value={customReceiptText}
                onChange={(e) => setCustomReceiptText(e.target.value)}
                className="w-full bg-white dark:bg-[#111827] border border-[#2B344D] rounded-lg p-2.5 text-[11px] font-mono text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 resize-y"
              />
            )}
          </div>

          {/* Editable Phone Input Section */}
          <div className="space-y-1.5 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono uppercase tracking-wider">
              📱 Customer WhatsApp Number (मोबाइल नंबर)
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
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Job Card number auto-filled. You can edit it here before sending.
            </p>
          </div>

          {/* WHATSAPP + THERMAL ACTION BUTTONS */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={isCopyingImage}
              onClick={handleCopyReceiptAndWhatsApp}
              className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/10 disabled:opacity-50 cursor-pointer"
            >
              {isCopyingImage ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin" />
                  <span>Generating Photo Invoice...</span>
                </>
              ) : (
                <>
                  <span className="text-sm">📸</span>
                  <span>Send Photo Receipt on WhatsApp (फ़ोटो रसीद भेजें) 🚀</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSendTextOnly}
              className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-gray-700 text-gray-200 font-semibold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-gray-700 cursor-pointer"
            >
              <span>💬 Send Text Receipt Only (मैसेज रसीद भेजें)</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {(['58mm', '80mm'] as ThermalPaperWidth[]).map((width) => (
                <button
                  key={width}
                  type="button"
                  onClick={() => handleThermalPrint(width)}
                  className="bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-[#8AB4FF] border border-blue-200 dark:border-blue-500/40 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                >
                  <Printer size={13} />
                  <span>{width} Thermal</span>
                </button>
              ))}
            </div>
          </div>

          {copySuccessNotification && (
            <div className="bg-emerald-50 dark:bg-emerald-500/15 border-2 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl text-[11px] leading-relaxed animate-fadeIn">
              <strong>💡 Quick Tip:</strong> {copySuccessNotification}
            </div>
          )}

          <div className="text-center pt-1">
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline font-medium transition-colors cursor-pointer"
            >
              Close &amp; Skip Window
            </button>
          </div>
        </div>
      </div>

      {/* HIDDEN FULL-RES PNG INVOICE CAPTURE CANVAS (Matches POS Receipt Design) */}
      <div
        className="absolute top-0 left-0 -translate-x-full pointer-events-none"
        style={{ width: '400px', zIndex: -9999 }}
      >
        <div
          id={captureId}
          className="bg-white text-[#111827] p-8 space-y-6 font-sans border border-gray-100"
          style={{ width: '400px' }}
        >
          <div className="text-center pb-4 border-b-2 border-[#0B468C]">
            <h2 className="text-[17px] font-extrabold text-[#0B468C] tracking-tight leading-tight uppercase">
              {resolvedShop.shopName}
            </h2>
            {resolvedShop.tagline && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium tracking-wide mt-1">
                {resolvedShop.tagline}
              </p>
            )}
            {(resolvedShop.address || resolvedShop.phone) && (
              <p className="text-[9px] text-slate-500 dark:text-slate-400 mt-1">
                {[resolvedShop.address, resolvedShop.phone ? `Contact: ${resolvedShop.phone}` : '']
                  .filter(Boolean)
                  .join(' | ')}
              </p>
            )}
            {resolvedShop.gstin && (
              <p className="text-[8px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                GSTIN: {resolvedShop.gstin}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-[10px] text-slate-500 dark:text-slate-400 bg-gray-50 p-3 rounded-lg border border-gray-100">
            <div>
              <span className="block font-bold uppercase text-slate-500 dark:text-slate-400 text-[8px] tracking-wider">
                Billed To:
              </span>
              <span className="text-gray-900 font-semibold text-[11px] block mt-0.5">
                {receipt.customerName}
              </span>
              {(modalPhone || receipt.customerPhone) && (
                <span className="text-slate-500 dark:text-slate-400 font-mono mt-0.5 block">
                  +91 {modalPhone || receipt.customerPhone}
                </span>
              )}
            </div>
            <div className="text-right">
              <span className="block font-bold uppercase text-slate-500 dark:text-slate-400 text-[8px] tracking-wider">
                Invoice Details:
              </span>
              <span className="text-gray-900 font-mono font-bold block mt-0.5">
                #{receipt.id.toUpperCase().slice(0, 12)}
              </span>
              <span className="text-slate-500 dark:text-slate-400 text-[9px] font-mono block mt-0.5">
                {receipt.date}
              </span>
            </div>
          </div>

          <div>
            <table className="w-full text-[10px] text-left border-collapse">
              <thead>
                <tr className="bg-[#0B468C] text-slate-900 dark:text-white uppercase text-[8px] font-bold tracking-wider">
                  <th className="py-2 px-3 text-left rounded-l-md">Item / Service</th>
                  <th className="py-2 px-3 text-center w-12">Qty</th>
                  <th className="py-2 px-3 text-right w-20">Price (Rs)</th>
                  <th className="py-2 px-3 text-right rounded-r-md w-24">Total (Rs)</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-gray-100">
                  <td className="py-3 px-3 font-semibold text-gray-800 text-[11px] leading-snug">
                    {receipt.productName}
                  </td>
                  <td className="py-3 px-3 text-center text-gray-600 font-medium">
                    {receipt.quantity}
                  </td>
                  <td className="py-3 px-3 text-right text-gray-600 font-mono">
                    ₹{Math.round(receipt.unitPrice)}
                  </td>
                  <td className="py-3 px-3 text-right text-gray-900 font-bold font-mono">
                    ₹{Math.round(receipt.totalPrice)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex justify-end pt-2">
            <div className="w-48 space-y-1.5 border-t border-gray-100 pt-3 text-[10px]">
              <div className="flex justify-between font-extrabold text-[#0B468C] text-[12px] border-t border-gray-200 pt-2">
                <span>Grand Total:</span>
                <span className="font-mono text-[13px]">₹{Math.round(receipt.totalPrice)}</span>
              </div>
              {typeof receipt.balanceDue === 'number' && receipt.balanceDue > 0 && (
                <>
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Paid / Jama:</span>
                    <span className="font-mono">₹{Math.round(receipt.paidAmount || 0)}</span>
                  </div>
                  <div className="flex justify-between text-red-600 font-bold">
                    <span>Udhaar Baaki:</span>
                    <span className="font-mono">₹{Math.round(receipt.balanceDue)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {receipt.notes && (
            <div className="bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-[9px] text-gray-600">
              <span className="font-bold text-gray-700">Note:</span> {receipt.notes}
            </div>
          )}

          {resolvedShop.upiId && receiptQrDataUrl && (
            <div className="border-t border-dashed border-gray-200 pt-4 text-center space-y-2">
              <p className="text-[9px] font-bold text-[#0B468C] uppercase tracking-wider">
                SCAN TO PAY (UPI)
              </p>
              <div className="inline-block p-1.5 bg-white border-2 border-gray-100 rounded-xl shadow-sm">
                <img
                  src={receiptQrDataUrl}
                  alt="UPI QR Code"
                  className="w-28 h-28 mx-auto animate-fadeIn"
                />
              </div>
              <p className="text-[8px] text-slate-500 dark:text-slate-400 font-mono tracking-wide">
                UPI ID: <span className="font-bold text-gray-800">{resolvedShop.upiId}</span>
              </p>
            </div>
          )}

          <div className="border-t border-gray-100 pt-4 text-center space-y-1 text-slate-500 dark:text-slate-400 text-[8px]">
            <p className="text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
              {resolvedShop.receiptFooter || 'Thank you for your business!'}
            </p>
            {resolvedShop.instagramHandle && (
              <p className="text-pink-600 font-semibold">
                Follow for New Offers &amp; Updates: Instagram {resolvedShop.instagramHandle}
              </p>
            )}
            <p>Please show this bill for warranty claim.</p>
            <p className="text-slate-500 dark:text-slate-400">{resolvedShop.shopName}</p>
          </div>
        </div>
      </div>
    </>
  );
};
