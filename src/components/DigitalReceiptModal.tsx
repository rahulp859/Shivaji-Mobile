import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SHOP_PROFILE,
  ShopBrandingSettings,
  ShopProfile,
  formatWarrantyBadge
} from '../types';
import {
  printHtmlViaHiddenIframe,
  printThermalReceipt,
  ThermalPaperWidth
} from '../utils/thermalPrint';
import { escapeHtml } from '../utils/security';
import { openSafeUrl, useAppDialog } from './AppDialogProvider';
import {
  BrandedReceiptCard,
  BrandedReceiptCardData,
  DEFAULT_MASTER_LOGO_SRC
} from './BrandedReceiptCard';
import {
  buildWhatsAppTextUrl,
  isValidWhatsAppPhone,
  shareElementAsWhatsAppImage,
  shareElementViaSystemSheet
} from '../utils/shareReceiptImage';
import {
  X,
  Printer,
  Image as ImageIcon,
  MessageCircle,
  Eye,
  EyeOff,
  Share2
} from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

export interface DigitalReceiptItem {
  productName: string;
  quantity: number;
  unitPrice: number;
  warrantyMonths?: number;
  warrantyExpiry?: string;
}

export interface DigitalReceiptData {
  id: string;
  date: string;
  customerName: string;
  customerPhone: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  discount?: number;
  paymentMode: string;
  paidAmount?: number;
  paidMode?: string;
  balanceDue?: number;
  warrantyMonths?: number;
  warrantyExpiry?: string;
  notes?: string;
  deviceModel?: string;
  documentType?: BrandedReceiptCardData['documentType'];
  statusLabel?: string;
  items?: DigitalReceiptItem[];
}

interface DigitalReceiptModalProps {
  receipt: DigitalReceiptData | null;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  shopUpiId?: string;
  captureId?: string;
  onClose: () => void;
  onSentSuccess?: (msg: string) => void;
}

export function extractTenDigitPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length >= 12 && digits.startsWith('91')) return digits.slice(-10);
  return digits.slice(-10);
}

