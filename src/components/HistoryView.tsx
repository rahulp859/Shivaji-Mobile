import React, { useState, useMemo } from 'react';
import { Transaction, Category, Product, ShopProfile, ShopBrandingSettings, DEFAULT_SHOP_PROFILE, KhataEntry, formatWarrantyBadge, computeWarrantyExpiry, extractSerialNumber, getWarrantyStatus } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { escapeHtml } from '../utils/security';
import { printThermalReceipt, printHtmlViaHiddenIframe } from '../utils/thermalPrint';
import { useAppDialog, openSafeUrl } from './AppDialogProvider';
import { DigitalReceiptData, DigitalReceiptModal } from './DigitalReceiptModal';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { 
  ArrowUpRight, 
  ArrowDownLeft, 
  Calendar, 
  FileText, 
  Search, 
  Filter, 
  IndianRupee, 
  TrendingUp, 
  ShieldAlert, 
  Layers,
  Trash2,
  CheckCircle2,
  X,
  Printer,
  Smartphone,
  ShieldCheck,
  RefreshCw,
  Clock,
  AlertTriangle,
  RotateCcw,
  Wallet
} from 'lucide-react';

interface HistoryViewProps {
  isAdmin?: boolean;
  transactions: Transaction[];
  khataEntries?: KhataEntry[];
  categories: Category[];
  products: Product[];
  shopUpiId?: string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  deleteTransaction: (id: string) => void;
  deleteKhataEntry?: (id: string) => void;
  clearAllTransactions: () => void;
  addTransaction: (tx: Omit<Transaction, 'id' | 'date'>) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  isAdmin = false,
  transactions,
  khataEntries = [],
  categories,
  products,
  shopUpiId,
  shopProfile,
  brandingSettings,
  deleteTransaction,
  deleteKhataEntry,
  clearAllTransactions,
  addTransaction
}) => {
  const { confirmAction } = useAppDialog();
  const resolvedShop = { ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) };
  const canDelete = isAdmin;

  // --- SUB-VIEW NAVIGATION STATE ---
  const [activeSubTab, setActiveSubTab] = useState<'ledger' | 'warranty'>('ledger');

  // --- LEDGER FILTERS ---
  const [filterType, setFilterType] = useState<'all' | 'procurement' | 'sale' | 'warranty_claim' | 'khata_payment'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // --- WARRANTY REGISTRY FILTERS ---
  const [warrantySearchQuery, setWarrantySearchQuery] = useState<string>('');
  const [warrantyStatusFilter, setWarrantyStatusFilter] = useState<'all' | 'active' | 'ending_soon' | 'expired'>('all');

  // --- SWAP / REPLACEMENT CLAIM MODAL STATE ---
  const [showSwapModal, setShowSwapModal] = useState<boolean>(false);
  const [swapOriginalTx, setSwapOriginalTx] = useState<Transaction | null>(null);
  const [swapReason, setSwapReason] = useState<string>('Defective replacement');
  const [swapNewSerial, setSwapNewSerial] = useState<string>('');
  const [swapSuccessMessage, setSwapSuccessMessage] = useState<string>('');
  const [showSwapReceiptModal, setShowSwapReceiptModal] = useState<boolean>(false);
  const [swapReceiptDetails, setSwapReceiptDetails] = useState<any | null>(null);
  const [swapReceiptText, setSwapReceiptText] = useState<string>('');
  const [shareInvoiceReceipt, setShareInvoiceReceipt] = useState<DigitalReceiptData | null>(null);

  useModalBackHandler(showSwapModal, () => setShowSwapModal(false), 'warranty-swap-modal');
  useModalBackHandler(showSwapReceiptModal, () => setShowSwapReceiptModal(false), 'warranty-swap-receipt');

  // Indian currency formatting helper
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(val);
  };

  // --- UNIFIED CHRONOLOGICAL LEDGER FEED (Transactions + Khata Vasooli Payments) ---
  const ledgerFeed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    type LedgerItem =
      | { kind: 'tx'; date: string; tx: Transaction }
      | { kind: 'khata'; date: string; entry: KhataEntry };

    const items: LedgerItem[] = [];

    if (filterType !== 'khata_payment') {
      transactions.forEach((t) => {
        const matchesType = filterType === 'all' || t.type === filterType;
        if (!matchesType) return;
        const matchesQuery =
          !q ||
          t.productName.toLowerCase().includes(q) ||
          (t.notes && t.notes.toLowerCase().includes(q)) ||
          (t.customerName && t.customerName.toLowerCase().includes(q)) ||
          (t.customerPhone && t.customerPhone.toLowerCase().includes(q)) ||
          (t.paymentMode && t.paymentMode.toLowerCase().includes(q)) ||
          t.id.toLowerCase().includes(q);
        if (matchesQuery) {
          items.push({ kind: 'tx', date: t.date, tx: t });
        }
      });
    }

    if (filterType === 'all' || filterType === 'khata_payment') {
      khataEntries.forEach((entry) => {
        if (entry.entryType !== 'payment') return;
        const matchesQuery =
          !q ||
          entry.partyName.toLowerCase().includes(q) ||
          (entry.description && entry.description.toLowerCase().includes(q)) ||
          (entry.paymentMode && entry.paymentMode.toLowerCase().includes(q)) ||
          entry.id.toLowerCase().includes(q) ||
          'khata vasooli payment'.includes(q);
        if (matchesQuery) {
          items.push({ kind: 'khata', date: entry.date, entry });
        }
      });
    }

    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, khataEntries, filterType, searchQuery]);

  // --- LEDGER BALANCING STATS (Gross Sales strictly from Transactions — Zero Double-Counting!) ---
  const ledgerStats = useMemo(() => {
    const outboundSales = transactions.filter((t) => t.type === 'sale');
    const inboundProcures = transactions.filter((t) => t.type === 'procurement');
    const warrantySwaps = transactions.filter((t) => t.type === 'warranty_claim');
    const khataPayments = khataEntries.filter((e) => e.entryType === 'payment');

    const totalInboundCost = inboundProcures.reduce((sum, t) => sum + (t.quantity * t.unitPrice), 0);
    const totalOutboundRev = outboundSales.reduce((sum, t) => sum + (t.quantity * t.unitPrice), 0);
    const totalKhataCollected = khataPayments.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    const netCashflow = totalOutboundRev - totalInboundCost;

    return {
      totalInboundCost,
      totalOutboundRev,
      totalKhataCollected,
      netCashflow,
      inboundCount: inboundProcures.length,
      outboundCount: outboundSales.length,
      warrantySwapCount: warrantySwaps.length,
      khataPaymentCount: khataPayments.length
    };
  }, [transactions, khataEntries]);

  // --- EXTRACT TRANSACTIONS ELIGIBLE FOR WARRANTY REGISTRY ---
  // Sales of products that contain a warrantyExpiry value
  const warrantyRegistryItems = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return transactions
      .filter((t) => t.type === 'sale' && t.warrantyExpiry)
      .map((t) => {
        // Calculate remaining warranty days
        let daysRemaining = 0;
        let isExpired = true;
        let isEndingSoon = false;

        if (t.warrantyExpiry) {
          const expDate = new Date(t.warrantyExpiry);
          expDate.setHours(0, 0, 0, 0);
          const diffTime = expDate.getTime() - today.getTime();
          daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          isExpired = daysRemaining < 0;
          isEndingSoon = !isExpired && daysRemaining <= 15;
        }

        // Get replacements/swaps history for this order ID
        const claimsTimeline = transactions.filter((rt) => 
          rt.type === 'warranty_claim' && 
          (rt.notes?.toLowerCase().includes(t.id.toLowerCase()) || 
           (rt.productId === t.productId && rt.customerPhone === t.customerPhone))
        );

        return {
          originalSale: t,
          daysRemaining,
          isExpired,
          isEndingSoon,
          claimsTimeline
        };
      })
      .filter(({ originalSale, isExpired, isEndingSoon, claimsTimeline }) => {
        const query = warrantySearchQuery.trim().toLowerCase();
        const matchesSearch = 
          !query ||
          originalSale.productName.toLowerCase().includes(query) ||
          originalSale.id.toLowerCase().includes(query) ||
          (originalSale.customerName && originalSale.customerName.toLowerCase().includes(query)) ||
          (originalSale.customerPhone && originalSale.customerPhone.toLowerCase().includes(query)) ||
          (originalSale.notes && originalSale.notes.toLowerCase().includes(query)) ||
          claimsTimeline.some((c) => c.notes?.toLowerCase().includes(query));

        let matchesStatus = true;
        if (warrantyStatusFilter === 'active') {
          matchesStatus = !isExpired && !isEndingSoon;
        } else if (warrantyStatusFilter === 'ending_soon') {
          matchesStatus = isEndingSoon;
        } else if (warrantyStatusFilter === 'expired') {
          matchesStatus = isExpired;
        }

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => new Date(b.originalSale.date).getTime() - new Date(a.originalSale.date).getTime());
  }, [transactions, warrantySearchQuery, warrantyStatusFilter]);

  // --- WARRANTY METRICS BANNER ---
  const warrantyMetrics = useMemo(() => {
    const allWarrantySales = transactions.filter((t) => t.type === 'sale' && t.warrantyExpiry);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let activeCount = 0;
    let expiredCount = 0;
    let endingSoonCount = 0;

    allWarrantySales.forEach((t) => {
      if (t.warrantyExpiry) {
        const expDate = new Date(t.warrantyExpiry);
        expDate.setHours(0, 0, 0, 0);
        const diffTime = expDate.getTime() - today.getTime();
        const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (days < 0) {
          expiredCount++;
        } else if (days <= 15) {
          endingSoonCount++;
        } else {
          activeCount++;
        }
      }
    });

    const swapsTotal = transactions.filter((t) => t.type === 'warranty_claim').length;

    return {
      activeCount,
      expiredCount,
      endingSoonCount,
      swapsTotal,
      grandTotal: allWarrantySales.length
    };
  }, [transactions]);

  // --- ACTION: INITIALIZE SWAP FORM ---
  const handleOpenSwapModal = (tx: Transaction) => {
    setSwapOriginalTx(tx);
    setSwapReason('Defective: Not turning on / Not charging');
    setSwapNewSerial('');
    setShowSwapModal(true);
  };

  // --- ACTION: SUBMIT FREE WARRANTY REPLACEMENT SWAP ---
  const handleProcessSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapOriginalTx) return;

    // Verify the product still exists and we have stock to replace it
    const product = products.find(p => p.id === swapOriginalTx.productId);
    if (product && product.quantity <= 0) {
      const proceed = await confirmAction({
        title: 'Out of Stock Swap',
        message: 'This item appears OUT OF STOCK in your active inventory. Processing this warranty replacement will drive active stock into negative and log 1 unit as defective stock. Proceed?',
        confirmLabel: 'Proceed Swap',
        destructive: true
      });
      if (!proceed) return;
    }

    // Process replacement claim
    const swapId = `CLAIM-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const generatedDateString = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    // Record old serial as Replaced and save new replacement serial inside notes (rules-safe)
    const oldSerial = extractSerialNumber(swapOriginalTx.notes);
    const newSerialClean = swapNewSerial.trim();
    const serialAuditParts: string[] = [];
    if (oldSerial) serialAuditParts.push(`Old SN: ${oldSerial} (Replaced)`);
    if (newSerialClean) serialAuditParts.push(`New SN: ${newSerialClean}`);
    const serialAuditText = serialAuditParts.length > 0 ? ` | ${serialAuditParts.join(' | ')}` : '';

    // Log warranty claim transaction
    addTransaction({
      type: 'warranty_claim',
      productId: swapOriginalTx.productId,
      productName: `Warranty Replace: ${swapOriginalTx.productName}`,
      categoryKey: swapOriginalTx.categoryKey,
      quantity: 1,
      unitPrice: 0, // FREE swap replacement
      notes: `🔄 Replaced original bill ${swapOriginalTx.id}. Reason: "${swapReason.trim()}"${serialAuditText}`.slice(0, 480),
      customerName: swapOriginalTx.customerName || 'Valued Customer',
      customerPhone: swapOriginalTx.customerPhone || undefined,
      paymentMode: 'Free Swap'
    });
    setSwapNewSerial('');

    const resolvedExpiryText =
      formatWarrantyBadge(swapOriginalTx.warrantyMonths, swapOriginalTx.warrantyExpiry) ||
      swapOriginalTx.warrantyExpiry ||
      'Original Purchase Warranty';

    // Generate Invoice/Receipt Info for Swap
    const receipt = {
      id: swapId,
      originalBillId: swapOriginalTx.id,
      productName: swapOriginalTx.productName,
      customerName: swapOriginalTx.customerName || 'Valued Customer',
      customerPhone: swapOriginalTx.customerPhone || '',
      reason: swapReason.trim(),
      date: generatedDateString,
      originalExpiry: swapOriginalTx.warrantyExpiry || resolvedExpiryText,
      warrantyExpiry: swapOriginalTx.warrantyExpiry || resolvedExpiryText // Original warranty expiry remains fully active!
    };

    const waText = `*${resolvedShop.shopName.toUpperCase()}* 🛡️📱
