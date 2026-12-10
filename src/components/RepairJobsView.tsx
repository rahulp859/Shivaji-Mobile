import React, { useState, useMemo } from 'react';
import {
  RepairJob,
  RepairJobStatus,
  Transaction,
  ShopProfile,
  MOBILE_BRANDS,
  REPAIR_COMMON_FAULTS,
  REPAIR_ACCESSORIES_LIST
} from '../types';
import {
  Wrench,
  Plus,
  Search,
  Printer,
  MessageCircle,
  CheckCircle2,
  Clock,
  Edit3,
  Trash2,
  X,
  ScanBarcode,
  Copy,
  Check,
  Smartphone,
  IndianRupee,
  Calendar,
  ExternalLink,
  AlertCircle,
  Tag
} from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { printThermalJobSlip, printThermalReceipt, ThermalPaperWidth } from '../utils/thermalPrint';
import {
  SaleReceiptTextPayload,
  ReceiptLanguage,
  buildRepairStatusWhatsAppMessage
} from '../utils/whatsappReceipt';
import { DigitalReceiptModal, extractTenDigitPhone } from './DigitalReceiptModal';

interface RepairJobsViewProps {
  isAdmin: boolean;
  activeUserName: string;
  repairJobs: RepairJob[];
  shopUpiId: string;
  shopProfile?: ShopProfile;
  onAddRepairJob: (job: Omit<RepairJob, 'id' | 'jobToken' | 'createdAt' | 'updatedAt'>) => RepairJob;
  onUpdateRepairJob: (id: string, updates: Partial<RepairJob>) => void;
  onDeleteRepairJob: (id: string) => void;
  onAddTransaction: (tx: Omit<Transaction, 'id'> & { date?: string; skipProductQuantityUpdate?: boolean }) => Transaction;
  onRecordCreditSaleToKhata: (params: {
    customerName: string;
    customerPhone?: string;
    amount: number;
    description: string;
    referenceTxId?: string;
    recordedBy?: string;
    paidNow?: number;
    paidNowMode?: 'Cash' | 'UPI' | 'Bank Transfer' | 'Card' | 'Adjustment';
  }) => void;
}

const STATUS_BADGE_MAP: Record<RepairJobStatus, string> = {
  Pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'In Progress': 'bg-[#5B8DEF]/15 text-[#8AB4FF] border-[#5B8DEF]/30',
  'Waiting Parts': 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  Ready: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Delivered: 'bg-[#2DD4BF]/15 text-[#2DD4BF] border-[#2DD4BF]/30',
  Cancelled: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
};

const ALL_STATUSES: RepairJobStatus[] = [
  'Pending',
  'In Progress',
  'Waiting Parts',
  'Ready',
  'Delivered',
  'Cancelled'
];

function getTodayDateInputValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSameLocalDay(isoDate?: string): boolean {
  if (!isoDate) return false;
  const d = new Date(isoDate);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function sanitizePhoneForWa(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits;
}

export const RepairJobsView: React.FC<RepairJobsViewProps> = ({
  isAdmin,
  activeUserName,
  repairJobs,
  shopUpiId,
  shopProfile,
  onAddRepairJob,
  onUpdateRepairJob,
  onDeleteRepairJob,
  onAddTransaction,
  onRecordCreditSaleToKhata
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'ready' | 'delivered' | 'cancelled'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Job Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<RepairJob | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceBrand, setDeviceBrand] = useState('Samsung');
  const [deviceModel, setDeviceModel] = useState('');
  const [imeiOrSerial, setImeiOrSerial] = useState('');
  const [passcodeNote, setPasscodeNote] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [accessoriesReceived, setAccessoriesReceived] = useState<string[]>(['SIM Tray']);
  const [estimatedCost, setEstimatedCost] = useState('');
  const [advancePaid, setAdvancePaid] = useState('');
  const [advanceMode, setAdvanceMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('Cash');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(getTodayDateInputValue());
  const [technicianName, setTechnicianName] = useState(activeUserName || '');
  const [technicianNotes, setTechnicianNotes] = useState('');
  const [jobStatus, setJobStatus] = useState<RepairJobStatus>('Pending');
  const [formError, setFormError] = useState('');

  // Barcode Scanner for IMEI/Serial inside Job Form
  const [isImeiScannerOpen, setIsImeiScannerOpen] = useState(false);

  // Deliver & Bill Modal State
  const [deliverJob, setDeliverJob] = useState<RepairJob | null>(null);
  const [deliverFinalCost, setDeliverFinalCost] = useState('');
  const [deliverPaymentMode, setDeliverPaymentMode] = useState<
    'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Partial + Udhaar' | 'Store Credit'
  >('Cash');
  const [deliverPartialPaid, setDeliverPartialPaid] = useState('');
  const [deliverPartialMode, setDeliverPartialMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('Cash');
  const [deliverNotes, setDeliverNotes] = useState('');
  const [deliverSendWhatsApp, setDeliverSendWhatsApp] = useState<boolean>(false);
  const [deliverPhone, setDeliverPhone] = useState<string>('');
  const [printAfterDeliver, setPrintAfterDeliver] = useState(false);
  const [deliverPaperWidth, setDeliverPaperWidth] = useState<ThermalPaperWidth>('58mm');
  const [deliverReceipt, setDeliverReceipt] = useState<SaleReceiptTextPayload | null>(null);

  // WhatsApp Ready Alert Modal State
  const [waJob, setWaJob] = useState<RepairJob | null>(null);
  const [waMessage, setWaMessage] = useState('');
  const [waCopied, setWaCopied] = useState(false);
  const [waLang, setWaLang] = useState<ReceiptLanguage>(() => {
    try {
      return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  // Print Slip Modal State
  const [printSlipJob, setPrintSlipJob] = useState<RepairJob | null>(null);

  const showBanner = (type: 'success' | 'error', text: string) => {
    setBannerMessage({ type, text });
    window.setTimeout(() => setBannerMessage(null), 4000);
  };

  // KPIs
  const stats = useMemo(() => {
    let activeCount = 0;
    let readyCount = 0;
    let deliveredTodayCount = 0;
    let deliveredTodayAmount = 0;
    let pendingBalanceTotal = 0;

    repairJobs.forEach((j) => {
      if (j.status === 'Pending' || j.status === 'In Progress' || j.status === 'Waiting Parts') {
        activeCount += 1;
      }
      if (j.status === 'Ready') {
        readyCount += 1;
      }
      if (j.status === 'Delivered' && isSameLocalDay(j.deliveredAt || j.updatedAt)) {
        deliveredTodayCount += 1;
        deliveredTodayAmount += Number(j.finalCost || j.estimatedCost || 0);
      }
      if (j.status !== 'Delivered' && j.status !== 'Cancelled') {
        const bill = Number(j.finalCost > 0 ? j.finalCost : j.estimatedCost) || 0;
        const adv = Number(j.advancePaid) || 0;
        pendingBalanceTotal += Math.max(0, bill - adv);
      }
    });

    return {
      activeCount,
      readyCount,
      deliveredTodayCount,
      deliveredTodayAmount: Math.round(deliveredTodayAmount),
      pendingBalanceTotal: Math.round(pendingBalanceTotal)
    };
  }, [repairJobs]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return repairJobs.filter((job) => {
      if (statusFilter === 'active') {
        if (!['Pending', 'In Progress', 'Waiting Parts'].includes(job.status)) return false;
      } else if (statusFilter === 'ready') {
        if (job.status !== 'Ready') return false;
      } else if (statusFilter === 'delivered') {
        if (job.status !== 'Delivered') return false;
      } else if (statusFilter === 'cancelled') {
        if (job.status !== 'Cancelled') return false;
      }

      if (!q) return true;
      return (
        job.jobToken.toLowerCase().includes(q) ||
        job.customerName.toLowerCase().includes(q) ||
        (job.customerPhone || '').toLowerCase().includes(q) ||
        job.deviceBrand.toLowerCase().includes(q) ||
        job.deviceModel.toLowerCase().includes(q) ||
        job.problemDescription.toLowerCase().includes(q) ||
        (job.imeiOrSerial || '').toLowerCase().includes(q)
      );
    });
  }, [repairJobs, searchQuery, statusFilter]);

  const openCreateModal = () => {
    setEditingJob(null);
    setCustomerName('');
    setCustomerPhone('');
    setDeviceBrand('Samsung');
    setDeviceModel('');
    setImeiOrSerial('');
    setPasscodeNote('');
    setProblemDescription('');
    setAccessoriesReceived(['SIM Tray']);
    setEstimatedCost('');
    setAdvancePaid('');
    setAdvanceMode('Cash');
    setExpectedDeliveryDate(getTodayDateInputValue());
    setTechnicianName(activeUserName || '');
    setTechnicianNotes('');
    setJobStatus('Pending');
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (job: RepairJob) => {
    setEditingJob(job);
    setCustomerName(job.customerName);
    setCustomerPhone(job.customerPhone || '');
    setDeviceBrand(job.deviceBrand || 'Samsung');
    setDeviceModel(job.deviceModel || '');
    setImeiOrSerial(job.imeiOrSerial || '');
    setPasscodeNote(job.passcodeNote || '');
    setProblemDescription(job.problemDescription || '');
    setAccessoriesReceived(job.accessoriesReceived || []);
    setEstimatedCost(String(job.estimatedCost || ''));
    setAdvancePaid(String(job.advancePaid || ''));
    setAdvanceMode(job.advanceMode || 'Cash');
    setExpectedDeliveryDate(job.expectedDeliveryDate || getTodayDateInputValue());
    setTechnicianName(job.technicianName || '');
    setTechnicianNotes(job.technicianNotes || '');
    setJobStatus(job.status);
    setFormError('');
    setIsFormOpen(true);
  };

  const toggleAccessory = (acc: string) => {
    setAccessoriesReceived((prev) =>
      prev.includes(acc) ? prev.filter((item) => item !== acc) : [...prev, acc]
    );
  };

  const appendFaultChip = (fault: string) => {
    setProblemDescription((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return fault;
      if (trimmed.toLowerCase().includes(fault.toLowerCase())) return prev;
      return `${trimmed}, ${fault}`;
    });
  };

  const handleSaveJob = (printAfterSave: boolean = false) => {
    if (!customerName.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    if (!deviceModel.trim()) {
      setFormError('Mobile model name is required.');
      return;
    }
    if (!problemDescription.trim()) {
      setFormError('Fault / problem description is required.');
      return;
    }

    const estNum = Math.max(0, Number(estimatedCost) || 0);
    const advNum = Math.max(0, Number(advancePaid) || 0);

    if (editingJob) {
      onUpdateRepairJob(editingJob.id, {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deviceBrand: deviceBrand.trim(),
        deviceModel: deviceModel.trim(),
        imeiOrSerial: imeiOrSerial.trim(),
        passcodeNote: passcodeNote.trim(),
        problemDescription: problemDescription.trim(),
        accessoriesReceived,
        estimatedCost: estNum,
        advancePaid: advNum,
        advanceMode,
        finalCost: editingJob.finalCost > 0 ? editingJob.finalCost : estNum,
        status: jobStatus,
        technicianName: technicianName.trim(),
        technicianNotes: technicianNotes.trim(),
        expectedDeliveryDate
      });
      setIsFormOpen(false);
      showBanner('success', `Job ${editingJob.jobToken} updated.`);
      if (printAfterSave) {
        printThermalJobSlip(
          {
            ...editingJob,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            deviceBrand: deviceBrand.trim(),
            deviceModel: deviceModel.trim(),
            imeiOrSerial: imeiOrSerial.trim(),
            passcodeNote: passcodeNote.trim(),
            problemDescription: problemDescription.trim(),
            accessoriesReceived,
            estimatedCost: estNum,
            advancePaid: advNum,
            expectedDeliveryDate,
            status: jobStatus
          },
          '58mm',
          'customer',
          shopProfile
        );
      }
    } else {
      const created = onAddRepairJob({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deviceBrand: deviceBrand.trim(),
        deviceModel: deviceModel.trim(),
        imeiOrSerial: imeiOrSerial.trim(),
        passcodeNote: passcodeNote.trim(),
        problemDescription: problemDescription.trim(),
        accessoriesReceived,
        estimatedCost: estNum,
        advancePaid: advNum,
        advanceMode,
        finalCost: estNum,
        status: 'Pending',
        technicianName: technicianName.trim(),
        technicianNotes: technicianNotes.trim(),
        expectedDeliveryDate
      });
      setIsFormOpen(false);
      showBanner('success', `Job Card ${created.jobToken} created for ${created.customerName}.`);
      if (printAfterSave) {
        printThermalJobSlip(created, '58mm', 'customer', shopProfile);
      }
    }
  };

  const openDeliverModal = (job: RepairJob) => {
    setDeliverJob(job);
    const defaultFinal = job.finalCost > 0 ? job.finalCost : job.estimatedCost;
    setDeliverFinalCost(String(defaultFinal || ''));
    setDeliverPaymentMode('Cash');
    setDeliverPartialPaid('');
    setDeliverPartialMode('Cash');
    setDeliverNotes(job.technicianNotes || '');
    const savedPhone = extractTenDigitPhone(job.customerPhone);
    setDeliverPhone(savedPhone);
    setDeliverSendWhatsApp(Boolean(savedPhone));
    setPrintAfterDeliver(!savedPhone);
    setDeliverPaperWidth('58mm');
  };

  const handleConfirmDelivery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliverJob) return;

    const cleanPhone = deliverPhone.replace(/\D/g, '').slice(0, 12);
    if (deliverSendWhatsApp && cleanPhone.length < 10) {
      showBanner('error', 'WhatsApp receipt ke liye 10-digit customer mobile number dalein.');
      return;
    }

    const finalPhone = cleanPhone || deliverJob.customerPhone || '';
    const finalAmount = Math.max(0, Number(deliverFinalCost) || 0);
    const advPaid = Math.max(0, Number(deliverJob.advancePaid) || 0);
    const netDueAtDelivery = Math.max(0, finalAmount - advPaid);
    const now = new Date();
    const nowIso = now.toISOString();
    const formattedDate = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    const isPartialMode = deliverPaymentMode === 'Partial + Udhaar';
    const isFullCreditMode = deliverPaymentMode === 'Store Credit';

    const paidNowAtDelivery = isPartialMode
      ? Math.min(netDueAtDelivery, Math.max(0, Number(deliverPartialPaid) || 0))
      : isFullCreditMode
      ? 0
      : netDueAtDelivery;

    const udhaarBaaki = Math.max(0, Math.round((netDueAtDelivery - paidNowAtDelivery) * 100) / 100);
    const totalPaidOverall = Math.min(finalAmount, advPaid + paidNowAtDelivery);

    const effectiveTxMode =
      udhaarBaaki > 0
        ? 'Store Credit'
        : isPartialMode
        ? deliverPartialMode
        : deliverPaymentMode;

    const displayPaymentLabel =
      udhaarBaaki > 0 && totalPaidOverall > 0
        ? `Partial (${isPartialMode ? deliverPartialMode : deliverJob.advanceMode || 'Cash'} + Udhaar)`
        : effectiveTxMode;

    const noteParts = [
      `Job ${deliverJob.jobToken}`,
      deliverJob.problemDescription.slice(0, 60),
      advPaid > 0 ? `Advance ₹${advPaid} (${deliverJob.advanceMode || 'Cash'})` : '',
      udhaarBaaki > 0 && paidNowAtDelivery > 0
        ? `Jama ₹${paidNowAtDelivery} (${deliverPartialMode}) | Udhaar Baaki ₹${udhaarBaaki}`
        : udhaarBaaki > 0
        ? `Udhaar Baaki ₹${udhaarBaaki}`
        : '',
      deliverNotes.trim()
    ].filter(Boolean);

    const tx = onAddTransaction({
      type: 'sale',
      productId: 'repair_service',
      productName: `${deliverJob.jobToken} · ${deliverJob.deviceBrand} ${deliverJob.deviceModel} Repair`,
      categoryKey: 'repairing',
      quantity: 1,
      unitPrice: finalAmount,
      date: nowIso,
      paymentMode: effectiveTxMode,
      customerName: deliverJob.customerName,
      customerPhone: finalPhone,
      notes: noteParts.join(' | ').slice(0, 480),
      skipProductQuantityUpdate: true
    });

    if (udhaarBaaki > 0 && netDueAtDelivery > 0) {
      onRecordCreditSaleToKhata({
        customerName: deliverJob.customerName,
        customerPhone: finalPhone,
        amount: netDueAtDelivery,
        paidNow: paidNowAtDelivery,
        paidNowMode: deliverPartialMode,
        description: `Repair ${deliverJob.jobToken}: ${deliverJob.deviceBrand} ${deliverJob.deviceModel}`,
        referenceTxId: tx.id,
        recordedBy: activeUserName
      });
    }

    onUpdateRepairJob(deliverJob.id, {
      status: 'Delivered',
      finalCost: finalAmount,
      customerPhone: finalPhone,
      technicianNotes: deliverNotes.trim(),
      deliveredAt: nowIso,
      billedTransactionId: tx.id
    });

    const serviceTitle = `${deliverJob.deviceBrand} ${deliverJob.deviceModel} — ${deliverJob.problemDescription}`;
    const receiptNoteParts = [
      advPaid > 0 ? `Advance Paid: ₹${advPaid.toLocaleString('en-IN')} (${deliverJob.advanceMode || 'Cash'})` : '',
      deliverNotes.trim()
    ].filter(Boolean);
    const receiptNote = receiptNoteParts.join(' • ') || undefined;

    if (printAfterDeliver) {
      printThermalReceipt(
        {
          invoiceId: deliverJob.jobToken,
          date: nowIso,
          customerName: deliverJob.customerName,
          customerPhone: finalPhone,
          paymentMode: displayPaymentLabel,
          notes: receiptNote,
          totalAmount: finalAmount,
          paidAmount: totalPaidOverall,
          paidMode: isPartialMode ? deliverPartialMode : effectiveTxMode,
          balanceDue: udhaarBaaki,
          items: [
            {
              name: serviceTitle,
              quantity: 1,
              unitPrice: finalAmount
            }
          ]
        },
        deliverPaperWidth,
        shopUpiId,
        shopProfile
      );
    }

    const doneToken = deliverJob.jobToken;
    const receiptPayload: SaleReceiptTextPayload = {
      id: deliverJob.jobToken,
      productName: serviceTitle,
      quantity: 1,
      unitPrice: finalAmount,
      totalPrice: finalAmount,
      paymentMode: displayPaymentLabel,
      paidAmount: totalPaidOverall,
      paidMode: isPartialMode ? deliverPartialMode : effectiveTxMode,
      balanceDue: udhaarBaaki,
      customerName: deliverJob.customerName || 'Valued Customer',
      customerPhone: finalPhone,
      date: formattedDate,
      notes: receiptNote,
      items: [
        {
          productName: serviceTitle,
          quantity: 1,
          unitPrice: finalAmount,
          totalPrice: finalAmount
        }
      ]
    };

    setDeliverJob(null);

    if (deliverSendWhatsApp) {
      setDeliverReceipt(receiptPayload);
    } else {
      showBanner(
        'success',
        udhaarBaaki > 0 && paidNowAtDelivery > 0
          ? `${doneToken} delivered! ₹${paidNowAtDelivery.toLocaleString('en-IN')} Jama (${deliverPartialMode}) & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata Book me add hua.`
          : udhaarBaaki > 0
          ? `${doneToken} delivered & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata Book me add hua.`
          : `${doneToken} marked Delivered & billed ₹${finalAmount.toLocaleString('en-IN')} to POS Ledger.`
      );
    }
  };

  const openWhatsAppModal = (job: RepairJob) => {
    let activeLang: ReceiptLanguage = waLang;
    try {
      activeLang = localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
      setWaLang(activeLang);
    } catch {
      // ignore
    }
    setWaJob(job);
    setWaMessage(buildRepairStatusWhatsAppMessage(job, shopProfile, shopUpiId, activeLang));
    setWaCopied(false);
  };

  const handleWaLangSwitch = (lang: ReceiptLanguage) => {
    setWaLang(lang);
    try {
      localStorage.setItem('shivaji_receipt_lang', lang);
    } catch {
      // ignore
    }
    if (waJob) {
      setWaMessage(buildRepairStatusWhatsAppMessage(waJob, shopProfile, shopUpiId, lang));
    }
  };

  const handleCopyWaMessage = async () => {
    try {
      await navigator.clipboard.writeText(waMessage);
      setWaCopied(true);
      window.setTimeout(() => setWaCopied(false), 2000);
    } catch {
      // Clipboard denied
    }
  };

  const deliverFinalNum = Math.max(0, Number(deliverFinalCost) || 0);
  const deliverAdvNum = Math.max(0, Number(deliverJob?.advancePaid) || 0);
  const deliverBalanceNum = Math.max(0, deliverFinalNum - deliverAdvNum);
  const deliverPaidNowNum =
    deliverPaymentMode === 'Partial + Udhaar'
      ? Math.min(deliverBalanceNum, Math.max(0, Number(deliverPartialPaid) || 0))
      : deliverPaymentMode === 'Store Credit'
      ? 0
      : deliverBalanceNum;
  const deliverUdhaarNum = Math.max(0, Math.round((deliverBalanceNum - deliverPaidNowNum) * 100) / 100);

  return (
    <div className="space-y-4">
      {/* Inline Status Banner */}
      {bannerMessage && (
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            bannerMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMessage.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{bannerMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
            <span>Active Workshop Jobs</span>
            <Wrench size={15} style={{ color: 'var(--theme-accent)' }} />
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{stats.activeCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Pending / In Progress / Parts</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
            <span>Ready for Pickup</span>
            <CheckCircle2 size={15} style={{ color: 'var(--theme-positive)' }} />
          </div>
          <div className="font-mono text-2xl font-bold tabular-nums" style={{ color: 'var(--theme-positive)' }}>{stats.readyCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Call / WhatsApp customer</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
            <span>Delivered Today</span>
            <IndianRupee size={15} style={{ color: 'var(--theme-positive)' }} />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums" style={{ color: 'var(--theme-positive)' }}>
              {stats.deliveredTodayCount}
            </span>
            <span className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
              ₹{stats.deliveredTodayAmount.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Billed into POS Ledger</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
            <span>Pending Balance Due</span>
            <Clock size={15} style={{ color: 'var(--theme-negative)' }} />
          </div>
          <div className="font-mono text-2xl font-bold tabular-nums" style={{ color: 'var(--theme-negative)' }}>
            ₹{stats.pendingBalanceTotal.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Collectible on delivery</div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Token, Customer, Phone, Model, IMEI..."
              className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-full pl-9 pr-4 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
            />
          </div>

          {/* Rounded-Full Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'active', label: 'Pending' },
                { id: 'ready', label: 'Ready' },
                { id: 'delivered', label: 'Delivered' },
                { id: 'cancelled', label: 'Cancelled' }
              ] as const
            ).map((tab) => {
              const isSelected = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap border ${
                    isSelected
                      ? 'theme-accent-btn border-transparent shadow-sm font-bold'
                      : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="theme-accent-btn flex items-center justify-center gap-1.5 px-4 py-2 rounded-full font-bold text-xs transition-all cursor-pointer shrink-0 shadow-sm active:scale-[0.98]"
        >
          <Plus size={15} strokeWidth={2.5} />
          <span>New Job Card</span>
        </button>
      </div>

      {/* Jobs List */}
      {filteredJobs.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-xl bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 flex items-center justify-center mx-auto text-slate-500 dark:text-slate-400">
            <Wrench size={20} />
          </div>
          <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">No Repair Job Cards Found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {repairJobs.length === 0
              ? 'Create your first repair job card to generate a JOB-1001 token, print 58mm customer slips, and send WhatsApp ready alerts.'
              : 'No jobs match your current filter or search query.'}
          </p>
          {repairJobs.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white font-bold text-xs cursor-pointer mt-1"
            >
              <Plus size={14} />
              <span>Create First Job Card</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredJobs.map((job) => {
            const billAmt = Math.round(Number(job.finalCost > 0 ? job.finalCost : job.estimatedCost) || 0);
            const advAmt = Math.round(Number(job.advancePaid) || 0);
            const balAmt = Math.max(0, billAmt - advAmt);
            const isClosed = job.status === 'Delivered' || job.status === 'Cancelled';

            return (
              <div
                key={job.id}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2e364a] rounded-xl p-3.5 transition-colors"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  {/* Left: Token, Status, Customer, Device & Fault */}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 px-2 py-0.5 rounded-md">
                        {job.jobToken}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          STATUS_BADGE_MAP[job.status]
                        }`}
                      >
                        {job.status}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{job.customerName}</span>
                      {job.customerPhone && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{job.customerPhone}</span>
                      )}
                      {job.expectedDeliveryDate && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <Calendar size={11} className="text-slate-500 dark:text-slate-400" />
                          Due {formatShortDate(job.expectedDeliveryDate)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#8AB4FF]">
                        <Smartphone size={13} />
                        {job.deviceBrand} {job.deviceModel}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 truncate max-w-xl">{job.problemDescription}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {job.imeiOrSerial && <span className="font-mono">IMEI/SN: {job.imeiOrSerial}</span>}
                      {job.accessoriesReceived && job.accessoriesReceived.length > 0 && (
                        <span>Acc: {job.accessoriesReceived.join(', ')}</span>
                      )}
                      {job.technicianName && <span>Tech: {job.technicianName}</span>}
                      <span>In: {formatShortDate(job.createdAt)}</span>
                    </div>
                  </div>

                  {/* Middle: Pricing summary */}
                  <div className="flex items-center gap-4 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 shrink-0 self-start lg:self-auto">
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {job.status === 'Delivered' ? 'Final Bill' : 'Estimate'}
                      </div>
                      <div className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                        ₹{billAmt.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="h-6 w-px bg-slate-100 dark:bg-slate-800" />
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Advance</div>
                      <div className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        ₹{advAmt.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="h-6 w-px bg-slate-100 dark:bg-slate-800" />
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Balance</div>
                      <div
                        className={`font-mono text-xs font-bold tabular-nums ${
                          job.status === 'Delivered'
                            ? 'text-teal-700 dark:text-teal-300'
                            : balAmt > 0
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {job.status === 'Delivered' ? 'Billed' : `₹${balAmt.toLocaleString('en-IN')}`}
                      </div>
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {job.status === 'Pending' && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateRepairJob(job.id, { status: 'In Progress' });
                          showBanner('success', `${job.jobToken} moved to In Progress.`);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Start
                      </button>
                    )}

                    {(job.status === 'In Progress' || job.status === 'Waiting Parts') && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateRepairJob(job.id, { status: 'Ready' });
                          showBanner('success', `${job.jobToken} marked Ready for pickup!`);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Mark Ready
                      </button>
                    )}

                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() => openDeliverModal(job)}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        Deliver &amp; Bill
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openWhatsAppModal(job)}
                      title="WhatsApp Ready / Status Alert"
                      className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/35 text-emerald-700 dark:text-emerald-400 transition-colors cursor-pointer"
                    >
                      <MessageCircle size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setPrintSlipJob(job)}
                      title="Print 58mm / 80mm Job Slip"
                      className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF]/35 text-[#8AB4FF] transition-colors cursor-pointer"
                    >
                      <Printer size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(job)}
                      title="Edit Job Card"
                      className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                    >
                      <Edit3 size={14} />
                    </button>

                    {isAdmin &&
                      (confirmDeleteId === job.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 rounded-lg px-2 py-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteRepairJob(job.id);
                              setConfirmDeleteId(null);
                              showBanner('success', `Deleted ${job.jobToken}.`);
                            }}
                            className="text-[10px] font-bold text-rose-700 dark:text-rose-300 hover:text-rose-200 cursor-pointer"
                          >
                            Delete
                          </button>
                          <span className="text-gray-600">|</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(job.id)}
                          title="Delete Job Card (Owner Only)"
                          className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-slate-200 dark:border-slate-800 hover:border-rose-500/35 text-rose-700 dark:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ================================================================= */}
      {/* CREATE / EDIT JOB CARD MODAL                                      */}
      {/* ================================================================= */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl my-auto max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-display font-bold text-slate-900 dark:text-white">
                  {editingJob ? `Edit Job Card — ${editingJob.jobToken}` : 'New Repair Job Card'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Auto-generates sequential JOB token &amp; printable 58mm/80mm customer receipt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs">
                  {formError}
                </div>
              )}

              {/* Row 1: Customer Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Suresh Patil"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Customer WhatsApp / Mobile
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>
              </div>

              {/* Row 2: Device Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Brand *</label>
                  <select
                    value={deviceBrand}
                    onChange={(e) => setDeviceBrand(e.target.value)}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  >
                    {MOBILE_BRANDS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="Redmi">Redmi</option>
                    <option value="Poco">Poco</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Model *</label>
                  <input
                    type="text"
                    value={deviceModel}
                    onChange={(e) => setDeviceModel(e.target.value)}
                    placeholder="e.g. A15 5G / Note 12"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    IMEI / Serial No.
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={imeiOrSerial}
                      onChange={(e) => setImeiOrSerial(e.target.value)}
                      placeholder="Scan or type IMEI"
                      className="flex-1 min-w-0 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setIsImeiScannerOpen(true)}
                      title="Scan IMEI Barcode"
                      className="p-2 rounded-lg bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] cursor-pointer shrink-0"
                    >
                      <ScanBarcode size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Fault Chips + Description */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Fault / Problem Description *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {REPAIR_COMMON_FAULTS.map((fault) => (
                    <button
                      key={fault}
                      type="button"
                      onClick={() => appendFaultChip(fault)}
                      className="px-2 py-1 rounded-md bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF]/40 text-[11px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      + {fault}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={problemDescription}
                  onChange={(e) => setProblemDescription(e.target.value)}
                  placeholder="Describe exact customer complaint (e.g. Display broken, touch not working, charging IC issue)..."
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none resize-none"
                />
              </div>

              {/* Accessories Received */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Accessories Received With Phone
                </label>
                <div className="flex flex-wrap gap-2">
                  {REPAIR_ACCESSORIES_LIST.map((acc) => {
                    const checked = accessoriesReceived.includes(acc);
                    return (
                      <button
                        key={acc}
                        type="button"
                        onClick={() => toggleAccessory(acc)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                          checked
                            ? 'bg-teal-50 dark:bg-teal-500/15 border-[#2DD4BF]/45 text-teal-700 dark:text-teal-300'
                            : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {checked ? '✓ ' : ''}
                        {acc}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pricing & Advance */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Estimated Cost (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                    placeholder="0"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Advance Paid (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={advancePaid}
                    onChange={(e) => setAdvancePaid(e.target.value)}
                    placeholder="0"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Advance Mode
                  </label>
                  <select
                    value={advanceMode}
                    onChange={(e) =>
                      setAdvanceMode(e.target.value as 'Cash' | 'UPI' | 'Card' | 'Bank Transfer')
                    }
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Expected Delivery
                  </label>
                  <input
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Counter / Technician Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lock PIN / Pattern Note
                  </label>
                  <input
                    type="text"
                    value={passcodeNote}
                    onChange={(e) => setPasscodeNote(e.target.value)}
                    placeholder="Counter tag only (hidden on customer slip)"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Technician
                  </label>
                  <input
                    type="text"
                    value={technicianName}
                    onChange={(e) => setTechnicianName(e.target.value)}
                    placeholder="Technician name"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>
                {editingJob && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                    <select
                      value={jobStatus}
                      onChange={(e) => setJobStatus(e.target.value as RepairJobStatus)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                    >
                      {ALL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Technician Notes / Parts Used
                </label>
                <input
                  type="text"
                  value={technicianNotes}
                  onChange={(e) => setTechnicianNotes(e.target.value)}
                  placeholder="Optional internal remarks, parts ordered, warranty terms..."
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-white dark:bg-[#111827]">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveJob(false)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {editingJob ? 'Update Job Card' : 'Save Job Card'}
              </button>
              <button
                type="button"
                onClick={() => handleSaveJob(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
              >
                <Printer size={14} />
                <span>Save &amp; Print 58mm Slip</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* DELIVER & BILL MODAL                                              */}
      {/* ================================================================= */}
      {deliverJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setDeliverJob(null)}
        >
          <form
            onSubmit={handleConfirmDelivery}
            className="w-full max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Deliver &amp; Bill — {deliverJob.jobToken}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {deliverJob.customerName} · {deliverJob.deviceBrand} {deliverJob.deviceModel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeliverJob(null)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Final Bill Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={deliverFinalCost}
                    onChange={(e) => setDeliverFinalCost(e.target.value)}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={deliverPaymentMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as
                        | 'Cash'
                        | 'UPI'
                        | 'Card'
                        | 'Bank Transfer'
                        | 'Partial + Udhaar'
                        | 'Store Credit';
                      setDeliverPaymentMode(nextMode);
                      if (nextMode !== 'Partial + Udhaar') setDeliverPartialPaid('');
                    }}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  >
                    <option value="Cash">Cash (Full Paid)</option>
                    <option value="UPI">UPI (Full Paid)</option>
                    <option value="Card">Card (Full Paid)</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Partial + Udhaar">Partial Paid + Baaki Udhaar</option>
                    <option value="Store Credit">Full Udhaar (Store Credit)</option>
                  </select>
                </div>
              </div>

              {deliverPaymentMode === 'Partial + Udhaar' && (
                <div className="grid grid-cols-2 gap-3 bg-slate-100/80 dark:bg-[#090D16] border border-amber-200 dark:border-amber-500/35 rounded-xl p-3">
                  <div>
                    <label className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300 mb-1">
                      Abhi Jama Kiya (Paid Now ₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={deliverBalanceNum}
                      placeholder={`e.g. ${Math.round(deliverBalanceNum / 2)}`}
                      value={deliverPartialPaid}
                      onChange={(e) => setDeliverPartialPaid(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jama Mode
                    </label>
                    <select
                      value={deliverPartialMode}
                      onChange={(e) =>
                        setDeliverPartialMode(e.target.value as 'Cash' | 'UPI' | 'Card' | 'Bank Transfer')
                      }
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white outline-none"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Card">Card</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Settlement Breakdown */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Final Repair Charge</span>
                  <span className="font-mono text-slate-900 dark:text-white tabular-nums">
                    ₹{deliverFinalNum.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Advance Already Paid</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                    - ₹{deliverAdvNum.toLocaleString('en-IN')}
                  </span>
                </div>
                {deliverPaymentMode === 'Partial + Udhaar' && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                    <span>Abhi Jama ({deliverPartialMode})</span>
                    <span className="font-mono tabular-nums">
                      - ₹{deliverPaidNowNum.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 flex justify-between font-bold text-sm">
                  <span className="text-slate-900 dark:text-white">
                    {deliverUdhaarNum > 0 ? 'Udhaar Baaki (To Khata)' : 'Net Balance to Collect'}
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      deliverUdhaarNum > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-teal-700 dark:text-teal-300'
                    }`}
                  >
                    ₹{(deliverUdhaarNum > 0 ? deliverUdhaarNum : deliverBalanceNum).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {deliverUdhaarNum > 0 && (
                <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 text-amber-200 text-[11px]">
                  {deliverPaidNowNum > 0 && (
                    <>
                      <strong>₹{deliverPaidNowNum.toLocaleString('en-IN')}</strong> ({deliverPartialMode}) Jama hoga aur{' '}
                    </>
                  )}
                  <strong>₹{deliverUdhaarNum.toLocaleString('en-IN')}</strong> automatically{' '}
                  <strong>{deliverJob.customerName}</strong> ke Khata Book me Udhaar add ho jayega.
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Delivery / Warranty Note (Optional)
                </label>
                <input
                  type="text"
                  value={deliverNotes}
                  onChange={(e) => setDeliverNotes(e.target.value)}
                  placeholder="e.g. 1 month folder testing warranty"
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                />
              </div>

              {/* WHATSAPP RECEIPT TOGGLE (Same as POS Quick Sales Terminal) */}
              <div className="space-y-2">
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
                  💬 WhatsApp Receipt?
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliverSendWhatsApp(true)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      deliverSendWhatsApp
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-400 font-bold'
                        : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                    }`}
                  >
                    ✅ Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliverSendWhatsApp(false)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      !deliverSendWhatsApp
                        ? 'bg-slate-100 dark:bg-slate-800 border-gray-600 text-gray-300'
                        : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                    }`}
                  >
                    ❌ No
                  </button>
                </div>

                {(deliverSendWhatsApp ||
                  deliverPaymentMode === 'Partial + Udhaar' ||
                  deliverPaymentMode === 'Store Credit') && (
                  <div className="bg-[#10B981]/5 border border-dashed border-[#10B981]/30 p-3 rounded-xl space-y-1.5">
                    <label className="block text-[10px] font-mono uppercase text-teal-700 dark:text-teal-300 font-semibold">
                      📱 Customer Mobile Number {deliverSendWhatsApp ? '(WhatsApp *)' : '(Khata Match)'}
                    </label>
                    <div className="flex">
                      <span className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
                        +91
                      </span>
                      <input
                        type="tel"
                        pattern="[0-9]{10}"
                        placeholder="Enter 10-digit mobile number"
                        value={deliverPhone}
                        onChange={(e) => setDeliverPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        required={deliverSendWhatsApp}
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                      />
                    </div>
                    <p className="text-[9px] text-slate-500 dark:text-slate-400">
                      {deliverJob.customerPhone
                        ? 'Job Card se mobile number auto-fill ho gaya hai. Same POS Digital Bill receipt khulega.'
                        : '10-digit number dalne par same POS Digital Bill WhatsApp receipt khulega.'}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printAfterDeliver}
                    onChange={(e) => setPrintAfterDeliver(e.target.checked)}
                    className="accent-[#2DD4BF]"
                  />
                  <span>Auto-Print Thermal Bill</span>
                </label>
                {printAfterDeliver && (
                  <div className="flex items-center gap-1">
                    {(['58mm', '80mm'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setDeliverPaperWidth(w)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                          deliverPaperWidth === w
                            ? 'bg-blue-600 text-white'
                            : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-white dark:bg-[#111827]">
              <button
                type="button"
                onClick={() => setDeliverJob(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
              >
                {deliverSendWhatsApp ? 'Confirm & Open Bill Receipt' : 'Confirm Delivery & Post Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* PRINT JOB SLIP CHOOSER MODAL                                      */}
      {/* ================================================================= */}
      {printSlipJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setPrintSlipJob(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Print Thermal Slip — {printSlipJob.jobToken}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {printSlipJob.deviceBrand} {printSlipJob.deviceModel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintSlipJob(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-4 space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Customer Receipt Slip (Hides PIN/Lock)</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    printThermalJobSlip(printSlipJob, '58mm', 'customer', shopProfile);
                    setPrintSlipJob(null);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer"
                >
                  <Printer size={14} />
                  <span>58mm Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    printThermalJobSlip(printSlipJob, '80mm', 'customer', shopProfile);
                    setPrintSlipJob(null);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] font-bold text-xs cursor-pointer"
                >
                  <Printer size={14} />
                  <span>80mm Slip</span>
                </button>
              </div>

              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pt-2">
                Workshop / Device Tag (Includes Lock PIN &amp; IMEI)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    printThermalJobSlip(printSlipJob, '58mm', 'counter', shopProfile);
                    setPrintSlipJob(null);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 text-teal-700 dark:text-teal-300 font-bold text-xs cursor-pointer"
                >
                  <Tag size={14} />
                  <span>58mm Tag</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    printThermalJobSlip(printSlipJob, '80mm', 'counter', shopProfile);
                    setPrintSlipJob(null);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs cursor-pointer"
                >
                  <Tag size={14} />
                  <span>80mm Tag</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* WHATSAPP READY / STATUS ALERT MODAL                               */}
      {/* ================================================================= */}
      {waJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setWaJob(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <MessageCircle size={16} className="text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  WhatsApp Alert — {waJob.jobToken}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWaJob(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  To: <span className="text-slate-900 dark:text-white font-semibold">{waJob.customerName}</span>{' '}
                  {waJob.customerPhone ? `(${waJob.customerPhone})` : '(No mobile number saved)'}
                </div>
                <div className="inline-flex items-center bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleWaLangSwitch('en')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                      waLang === 'en'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => handleWaLangSwitch('hi')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                      waLang === 'hi'
                        ? 'bg-orange-500 text-[#0F1117]'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    हिंदी
                  </button>
                </div>
              </div>

              <textarea
                rows={11}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded-xl p-3 text-xs text-slate-800 dark:text-slate-100 outline-none resize-y leading-relaxed font-mono"
              />

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopyWaMessage}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {waCopied ? <Check size={14} className="text-emerald-700 dark:text-emerald-400" /> : <Copy size={14} />}
                  <span>{waCopied ? 'Copied' : 'Copy Text'}</span>
                </button>

                {sanitizePhoneForWa(waJob.customerPhone) ? (
                  <a
                    href={`https://wa.me/${sanitizePhoneForWa(waJob.customerPhone)}?text=${encodeURIComponent(
                      waMessage
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0F1117] font-bold text-xs transition-colors"
                  >
                    <ExternalLink size={14} />
                    <span>Open WhatsApp</span>
                  </a>
                ) : (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300">Add mobile number to open WhatsApp directly</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* IMEI Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={isImeiScannerOpen}
        onClose={() => setIsImeiScannerOpen(false)}
        onScanSuccess={(code) => setImeiOrSerial(code)}
        title="Scan Device IMEI / Serial Barcode"
        helperText="Scan the IMEI barcode from phone box or back sticker."
      />

      {/* Unified POS Digital Receipt Pop-up for Delivered Repair Bills */}
      <DigitalReceiptModal
        receipt={deliverReceipt}
        shopProfile={shopProfile}
        shopUpiId={shopUpiId}
        captureId="repair-tab-receipt-capture-area"
        onClose={() => setDeliverReceipt(null)}
        onSentSuccess={(msg) => showBanner('success', msg)}
      />
    </div>
  );
};