export const DigitalReceiptModal: React.FC<DigitalReceiptModalProps> = ({
  receipt,
  shopProfile,
  brandingSettings,
  shopUpiId = '',
  captureId = 'shivaji-receipt-card',
  onClose,
  onSentSuccess
}) => {
  const { notify, promptPhoneNumber } = useAppDialog();
  const resolvedShop = useMemo(
    () => ({ ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) }),
    [shopProfile]
  );

  const [modalPhone, setModalPhone] = useState('');
  const [customReceiptText, setCustomReceiptText] = useState('');
  const [showAdvancedText, setShowAdvancedText] = useState(false);
  const [showCardPreview, setShowCardPreview] = useState(false);
  const [previewScale, setPreviewScale] = useState(0.48);
  const [previewHeight, setPreviewHeight] = useState(460);
  const [isSendingImage, setIsSendingImage] = useState(false);
  const [shareStatusNote, setShareStatusNote] = useState('');
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const previewCardWrapRef = useRef<HTMLDivElement | null>(null);

  useModalBackHandler(Boolean(receipt), onClose, 'digital-receipt');

  useEffect(() => {
    if (!showCardPreview) return;
    const measure = () => {
      const rawW = previewContainerRef.current?.clientWidth || 360;
      const innerW = Math.max(220, rawW - 12);
      const scale = Math.min(1, Math.max(0.32, innerW / 720));
      setPreviewScale(scale);
      const cardH = previewCardWrapRef.current?.scrollHeight || 960;
      setPreviewHeight(Math.ceil(cardH * scale));
    };
    measure();
    const timer = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
    };
  }, [showCardPreview, receipt]);

  useEffect(() => {
    if (!receipt) return;
    setModalPhone(extractTenDigitPhone(receipt.customerPhone));
    setShowAdvancedText(false);
    setShowCardPreview(false);
    setShareStatusNote('');

    const itemsList =
      receipt.items && receipt.items.length > 0
        ? receipt.items
        : [
            {
              productName: receipt.productName,
              quantity: receipt.quantity,
              unitPrice: receipt.unitPrice,
              warrantyMonths: receipt.warrantyMonths,
              warrantyExpiry: receipt.warrantyExpiry
            }
          ];

    const dateFormatted = new Date(receipt.date).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const itemsSummary = itemsList
      .map((it, idx) => {
        const wBadge = formatWarrantyBadge(it.warrantyMonths, it.warrantyExpiry);
        const base = `${idx + 1}. ${it.productName} (${it.quantity} x ₹${it.unitPrice}) = ₹${(
          it.quantity * it.unitPrice
        ).toLocaleString('en-IN')}`;
        return wBadge ? `${base}\n   🛡️ ${wBadge}` : base;
      })
      .join('\n');

    const paidAmt =
      receipt.paidAmount !== undefined ? receipt.paidAmount : receipt.totalPrice;
    const balanceDue =
      receipt.balanceDue !== undefined
        ? receipt.balanceDue
        : Math.max(0, receipt.totalPrice - paidAmt);

    const paymentDetailsLine =
      balanceDue > 0
        ? `💵 *Total Bill:* ₹${receipt.totalPrice.toLocaleString('en-IN')}\n✅ *Paid Now:* ₹${paidAmt.toLocaleString('en-IN')}${
            receipt.paidMode ? ` (${receipt.paidMode})` : ''
          }\n⚠️ *Balance Due (Udhaar):* ₹${balanceDue.toLocaleString('en-IN')}`
        : `💵 *Total Paid:* ₹${receipt.totalPrice.toLocaleString('en-IN')}\n💳 *Payment Mode:* ${receipt.paymentMode}`;

    const upiLine =
      balanceDue > 0 && (resolvedShop.upiId || shopUpiId)
        ? `\n📲 *Pay UPI:* ${resolvedShop.upiId || shopUpiId}`
        : '';

    const deviceLine = receipt.deviceModel ? `\n📱 *Handset:* ${receipt.deviceModel}` : '';
    const hasItemWarranty = itemsList.some((it) =>
      Boolean(formatWarrantyBadge(it.warrantyMonths, it.warrantyExpiry))
    );
    const topWarrantyBadge = formatWarrantyBadge(receipt.warrantyMonths, receipt.warrantyExpiry);
    const warrantyLine = [
      !hasItemWarranty && topWarrantyBadge ? `\n🛡️ *${topWarrantyBadge}*` : '',
      receipt.notes ? `\n📝 *Note:* ${receipt.notes}` : ''
    ].join('');
    const igLine = resolvedShop.instagramHandle
      ? `\n📸 *Instagram:* ${resolvedShop.instagramHandle}`
      : '';

    const text = `🧾 *${resolvedShop.shopName.toUpperCase()} — DIGITAL BILL*
----------------------------------------
🆔 *Bill No:* ${receipt.id}
📅 *Date:* ${dateFormatted}
👤 *Customer:* ${receipt.customerName || 'Valued Customer'}${deviceLine}

*Items & Charges:*
${itemsSummary}
----------------------------------------
${paymentDetailsLine}${upiLine}${warrantyLine}
----------------------------------------
📍 ${resolvedShop.address || 'Chhatarpur Chowk, Main Road, Bagdona'}
📞 ${resolvedShop.phone || ''}${igLine}
🙏 ${resolvedShop.receiptFooter || 'Thank you for visiting SHIVAJI MOBILE!'}`;

    setCustomReceiptText(text);
  }, [receipt, resolvedShop, shopUpiId]);

  const cardData = useMemo<BrandedReceiptCardData | null>(() => {
    if (!receipt) return null;
    const rawItems =
      receipt.items && receipt.items.length > 0
        ? receipt.items
        : [
            {
              productName: receipt.productName,
              quantity: receipt.quantity,
              unitPrice: receipt.unitPrice,
              warrantyMonths: receipt.warrantyMonths,
              warrantyExpiry: receipt.warrantyExpiry
            }
          ];

    const warrantyBadges: string[] = [];
    const lineItems = rawItems.map((it) => {
      const subParts: string[] = [];
      if (it.quantity > 1) {
        subParts.push(`${it.quantity} × ₹${it.unitPrice.toLocaleString('en-IN')}`);
      }
      const wBadge = formatWarrantyBadge(it.warrantyMonths, it.warrantyExpiry);
      if (wBadge) {
        subParts.push(wBadge);
        if (!warrantyBadges.includes(wBadge)) warrantyBadges.push(wBadge);
      }
      return {
        description: it.productName,
        subtext: subParts.length > 0 ? subParts.join(' · ') : undefined,
        amount: Math.round(it.quantity * it.unitPrice * 100) / 100
      };
    });

    const computedSubtotal = lineItems.reduce((sum, item) => sum + item.amount, 0);
    const discount = Math.max(0, Number(receipt.discount) || 0);
    const totalPayable = receipt.totalPrice;
    const paidAmount =
      receipt.paidAmount !== undefined ? receipt.paidAmount : totalPayable;
    const balanceDue =
      receipt.balanceDue !== undefined
        ? receipt.balanceDue
        : Math.max(0, totalPayable - paidAmount);

    const statusLabel =
      receipt.statusLabel ||
      (balanceDue <= 0
        ? receipt.documentType === 'REPAIR SLIP'
          ? 'COMPLETED & TESTED'
          : 'PAID'
        : paidAmount > 0
          ? 'PARTIAL DUE'
          : 'DUE');

    const fallbackWarranty = formatWarrantyBadge(receipt.warrantyMonths, receipt.warrantyExpiry);
    const resolvedWarrantyNote =
      warrantyBadges.length > 0
        ? warrantyBadges.join(' | ')
        : fallbackWarranty || receipt.notes;

    return {
      documentType: receipt.documentType || 'INVOICE',
      referenceId: receipt.id,
      date: receipt.date,
      customerName: receipt.customerName || 'Walk-in Customer',
      customerPhone: modalPhone || receipt.customerPhone,
      deviceModel: receipt.deviceModel,
      statusLabel,
      statusTone: balanceDue <= 0 ? 'paid' : 'due',
      paymentMode: receipt.paymentMode,
      items: lineItems,
      subtotal: computedSubtotal > 0 ? computedSubtotal : totalPayable + discount,
      discount,
      totalPayable,
      paidAmount,
      balanceDue,
      warrantyNote: resolvedWarrantyNote
    };
  }, [receipt, modalPhone]);

  if (!receipt || !cardData) return null;

  const hasCustomLogo = Boolean((brandingSettings?.customLogoDataUrl || '').trim());
  const activeLogoSrc = hasCustomLogo
    ? brandingSettings!.customLogoDataUrl
    : DEFAULT_MASTER_LOGO_SRC;

  const shortBillSummary = `🧾 *${resolvedShop.shopName}* — Bill ${receipt.id}\n👤 ${receipt.customerName || 'Valued Customer'} | Total: ₹${receipt.totalPrice.toLocaleString('en-IN')}${
    cardData.balanceDue > 0
      ? ` (Due: ₹${cardData.balanceDue.toLocaleString('en-IN')})`
      : ` (${receipt.paymentMode})`
  }\nThank you for visiting ${resolvedShop.shopName}!`;

  const receiptPngFileName = `Shivaji_Mobile_${receipt.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;

  const handleSendAsImage = async () => {
    let targetPhone = modalPhone;
    if (!isValidWhatsAppPhone(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
        initialValue: modalPhone,
        confirmLabel: 'Copy Bill & Open WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
      setModalPhone(entered);
    }

    setIsSendingImage(true);
    setShareStatusNote('');
    try {
      const result = await shareElementAsWhatsAppImage({
        elementId: captureId,
        fileName: receiptPngFileName,
        phone: targetPhone,
        text: shortBillSummary,
        title: `${resolvedShop.shopName} — Bill ${receipt.id}`
      });
      if (result.method !== 'cancelled') {
        notify(result.message, 'success');
        setShareStatusNote(result.message);
        onSentSuccess?.(result.message);
      }
    } catch (err: any) {
      console.error('Receipt PNG share failed:', err);
      notify(
        err?.message || 'Could not generate receipt PNG. Try Send as Text or Print.',
        'error'
      );
    } finally {
      setIsSendingImage(false);
    }
  };

  const handleSystemShareFile = async () => {
    setIsSendingImage(true);
    try {
      const result = await shareElementViaSystemSheet({
        elementId: captureId,
        fileName: receiptPngFileName,
        text: customReceiptText,
        title: `${resolvedShop.shopName} — Bill ${receipt.id}`
      });
      if (result.method !== 'cancelled') {
        notify(result.message, 'success');
        setShareStatusNote(result.message);
      }
    } catch (err: any) {
      console.error('System file share failed:', err);
      notify(err?.message || 'Could not share PNG file.', 'error');
    } finally {
      setIsSendingImage(false);
    }
  };

  const handleSendAsText = async () => {
    let targetPhone = modalPhone;
    if (!isValidWhatsAppPhone(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
        initialValue: modalPhone,
        confirmLabel: 'Open WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
      setModalPhone(entered);
    }
    const waUrl = buildWhatsAppTextUrl(targetPhone, customReceiptText);
    openSafeUrl(waUrl);
    onSentSuccess?.('WhatsApp text receipt opened!');
    onClose();
  };

  const handlePrintA4 = () => {
    const cardEl = document.getElementById(captureId);
    if (!cardEl) {
      notify('Receipt template not ready — try Share PNG Image.', 'error');
      return;
    }
    const safeTitle = `${escapeHtml(resolvedShop.shopName)} — ${escapeHtml(receipt.id)}`;
    printHtmlViaHiddenIframe(`<!doctype html>
      <html>
        <head>
          <meta charset="UTF-8" />
          <title>${safeTitle}</title>
          <style>
            body { margin: 0; padding: 24px; background: #fff; display: flex; justify-content: center; font-family: system-ui, sans-serif; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>${cardEl.outerHTML}</body>
      </html>`);
  };

  return (
    <>
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-[#111827] border-2 border-emerald-200 dark:border-emerald-500/35 rounded-2xl w-full max-w-md p-5 space-y-3.5 shadow-2xl relative animate-fadeIn text-slate-900 dark:text-white my-auto max-h-[92vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>

          {/* Header */}
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 pr-6">
            <div
              className={`w-11 h-11 bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow shrink-0 overflow-hidden ${
                hasCustomLogo ? 'rounded-xl p-1' : 'rounded-full'
              }`}
            >
              <img
                src={activeLogoSrc}
                alt={resolvedShop.shopName}
                className={hasCustomLogo ? 'w-full h-full object-contain' : 'w-full h-full object-cover scale-105'}
              />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-sm sm:text-base tracking-tight uppercase truncate">
                {resolvedShop.shopName}
              </h3>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono">
                Bill Ready — Share on WhatsApp
              </p>
            </div>
          </div>

          {/* Quick Summary Box */}
          <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Customer:</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {receipt.customerName || 'Walk-in Customer'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Item / Service:</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[220px]">
                {receipt.productName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Payment Mode:</span>
              <span className="font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded text-[10px] font-bold">
                {receipt.paymentMode}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2 text-sm font-extrabold text-teal-700 dark:text-teal-300">
              <span>Total Amount:</span>
              <span className="font-mono tabular-nums">
                ₹{receipt.totalPrice.toLocaleString('en-IN')}
              </span>
            </div>
            {(cardData.balanceDue > 0 || cardData.paidAmount < cardData.totalPayable) && (
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-emerald-700 dark:text-emerald-400">
                  Paid: ₹{cardData.paidAmount.toLocaleString('en-IN')}
                </span>
                <span className="text-rose-600 dark:text-rose-400 font-bold">
                  Due: ₹{cardData.balanceDue.toLocaleString('en-IN')}
                </span>
              </div>
            )}
            {(brandingSettings?.upiQrImageDataUrl || resolvedShop.upiId) && (
              <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
                {brandingSettings?.upiQrImageDataUrl && (
                  <img
                    src={brandingSettings.upiQrImageDataUrl}
                    alt="Shop Payment QR"
                    className="w-12 h-12 rounded-lg bg-white border border-slate-200 object-contain p-0.5 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1 text-[11px]">
                  <div className="font-bold text-slate-800 dark:text-slate-100">
                    Scan Shop QR to Pay
                  </div>
                  {resolvedShop.upiId && (
                    <div className="font-mono text-slate-600 dark:text-slate-300 truncate">
                      UPI: {resolvedShop.upiId}
                    </div>
                  )}
                  {cardData.balanceDue > 0 && (
                    <div className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      Pending Due: ₹{cardData.balanceDue.toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Editable Phone Input */}
          <div className="space-y-1.5 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono uppercase tracking-wider">
              Customer WhatsApp Number
            </label>
            <div className="flex">
              <span className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
                +91
              </span>
              <input
                type="tel"
                placeholder="Enter 10-digit mobile number"
                value={modalPhone}
                onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
                className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>
          </div>

          {/* PRIMARY DIRECT WHATSAPP IMAGE SHARE + SECONDARY SHARE FILE + TEXT */}
          <div className="space-y-2.5 pt-0.5">
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                disabled={isSendingImage}
                onClick={handleSendAsImage}
                className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-md shadow-emerald-500/15 disabled:opacity-50 cursor-pointer"
              >
                {isSendingImage ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>Preparing...</span>
                  </>
                ) : (
                  <>
                    <ImageIcon size={14} className="shrink-0" />
                    <span>Send Bill on WhatsApp</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isSendingImage}
                onClick={handleSystemShareFile}
                title="Share File via System Share Sheet"
                aria-label="Share File"
                className="px-3 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center justify-center gap-1 text-[11px] font-bold active:scale-95 transition-all disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Share2 size={14} className="shrink-0" />
                <span className="hidden sm:inline">Share File</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleSendAsText}
              className="w-full bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-slate-700"
            >
              <MessageCircle size={14} className="text-[#25D366] shrink-0" />
              <span>Send as Text Only</span>
            </button>

            {/* Thermal Print (58mm & 80mm) + A4 */}
            <div className="grid grid-cols-3 gap-2">
              {(['58mm', '80mm'] as ThermalPaperWidth[]).map((width) => (
                <button
                  key={width}
                  type="button"
                  onClick={() => {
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
                  }}
                  className="bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-blue-700 dark:text-[#8AB4FF] border border-blue-200 dark:border-blue-500/40 font-bold text-[11px] py-2 rounded-xl flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
                >
                  <Printer size={12} />
                  <span>{width}</span>
                </button>
              ))}

              <button
                type="button"
                onClick={handlePrintA4}
                className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold text-[11px] py-2 rounded-xl flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
              >
                <Printer size={12} />
                <span>Print PDF</span>
              </button>
            </div>
          </div>

          {shareStatusNote && (
            <div className="bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300 p-2.5 rounded-xl text-[11px] leading-relaxed">
              {shareStatusNote}
            </div>
          )}

          {/* Optional Receipt Image Preview + Message Text Editor */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowCardPreview((v) => !v)}
              className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              {showCardPreview ? <EyeOff size={12} /> : <Eye size={12} />}
              <span>{showCardPreview ? 'Hide Receipt Preview' : 'Preview Bill Image'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdvancedText((v) => !v)}
              className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-mono cursor-pointer"
            >
              {showAdvancedText ? 'Hide Text Editor' : 'Edit Text'}
            </button>
          </div>

          {showCardPreview && (
            <div
              ref={previewContainerRef}
              className="overflow-hidden bg-[#F7F5F0] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <div
                style={{
                  width: '100%',
                  height: `${previewHeight}px`,
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                <div
                  ref={previewCardWrapRef}
                  style={{
                    width: '720px',
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left'
                  }}
                >
                  <BrandedReceiptCard
                    id={`${captureId}-preview`}
                    data={cardData}
                    shopProfile={resolvedShop}
                    brandingSettings={brandingSettings}
                  />
                </div>
              </div>
            </div>
          )}

          {showAdvancedText && (
            <textarea
              value={customReceiptText}
              onChange={(e) => setCustomReceiptText(e.target.value)}
              rows={5}
              className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 font-mono"
            />
          )}

          <div className="text-center pt-0.5">
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline font-medium cursor-pointer"
            >
              Close Window
            </button>
          </div>
        </div>
      </div>

      {/* Off-screen Full-Resolution Branded Receipt Card (#shivaji-receipt-card) for html-to-image PNG Export */}
      <BrandedReceiptCard
        id={captureId}
        data={cardData}
        shopProfile={resolvedShop}
        brandingSettings={brandingSettings}
        offscreen
      />
    </>
  );
};