----------------------------------------
*Warranty Replacement Swap Receipt*
----------------------------------------
👤 *Customer:* ${receipt.customerName}
📅 *Date of Swap:* ${receipt.date}
🧾 *Original Invoice ID:* ${receipt.originalBillId}

*Replacement Information:*
📦 *Product Swapped:* ${receipt.productName}
📝 *Reason for Return:* ${receipt.reason}
💰 *Swap Service Fees:* ₹0 (FREE SWAP)

----------------------------------------
🛡️ *Warranty Status:* REMAINS ACTIVE
📅 *Coverage:* ${resolvedExpiryText}
----------------------------------------
*Policy:* Your original purchase warranty remains active and unaffected by this replacement.

${resolvedShop.receiptFooter || 'Thank you for your trust!'} 🙏`;

    setSwapReceiptDetails(receipt);
    setSwapReceiptText(waText);
    setShowSwapModal(false);
    setShowSwapReceiptModal(true);

    // Auto-alert successful swap
    setSwapSuccessMessage(`Successfully processed 1 unit replacement swap for ${swapOriginalTx.productName}!`);
    setTimeout(() => {
      setSwapSuccessMessage('');
    }, 4500);
  };

  // --- PRINT RECEIPT ACTION (Hidden Iframe, No Popup Required) ---
  const handlePrintSwapReceipt = (details: any) => {
    const html = `<!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8" />
          <title>Warranty Swap Receipt - ${escapeHtml(resolvedShop.shopName)}</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1F2937; padding: 25px; background: #fff; }
            .receipt-container { width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #E5E7EB; padding: 30px; border-radius: 8px; position: relative; }
            .receipt-container::before { content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 6px; background-color: #2DD4BF; border-top-left-radius: 8px; border-top-right-radius: 8px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #F3F4F6; padding-bottom: 15px; margin-bottom: 20px; }
            .brand-title { font-size: 18px; font-weight: 800; color: #059669; text-transform: uppercase; line-height: 1.2; margin-bottom: 3px; }
            .brand-desc { font-size: 10px; color: #4B5563; }
            .meta { text-align: right; font-size: 11px; color: #6B7280; }
            .badge { background-color: #ECFDF5; color: #059669; font-weight: 700; padding: 3px 8px; border-radius: 4px; font-size: 9px; display: inline-block; margin-bottom: 5px; border: 1px solid rgba(16, 185, 129, 0.2); }
            .customer { display: flex; justify-content: space-between; background-color: #F9FAFB; padding: 12px; border-radius: 6px; margin-bottom: 20px; border: 1px solid #E5E7EB; font-size: 11px; }
            .customer-title { font-size: 9px; text-transform: uppercase; color: #6B7280; font-weight: 700; margin-bottom: 3px; }
            .customer-name { font-weight: 700; color: #111827; }
            .table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            .table th { background-color: #10B981; color: #FFFFFF; font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 8px 10px; text-align: left; }
            .table td { padding: 10px; border-bottom: 1px solid #E5E7EB; }
            .table td:last-child { text-align: right; font-weight: 700; color: #059669; }
            .policy { background-color: #EFF6FF; border-left: 3px solid #3B82F6; padding: 12px; margin-bottom: 20px; font-size: 11px; color: #1E40AF; border-radius: 0 4px 4px 0; }
            .footer { text-align: center; font-size: 10px; color: #6B7280; border-top: 1px solid #F3F4F6; padding-top: 15px; }
            @media print {
              body { padding: 0; margin: 0; background: #fff; }
              .receipt-container { border: none; max-width: 100%; padding: 0; }
              .receipt-container::before { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="receipt-container">
            <div class="header">
              <div>
                <h1 class="brand-title">${escapeHtml(resolvedShop.shopName)}</h1>
                ${resolvedShop.tagline ? `<p class="brand-desc">${escapeHtml(resolvedShop.tagline)}</p>` : ''}
              </div>
              <div class="meta">
                <span class="badge">WARRANTY REPLACEMENT SWAP</span>
                <div>Claim Date: <strong>${escapeHtml(details.date)}</strong></div>
                <div style="font-size: 9px; margin-top: 3px;">Claim ID: <strong>${escapeHtml(details.id)}</strong></div>
              </div>
            </div>

            <div class="customer">
              <div>
                <div class="customer-title">Customer Registered</div>
                <div class="customer-name">${escapeHtml(details.customerName)}</div>
                <div>Phone: ${escapeHtml(details.customerPhone || 'N/A')}</div>
              </div>
              <div style="text-align: right;">
                <div class="customer-title">Original Bill Reference</div>
                <div class="customer-name" style="color: #10B981;">Order ID: ${escapeHtml(details.originalBillId)}</div>
                ${resolvedShop.gstin ? `<div>GSTIN: ${escapeHtml(resolvedShop.gstin)}</div>` : ''}
              </div>
            </div>

            <table class="table">
              <thead>
                <tr>
                  <th>Product Swapped & Checked</th>
                  <th style="text-align: center; width: 70px;">Quantity</th>
                  <th style="text-align: right; width: 140px;">Replacement Fee</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div style="font-weight: bold; color: #111827;">${escapeHtml(details.productName)}</div>
                    <div style="font-size: 10px; color: #6B7280; margin-top: 3px; font-style: italic;">Return Cause: "${escapeHtml(details.reason)}"</div>
                  </td>
                  <td style="text-align: center;">1 Unit</td>
                  <td style="text-align: right;">₹0 (COMPLIMENTARY SWAP)</td>
                </tr>
              </tbody>
            </table>

            <div class="policy">
              <strong>WARRANTY COVERAGE STATUS:</strong><br>
              Your original purchase warranty remains active and unaffected till <strong>${escapeHtml(details.originalExpiry)}</strong>. Original purchase terms apply.
            </div>

            <div class="footer">
              <p style="font-weight: bold; color: #1F2937; margin-bottom: 5px;">${escapeHtml(resolvedShop.receiptFooter || 'Thank You! Visit Again.')}</p>
              ${resolvedShop.address ? `<p>${escapeHtml(resolvedShop.address)}</p>` : ''}
              ${resolvedShop.phone ? `<p>Contact: ${escapeHtml(resolvedShop.phone)}</p>` : ''}
            </div>
          </div>
        </body>
      </html>`;
    printHtmlViaHiddenIframe(html);
  };

  return (
    <div className="space-y-4">
      {/* SUCCESS / ALERT NOTIFICATION BANNER */}
      {swapSuccessMessage && (
        <div className="bg-[#10B981]/15 border border-[#10B981] text-teal-700 dark:text-teal-300 p-3.5 rounded-xl flex items-center gap-3 animate-pulse">
          <CheckCircle2 className="text-teal-700 dark:text-teal-300 flex-shrink-0" size={18} />
          <p className="text-xs font-semibold">{swapSuccessMessage}</p>
        </div>
      )}

      {/* DUAL-TAB SEGMENTED NAVIGATION CONTROLS */}
      <div className="flex gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-1.5 rounded-2xl shadow-inner">
        <button
          onClick={() => setActiveSubTab('ledger')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold transition-all duration-200 flex items-center justify-center gap-2.5 ${
            activeSubTab === 'ledger'
              ? 'bg-gradient-to-r from-[#5B8DEF] to-[#4F7FE3] text-white shadow-md shadow-[#5B8DEF]/15 border border-[#6F9FFF]/20'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-[#1C2030]/50'
          }`}
        >
          <TrendingUp size={16} className={activeSubTab === 'ledger' ? 'text-white' : 'text-[#5B8DEF]'} />
          <span>Capital Flow Ledger</span>
        </button>
        <button
          onClick={() => setActiveSubTab('warranty')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold transition-all duration-200 flex items-center justify-center gap-2.5 ${
            activeSubTab === 'warranty'
              ? 'bg-gradient-to-r from-[#2DD4BF] to-[#14B8A6] text-[#0F1117] shadow-md shadow-[#2DD4BF]/15 border border-[#4EECD7]/20'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-[#1C2030]/50'
          }`}
        >
          <ShieldCheck size={16} className={activeSubTab === 'warranty' ? 'text-[#0F1117]' : 'text-[#2DD4BF]'} />
          <span>Warranty Claims & Registry</span>
        </button>
      </div>

      {/* ======================= VIEW 1: CAPITAL FLOW LEDGER ======================= */}
      {activeSubTab === 'ledger' && (
        <div className="space-y-4">
          {/* LEDGER STATS HEADER */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
            <span className="block text-[10px] font-mono text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2.5">
              Cockpit Capital Flow Balancing
            </span>
            
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              {/* Outbound Settlements */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/20 transition-all">
                <div className="flex items-center gap-1.5 text-teal-700 dark:text-teal-300 text-[10px] font-mono uppercase font-semibold">
                  <ArrowUpRight size={13} /> Sales Out
                </div>
                <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  {formatCurrency(ledgerStats.totalOutboundRev)}
                </p>
                <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">{ledgerStats.outboundCount} transactions logged</span>
              </div>

              {/* Inbound Procurements */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF]/20 transition-all">
                <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-[10px] font-mono uppercase font-semibold">
                  <ArrowDownLeft size={13} /> Stock In
                </div>
                <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  {formatCurrency(ledgerStats.totalInboundCost)}
                </p>
                <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">{ledgerStats.inboundCount} procurements logged</span>
              </div>

              {/* Net Flow Indicator */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-center">
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 font-semibold uppercase">Net Business Balance</span>
                <p className={`text-base font-bold mt-1 font-mono ${ledgerStats.netCashflow >= 0 ? 'text-teal-700 dark:text-teal-300' : 'text-amber-700 dark:text-amber-400'}`}>
                  {ledgerStats.netCashflow >= 0 ? '+' : ''}{formatCurrency(ledgerStats.netCashflow)}
                </p>
                <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
                  {ledgerStats.netCashflow >= 0 ? 'Surplus Cashflow' : 'Deficit Investments'}
                </span>
              </div>
            </div>

            {/* Quick Summary Badges */}
            <div className="bg-slate-50/95 dark:bg-[#090D16]/90 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 text-[10px]">
              <span className="text-slate-500 dark:text-slate-400">
                Khata Vasooli: <strong className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">{formatCurrency(ledgerStats.totalKhataCollected)} ({ledgerStats.khataPaymentCount})</strong>
              </span>
              <span className="text-gray-600 font-mono">|</span>
              <span className="text-slate-500 dark:text-slate-400">Claims Logged: <strong className="text-emerald-700 dark:text-emerald-400 font-mono">{ledgerStats.warrantySwapCount} claims</strong></span>
              <span className="text-gray-600 font-mono">|</span>
              <span className="text-slate-500 dark:text-slate-400">Total Activities: <strong className="text-slate-900 dark:text-white font-mono">{transactions.length + ledgerStats.khataPaymentCount} records</strong></span>
            </div>
          </div>

          {/* SEARCH & FILTERS PANEL */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
                <input
                  type="text"
                  placeholder="Search mobile no, serial no, order ID, product, client..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Rounded-Full Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'sale', label: 'Sales' },
                  { key: 'khata_payment', label: `Khata Vasooli (${ledgerStats.khataPaymentCount})` },
                  { key: 'procurement', label: 'Purchases' },
                  { key: 'warranty_claim', label: 'Swaps' }
                ].map((btn) => (
                  <button
                    key={btn.key}
                    onClick={() => setFilterType(btn.key as any)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap border ${
                      filterType === btn.key
                        ? 'theme-accent-btn border-transparent shadow-sm font-bold'
                        : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* CHRONOLOGICAL LIST CARD */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
              <span className="text-xs font-mono text-blue-600 dark:text-blue-400 font-bold uppercase tracking-wider">
                Chronological Transactions Ledger
              </span>
              <div className="flex items-center gap-2">
                {transactions.length > 0 && isAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      const conf = await confirmAction({
                        title: 'Clear Entire Ledger',
                        message: 'Are you sure you want to delete the entire Sales & Ledger History? This action is irreversible.',
                        confirmLabel: 'Clear Ledger',
                        destructive: true
                      });
                      if (conf) {
                        clearAllTransactions();
                      }
                    }}
                    className="flex items-center gap-1 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/35 px-2 py-0.5 rounded-lg text-[9px] font-mono uppercase font-bold transition-all"
                  >
                    <Trash2 size={10} />
                    Clear Ledger
                  </button>
                )}
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-[#090D16] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                  {ledgerFeed.length} items found
                </span>
              </div>
            </div>

            {ledgerFeed.length === 0 ? (
              <div className="p-12 text-center text-slate-500 dark:text-slate-400 text-xs italic">
                No matching transactions found in the database.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[450px] overflow-y-auto">
                {ledgerFeed.map((item) => {
                  if (item.kind === 'khata') {
                    const entry = item.entry;
                    const dateObj = new Date(entry.date);
                    return (
                      <div key={`khata_${entry.id}`} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#1D212E]/40 transition-colors">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                            <Wallet size={15} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/25">
                                KHATA VASOOLI
                              </span>
                              <h5 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {entry.partyName}
                              </h5>
                              <span className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                {entry.paymentMode || 'Cash'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
                              <span className="px-1 rounded-[3px] text-[7px] font-bold uppercase bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                Khata Payment
                              </span>
                              <span>•</span>
                              <span className="flex items-center gap-0.5">
                                <Calendar size={10} />
                                {dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {entry.recordedBy && (
                                <>
                                  <span>•</span>
                                  <span>By {entry.recordedBy}</span>
                                </>
                              )}
                            </div>
                            {entry.description && (
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-1.5 flex items-center gap-1">
                                <FileText size={10} className="text-gray-600" />
                                <span className="italic line-clamp-1">"{entry.description}"</span>
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t border-slate-200 dark:border-slate-800 sm:border-t-0">
                          <div className="text-left sm:text-right">
                            <span className="text-xs font-mono font-bold block text-emerald-700 dark:text-emerald-400 tabular-nums">
                              +{formatCurrency(entry.amount)}
                            </span>
                            <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono block">
                              Khata Recovery • Galla In
                            </span>
                          </div>
                          {canDelete && deleteKhataEntry && (
                            <button
                              type="button"
                              onClick={async () => {
                                const proceed = await confirmAction({
                                  title: 'Delete Khata Vasooli Entry',
                                  message: `Permanently delete this Khata payment of ${formatCurrency(entry.amount)} for "${entry.partyName}"? This will remove it from SQLite & Firestore, recalculate the party's Khata balance and Cash Galla total, and sync to Google Sheets.`,
                                  confirmLabel: 'Delete Vasooli',
                                  destructive: true
                                });
                                if (proceed) {
                                  deleteKhataEntry(entry.id);
                                }
                              }}
                              className="p-1.5 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 rounded-lg text-rose-700 dark:text-rose-400 border border-rose-500/15 hover:border-rose-500/35 transition-all cursor-pointer shrink-0"
                              title="Delete Khata Vasooli entry & recalculate balance"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const t = item.tx;
                  const dateObj = new Date(t.date);
                  const isSale = t.type === 'sale';
                  const isClaim = t.type === 'warranty_claim';
                  const matchedProd = products.find((p) => p.id === t.productId);
                  const resolvedWarrantyMonths =
                    t.warrantyMonths || (isSale ? matchedProd?.warrantyMonths || 0 : 0);
                  const resolvedWarrantyExpiry =
                    t.warrantyExpiry ||
                    (isSale && resolvedWarrantyMonths > 0
                      ? computeWarrantyExpiry(resolvedWarrantyMonths, dateObj)
                      : undefined);
                  const warrantyBadge = isSale
                    ? formatWarrantyBadge(resolvedWarrantyMonths, resolvedWarrantyExpiry)
                    : '';

                  return (
                    <div key={t.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#1D212E]/40 transition-colors">
                      <div className="flex items-start gap-3 min-w-0">
                        {/* Transaction Icon */}
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                          isClaim 
                            ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/35' 
                            : isSale 
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-teal-700 dark:text-teal-300 border border-emerald-500/15' 
                              : 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-[#5B8DEF]/15'
                        }`}>
                          {isClaim ? <RefreshCw size={15} /> : isSale ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 font-bold bg-slate-100/80 dark:bg-[#090D16] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                              {t.id.toUpperCase()}
                            </span>
                            <h5 className="text-xs font-bold text-slate-900 dark:text-white truncate">{t.productName}</h5>
                            {t.paymentMode && (
                              <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                (t.paymentMode === 'Credit (Udhar)' || t.paymentMode === 'Store Credit' || t.paymentMode === 'Pending') 
                                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/35' 
                                  : t.paymentMode === 'Free Swap'
                                    ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/35'
                                    : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/15'
                              }`}>
                                {t.paymentMode === 'Store Credit' || t.paymentMode === 'Pending' ? 'Udhaar (Credit)' : t.paymentMode}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
                            <span className={`px-1 rounded-[3px] text-[7px] font-bold uppercase ${
                              isClaim ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400' : isSale ? 'bg-emerald-50 dark:bg-emerald-500/15 text-teal-700 dark:text-teal-300' : 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400'
                            }`}>
                              {t.type}
                            </span>
                            <span>•</span>
                            <span className="text-slate-700 dark:text-slate-300 font-bold">{t.quantity} Units</span>
                            <span>•</span>
                            <span className="flex items-center gap-0.5">
                              <Calendar size={10} />
                              {dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {warrantyBadge && (() => {
                              const wStat = getWarrantyStatus(t.warrantyExpiry, resolvedWarrantyMonths, t.date);
                              const isExp = wStat ? wStat.isExpired : false;
                              return (
                                <>
                                  <span>•</span>
                                  <span
                                    className={`font-bold inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                                      isExp
                                        ? 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border-rose-200/80 dark:border-rose-500/30'
                                        : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-500/30'
                                    }`}
                                  >
                                    🛡️ {warrantyBadge}
                                    {wStat && (
                                      <span className="ml-0.5 opacity-90">
                                        · {wStat.isExpired ? 'Expired' : `Active (${wStat.daysRemaining}d left)`}
                                      </span>
                                    )}
                                  </span>
                                </>
                              );
                            })()}
                            {(() => {
                              const sn = extractSerialNumber(t.notes);
                              if (!sn) return null;
                              return (
                                <>
                                  <span>•</span>
                                  <span className="text-cyan-700 dark:text-cyan-300 font-bold bg-cyan-50 dark:bg-cyan-500/10 px-1.5 py-0.5 rounded border border-cyan-200/80 dark:border-cyan-500/30">
                                    SN: {sn}
                                  </span>
                                </>
                              );
                            })()}
                          </div>

                          {/* Customer badge */}
                          {(t.customerName || t.customerPhone) && (
                            <div className="text-[9px] font-mono text-slate-700 dark:text-slate-300 bg-slate-100/80 dark:bg-[#090D16] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800 mt-2 inline-flex items-center gap-1.5">
                              <span className="text-teal-700 dark:text-teal-300 font-semibold">👤 {t.customerName || 'Valued Customer'}</span>
                              {t.customerPhone && (
                                <span className="text-slate-500 dark:text-slate-400">Phone: {t.customerPhone}</span>
                              )}
                            </div>
                          )}

                          {t.notes && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-1.5 flex items-center gap-1">
                              <FileText size={10} className="text-gray-600" />
                              <span className="italic line-clamp-1">"{t.notes}"</span>
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Pricing actions & delete */}
                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t border-slate-200 dark:border-slate-800 sm:border-t-0">
                        <div className="text-left sm:text-right">
                          <span className={`text-xs font-mono font-bold block ${
                            isClaim ? 'text-amber-700 dark:text-amber-400' : isSale ? 'text-teal-700 dark:text-teal-300' : 'text-slate-700 dark:text-slate-300'
                          }`}>
                            {isClaim ? 'FREE SWAP' : isSale ? `+${formatCurrency(t.quantity * t.unitPrice)}` : `-${formatCurrency(t.quantity * t.unitPrice)}`}
                          </span>
                          {!isClaim && (
                            <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono block">
                              @{formatCurrency(t.unitPrice)} unit rate
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {isSale && Boolean(warrantyBadge) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenSwapModal({
                                  ...t,
                                  warrantyMonths: resolvedWarrantyMonths || undefined,
                                  warrantyExpiry: resolvedWarrantyExpiry
                                })
                              }
                              className="px-2 py-1 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 rounded-lg text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold transition-all border border-amber-300 dark:border-amber-500/40 shrink-0 flex items-center gap-1 cursor-pointer"
                              title="1-tap ₹0 Warranty Replacement (deducts 1 good stock, logs 1 Defective / Supplier Claim)"
                            >
                              <RefreshCw size={11} />
                              <span>Warranty Replace</span>
                            </button>
                          )}
                          {isSale && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  printThermalReceipt(
                                    {
                                      invoiceId: t.id.toUpperCase(),
                                      date: t.date,
                                      customerName: t.customerName,
                                      customerPhone: t.customerPhone,
                                      paymentMode: t.paymentMode || 'Cash',
                                      notes: t.notes,
                                      totalAmount: t.quantity * t.unitPrice,
                                      items: [
                                        {
                                          name: t.productName,
                                          quantity: t.quantity,
                                          unitPrice: t.unitPrice,
                                          warrantyMonths: resolvedWarrantyMonths || undefined,
                                          warrantyExpiry: resolvedWarrantyExpiry
                                        }
                                      ]
                                    },
                                    '58mm',
                                    shopUpiId,
                                    resolvedShop
                                  )
                                }
                                className="px-2 py-1 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-lg text-[#8AB4FF] text-[10px] font-mono font-bold transition-all border border-blue-200 dark:border-blue-500/40 shrink-0 flex items-center gap-1 cursor-pointer"
                                title="Reprint 58mm Thermal Receipt"
                              >
                                <Printer size={11} />
                                <span>58mm</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  printThermalReceipt(
                                    {
                                      invoiceId: t.id.toUpperCase(),
                                      date: t.date,
                                      customerName: t.customerName,
                                      customerPhone: t.customerPhone,
                                      paymentMode: t.paymentMode || 'Cash',
                                      notes: t.notes,
                                      totalAmount: t.quantity * t.unitPrice,
                                      items: [
                                        {
                                          name: t.productName,
                                          quantity: t.quantity,
                                          unitPrice: t.unitPrice,
                                          warrantyMonths: resolvedWarrantyMonths || undefined,
                                          warrantyExpiry: resolvedWarrantyExpiry
                                        }
                                      ]
                                    },
                                    '80mm',
                                    shopUpiId,
                                    resolvedShop
                                  )
                                }
                                className="px-2 py-1 bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/25 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-[10px] font-mono font-bold transition-all border border-slate-200 dark:border-slate-800 shrink-0 cursor-pointer"
                                title="Reprint 80mm Thermal Receipt"
                              >
                                80mm
                              </button>
                            </>
                          )}
                          {isSale && (
                            <button
                              type="button"
                              onClick={() => {
                                const total = Math.round(t.quantity * t.unitPrice * 100) / 100;
                                const isCredit = t.paymentMode === 'Store Credit' || t.paymentMode === 'Pending';
                                setShareInvoiceReceipt({
                                  id: t.id,
                                  date: t.date,
                                  customerName: t.customerName || 'Walk-in Customer',
                                  customerPhone: t.customerPhone || '',
                                  productName: t.productName,
                                  quantity: t.quantity,
                                  unitPrice: t.unitPrice,
                                  totalPrice: total,
                                  paymentMode: t.paymentMode || 'Cash',
                                  paidAmount: isCredit ? 0 : total,
                                  balanceDue: isCredit ? total : 0,
                                  warrantyMonths: resolvedWarrantyMonths || undefined,
                                  warrantyExpiry: resolvedWarrantyExpiry,
                                  notes: t.notes,
                                  documentType: 'INVOICE'
                                });
                              }}
                              className="px-2 py-1 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 rounded-lg text-emerald-700 dark:text-emerald-400 text-[10px] font-mono font-bold transition-all border border-emerald-200 dark:border-emerald-500/35 shrink-0 cursor-pointer"
                              title="Share invoice on WhatsApp (Text or Branded PNG)"
                            >
                              WA
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={async () => {
                                const isFrpOrService =
                                  t.id.startsWith('tx_frp_') ||
                                  Boolean(t.frpRecordId) ||
                                  t.productId === 'repairing_frp_service' ||
                                  t.productId === 'repair_service';
                                const proceed = await confirmAction({
                                  title: isFrpOrService ? 'Delete Service Ledger Entry' : 'Delete Transaction',
                                  message: isFrpOrService
                                    ? `Permanently delete "${t.productName}" (${t.id.toUpperCase()}) from SQLite & Firebase Firestore, recalculate any linked Khata balance & Cash Galla total, and sync Khata to Google Sheets?`
                                    : `Permanently erase "${t.productName}" (${t.id.toUpperCase()}) from SQLite & Firebase Firestore, revert active stock quantities, and recalculate Cash Galla & Khata totals?`,
                                  confirmLabel: isFrpOrService ? 'Delete Entry' : 'Delete & Revert Stock',
                                  destructive: true
                                });
                                if (proceed) {
                                  deleteTransaction(t.id);
                                }
                              }}
                              className="p-1.5 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 rounded-lg text-rose-700 dark:text-rose-400 border border-rose-500/15 hover:border-rose-500/35 transition-all cursor-pointer shrink-0"
                              title="Delete ledger record & sync database"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================= VIEW 2: WARRANTY TRACKER & REGISTRY ======================= */}
      {activeSubTab === 'warranty' && (
        <div className="space-y-4">
          {/* WARRANTY BANNER METRICS */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
            <span className="block text-[10px] font-mono text-teal-700 dark:text-teal-300 uppercase tracking-wider mb-2.5">
              Live Warranty Database Registry Overview
            </span>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {/* Active */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-emerald-700 dark:text-emerald-400 text-[10px] font-mono uppercase font-bold flex items-center gap-1">
                  <ShieldCheck size={11} /> 🛡️ Active
                </div>
                <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono">{warrantyMetrics.activeCount}</p>
                <span className="text-[8px] text-slate-500 dark:text-slate-400 block">Covered securely</span>
              </div>

              {/* Ending Soon */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-amber-700 dark:text-amber-400 text-[10px] font-mono uppercase font-bold flex items-center gap-1">
                  <AlertTriangle size={11} className="animate-bounce" /> ⚠️ Ending Soon
                </div>
                <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono">{warrantyMetrics.endingSoonCount}</p>
                <span className="text-[8px] text-slate-500 dark:text-slate-400 block">Expirations &le; 15 days</span>
              </div>

              {/* Expired */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-rose-700 dark:text-rose-400 text-[10px] font-mono uppercase font-bold flex items-center gap-1">
                  <Clock size={11} /> ❌ Expired
                </div>
                <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono">{warrantyMetrics.expiredCount}</p>
                <span className="text-[8px] text-slate-500 dark:text-slate-400 block">Claims no longer free</span>
              </div>

              {/* Claims Swapped */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-blue-600 dark:text-blue-400 text-[10px] font-mono uppercase font-bold flex items-center gap-1">
                  <RefreshCw size={11} /> 🔄 Total Swapped
                </div>
                <p className="text-xl font-bold text-slate-900 dark:text-white mt-1 font-mono">{warrantyMetrics.swapsTotal}</p>
                <span className="text-[8px] text-slate-500 dark:text-slate-400 block">Defective pieces returned</span>
              </div>
            </div>
          </div>

          {/* SEARCH FILTERS */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
              <input
                type="text"
                placeholder="Search mobile number, serial number, client, or invoice ID..."
                value={warrantySearchQuery}
                onChange={(e) => setWarrantySearchQuery(e.target.value)}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              {warrantySearchQuery && (
                <button 
                  onClick={() => setWarrantySearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Status Filter Buttons */}
            <div className="flex rounded-xl bg-slate-100/80 dark:bg-[#090D16] p-0.5 border border-slate-200 dark:border-slate-800 shrink-0">
              {[
                { key: 'all', label: 'All Registries' },
                { key: 'active', label: '🛡️ Active' },
                { key: 'ending_soon', label: '⚠️ Alert (15d)' },
                { key: 'expired', label: '❌ Expired' }
              ].map((btn) => (
                <button
                  key={btn.key}
                  onClick={() => setWarrantyStatusFilter(btn.key as any)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                    warrantyStatusFilter === btn.key 
                      ? 'bg-teal-600 text-white' 
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* WARRANTY CARD REGISTRY */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-mono uppercase tracking-widest text-teal-700 dark:text-teal-300 font-bold">
                Registered Warranty Assets ({warrantyRegistryItems.length} listed)
              </span>
              <p className="text-[9px] text-slate-500 dark:text-slate-400 font-mono italic">Original warranty end date is preserved upon replacement</p>
            </div>

            {warrantyRegistryItems.length === 0 ? (
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-500 dark:text-slate-400 text-xs italic rounded-2xl">
                No active/expired warranty logs match the search query. Sell items with active warranty months first!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {warrantyRegistryItems.map(({ originalSale, daysRemaining, isExpired, isEndingSoon, claimsTimeline }) => {
                  return (
                    <div 
                      key={originalSale.id} 
                      className={`bg-white dark:bg-[#111827] border rounded-2xl p-4 flex flex-col justify-between gap-3.5 hover:border-slate-300 dark:hover:border-slate-600 transition-all ${
                        isExpired 
                          ? 'border-rose-500/10' 
                          : isEndingSoon 
                            ? 'border-amber-200 dark:border-amber-500/35 shadow-lg shadow-amber-500/5 animate-pulse' 
                            : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Card Header Status */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                        <div className="min-w-0">
                          <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest block">Original Bill ID</span>
                          <span className="text-xs font-mono font-bold text-slate-900 dark:text-white bg-slate-100/80 dark:bg-[#090D16] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                            {originalSale.id.toUpperCase()}
                          </span>
                        </div>

                        {/* Status Badges */}
                        <div className="text-right flex flex-col items-end gap-1">
                          {isExpired ? (
                            <span className="bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 text-[9px] font-bold font-mono px-2 py-0.5 rounded-full border border-rose-200 dark:border-rose-500/35">
                              ❌ WARRANTY EXPIRED
                            </span>
                          ) : isEndingSoon ? (
                            <span className="bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[9px] font-bold font-mono px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/35 flex items-center gap-1">
                              ⚠️ ENDING SOON ({daysRemaining} days)
                            </span>
                          ) : (
                            <span className="bg-emerald-50 dark:bg-emerald-500/15 text-teal-700 dark:text-teal-300 text-[9px] font-bold font-mono px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/35 flex items-center gap-1">
                              🛡️ ACTIVE COVERAGE
                            </span>
                          )}
                          <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
                            {isExpired 
                              ? `Expired since ${Math.abs(daysRemaining)} days` 
                              : `${daysRemaining} days remaining`}
                          </span>
                        </div>
                      </div>

                      {/* Card Body Details */}
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-mono tracking-wider">Product Asset</span>
                          <span className="font-bold text-slate-900 dark:text-white text-[13px]">{originalSale.productName}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-[10px]">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">Purchase Date:</span>
                            <span className="text-slate-700 dark:text-slate-300 font-bold">{new Date(originalSale.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">Coverage Ends:</span>
                            <span className={`font-bold ${isExpired ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{originalSale.warrantyExpiry}</span>
                          </div>
                        </div>

                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-mono tracking-wider mb-0.5">Registered Client Details</span>
                          <p className="text-slate-900 dark:text-white font-medium flex items-center gap-1 text-[11px]">
                            <span>👤 {originalSale.customerName || 'Walk-in Customer'}</span>
                            {originalSale.customerPhone && (
                              <span className="text-slate-500 dark:text-slate-400">({originalSale.customerPhone})</span>
                            )}
                          </p>
                          {extractSerialNumber(originalSale.notes) && (
                            <p className="text-[10px] font-mono text-cyan-700 dark:text-cyan-300 mt-1">
                              SN: {extractSerialNumber(originalSale.notes)}
                              {claimsTimeline.length > 0 ? ' (Replaced)' : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* claims replacements log history timeline */}
                      {claimsTimeline.length > 0 && (
                        <div className="bg-white dark:bg-[#111827] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                          <span className="block text-[8px] font-mono uppercase tracking-widest text-amber-700 dark:text-amber-400 font-bold">
                            🔄 Replacement History
                          </span>
                          <div className="space-y-1.5 max-h-24 overflow-y-auto">
                            {claimsTimeline.map((claim) => (
                              <div key={claim.id} className="text-[9.5px] font-mono text-slate-700 dark:text-slate-300 flex items-start justify-between gap-2 border-b border-gray-800/50 pb-1 last:border-b-0 last:pb-0">
                                <div className="min-w-0">
                                  <span className="text-teal-700 dark:text-teal-300">Claimed: {new Date(claim.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                                  <p className="text-slate-500 dark:text-slate-400 line-clamp-1 truncate text-[9px] italic">"{claim.notes}"</p>
                                </div>
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await confirmAction({
                                        title: 'Delete Warranty Claim',
                                        message: 'Delete this warranty claim record and restore active inventory?',
                                        confirmLabel: 'Delete Claim',
                                        destructive: true
                                      });
                                      if (ok) {
                                        deleteTransaction(claim.id);
                                      }
                                    }}
                                    className="text-slate-500 dark:text-slate-400 hover:text-red-400 transition-colors shrink-0 p-0.5"
                                    title="Delete Replacement Claim"
                                  >
                                    <Trash2 size={10} />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Card Action footer */}
                      <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        {/* Process Free replacement claim swap */}
                        <button
                          type="button"
                          onClick={() => handleOpenSwapModal(originalSale)}
                          disabled={isExpired}
                          className={`flex-1 py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                            isExpired 
                              ? 'bg-gray-800/40 text-gray-600 border border-transparent cursor-not-allowed'
                              : 'bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/35 active:scale-95'
                          }`}
                        >
                          <RefreshCw size={11} />
                          Issue Replacement Swap
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Delete Sale Invoice',
                                message: 'Permanently delete this original sale invoice and restore its corresponding inventory count?',
                                confirmLabel: 'Delete Invoice',
                                destructive: true
                              });
                              if (ok) {
                                deleteTransaction(originalSale.id);
                              }
                            }}
                            className="p-2 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-500/15 hover:border-rose-500/30 rounded-xl text-rose-700 dark:text-rose-400 transition-colors"
                            title="Delete Original Sale Invoice & Void Warranty"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================= MODAL: ISSUE NEW WARRANTY REPLACEMENT SWAP ======================= */}
      {showSwapModal && swapOriginalTx && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111827] border border-[#2B344D] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setShowSwapModal(false)}
              className="absolute right-4 top-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <RefreshCw className="text-emerald-700 dark:text-emerald-400" size={18} />
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Issue Complimentary Replacement Swap</h3>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Shivaji Mobile Warranty Claim Panel</p>
              </div>
            </div>

            <form onSubmit={handleProcessSwap} className="space-y-4">
              {/* Product Original details */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-mono">Product for Swap:</span>
                  <span className="text-slate-900 dark:text-white font-bold">{swapOriginalTx.productName}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] font-mono pt-1">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Original Invoice ID:</span>
                    <span className="text-teal-700 dark:text-teal-300 font-semibold">{swapOriginalTx.id.toUpperCase()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Warranty Period ends:</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold">{swapOriginalTx.warrantyExpiry}</span>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-gray-800/60">
                  <span className="text-slate-500 dark:text-slate-400 block text-[9px] uppercase font-mono">Customer Registered:</span>
                  <p className="text-slate-700 dark:text-slate-300 font-medium font-sans">
                    👤 {swapOriginalTx.customerName || 'Valued Customer'} {swapOriginalTx.customerPhone ? `(${swapOriginalTx.customerPhone})` : ''}
                  </p>
                </div>
              </div>

              {/* Input: Return Reason */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Reason for Defect / Return
                </label>
                <textarea
                  required
                  placeholder="e.g., Device stopped charging, screen flickering, charging wire loose..."
                  value={swapReason}
                  onChange={(e) => setSwapReason(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400 h-18 resize-none font-sans"
                />
              </div>

              {/* Input: Replacement Serial / IMEI No */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  New Replacement Serial / IMEI No (Optional)
                </label>
                {extractSerialNumber(swapOriginalTx.notes) && (
                  <p className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                    Old SN: {extractSerialNumber(swapOriginalTx.notes)} will be marked as Replaced
                  </p>
                )}
                <input
                  type="text"
                  placeholder="Enter replacement piece Serial / IMEI / Batch No..."
                  value={swapNewSerial}
                  onChange={(e) => setSwapNewSerial(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400 font-mono"
                />
              </div>

              {/* Policy alert note */}
              <div className="bg-[#10B981]/5 border border-emerald-200 dark:border-emerald-500/35 rounded-xl p-3 flex items-start gap-2.5 text-[10px] text-slate-700 dark:text-slate-300">
                <ShieldCheck size={16} className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="leading-snug">
                  <strong>Standard Warranty Protocol:</strong> This swap decreases active stock of this product by 1, and adds 1 defective item in logs. The customer's original warranty date remains preserved and active.
                </p>
              </div>

              {/* Form buttons */}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowSwapModal(false)}
                  className="flex-1 bg-slate-100 dark:bg-slate-800 hover:bg-gray-800 border border-slate-200 dark:border-slate-800 text-white py-2.5 rounded-xl text-xs font-bold transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-gradient-to-r from-emerald-500 to-[#14B8A6] text-[#0F1117] py-2.5 rounded-xl text-xs font-bold hover:opacity-90 transition-all active:scale-95"
                >
                  Process Swap Free
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: REPLACEMENT SWAP RECEIPT ======================= */}
      {showSwapReceiptModal && swapReceiptDetails && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111827] border border-[#2B344D] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setShowSwapReceiptModal(false)}
              className="absolute right-4 top-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <X size={18} />
            </button>

            <div className="text-center space-y-1">
              <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-500/15 rounded-full flex items-center justify-center mx-auto text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 size={24} />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Replacement Swap Processed</h3>
              <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono font-bold">SWAP COMPLETED FREE OF COST</p>
            </div>

            {/* Custom receipt card template */}
            <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-[10px] text-slate-700 dark:text-slate-300 space-y-3 max-h-56 overflow-y-auto">
              <div className="text-center border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white block uppercase">{resolvedShop.shopName}</span>
                {(resolvedShop.address || resolvedShop.tagline) && (
                  <span className="text-[8px] text-slate-500 dark:text-slate-400 block">{resolvedShop.address || resolvedShop.tagline}</span>
                )}
              </div>
              
              <div className="space-y-1">
                <p><strong>Claim ID:</strong> {swapReceiptDetails.id}</p>
                <p><strong>Original Invoice ID:</strong> {swapReceiptDetails.originalBillId}</p>
                <p><strong>Customer:</strong> {swapReceiptDetails.customerName}</p>
                {swapReceiptDetails.customerPhone && <p><strong>Phone:</strong> {swapReceiptDetails.customerPhone}</p>}
                <p><strong>Date:</strong> {swapReceiptDetails.date}</p>
              </div>

              <div className="border-t border-b border-slate-200 dark:border-slate-800 py-1.5 font-bold text-slate-900 dark:text-white">
                <p>Product: {swapReceiptDetails.productName}</p>
                <p className="text-amber-700 dark:text-amber-400 text-[9px] mt-0.5">Return Cause: "{swapReceiptDetails.reason}"</p>
              </div>

              <div className="text-right font-bold text-emerald-700 dark:text-emerald-400 text-[11px]">
                Replacement Swap Charges: ₹0 (FREE)
              </div>

              <div className="bg-[#EFF6FF]/5 border border-blue-200 dark:border-blue-500/35 p-2 rounded-lg text-blue-700 dark:text-blue-300 text-[9px] leading-tight">
                ℹ️ Original purchase warranty remains intact and fully applicable till {swapReceiptDetails.originalExpiry}.
              </div>
            </div>

            {/* Receipt Actions */}
            <div className="grid grid-cols-2 gap-3">
              {/* WhatsApp share */}
              {swapReceiptDetails.customerPhone ? (
                <button
                  type="button"
                  onClick={() => {
                    const cleanDigits = (swapReceiptDetails.customerPhone || '').replace(/\D/g, '');
                    const formattedPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                    openSafeUrl(`https://wa.me/${formattedPhone}?text=${encodeURIComponent(swapReceiptText)}`);
                  }}
                  className="bg-[#25D366] hover:bg-[#20ba5a] text-white py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-[#25D366]/10"
                >
                  <Smartphone size={14} />
                  Send WhatsApp
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    openSafeUrl(`https://wa.me/?text=${encodeURIComponent(swapReceiptText)}`);
                  }}
                  className="bg-slate-100/80 dark:bg-[#090D16] hover:bg-gray-800 border border-slate-200 dark:border-slate-800 text-emerald-400 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                >
                  <Smartphone size={14} />
                  Share WhatsApp
                </button>
              )}

              {/* Print Receipt */}
              <button
                type="button"
                onClick={() => handlePrintSwapReceipt(swapReceiptDetails)}
                className="bg-[#2DD4BF] hover:bg-[#14B8A6] text-[#0F1117] py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all"
              >
                <Printer size={14} />
                Print Swap Slip
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSwapReceiptModal(false)}
              className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-gray-800 text-white py-2.5 rounded-xl text-xs font-bold transition-all"
            >
              Done / Close
            </button>
          </div>
        </div>
      )}

      <DigitalReceiptModal
        receipt={shareInvoiceReceipt}
        shopProfile={resolvedShop}
        brandingSettings={brandingSettings}
        shopUpiId={shopUpiId}
        captureId="shivaji-receipt-card"
        onClose={() => setShareInvoiceReceipt(null)}
      />
    </div>
  );
};
