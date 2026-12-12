import React, { useState, useMemo } from 'react';
import {
  KhataParty,
  KhataEntry,
  KhataPartyType,
  KhataPaymentMode,
  ShopProfile,
  ShopBrandingSettings
} from '../types';
import { escapeHtml } from '../utils/security';
import { BrandedReceiptCard, BrandedReceiptCardData } from './BrandedReceiptCard';
import {
  buildWhatsAppTextUrl,
  isValidWhatsAppPhone,
  shareElementAsWhatsAppImage,
  shareElementViaSystemSheet
} from '../utils/shareReceiptImage';
import { openSafeUrl, useAppDialog } from './AppDialogProvider';
import {
  Search,
  UserPlus,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  MessageCircle,
  Copy,
  Check,
  Trash2,
  X,
  Phone,
  Building2,
  Calendar,
  Printer,
  Edit3,
  Wallet,
  ChevronLeft,
  Settings2,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Share2,
  FileSpreadsheet,
  ExternalLink
} from 'lucide-react';
import { getOpenableKhataSheetUrl } from '../services/sheetBackupSync';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface KhataBookViewProps {
  isAdmin: boolean;
  activeUserName: string;
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  shopUpiId: string;
  shopName?: string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  onUpdateShopUpiId: (upiId: string) => void;
  onAddParty: (
    party: Omit<KhataParty, 'id' | 'createdAt' | 'updatedAt'>,
    openingUdhaar?: { amount: number; description: string; recordedBy?: string }
  ) => KhataParty;
  onUpdateParty: (id: string, updates: Partial<KhataParty>) => void;
  onDeleteParty: (id: string) => void;
  onAddEntry: (entry: Omit<KhataEntry, 'id' | 'date'> & { date?: string }) => KhataEntry | null;
  onDeleteEntry: (id: string) => void;
}

const getLocalDateKey = (dateStr?: string): string => {
  const d = dateStr ? new Date(dateStr) : new Date();
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatDateTime = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const sanitizeWhatsAppPhone = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits;
};

export const KhataBookView: React.FC<KhataBookViewProps> = ({
  isAdmin,
  activeUserName,
  khataParties,
  khataEntries,
  shopUpiId,
  shopName = 'SHIVAJI MOBILE',
  shopProfile,
  brandingSettings,
  onUpdateShopUpiId,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onAddEntry,
  onDeleteEntry
}) => {
  const { notify, promptPhoneNumber } = useAppDialog();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'settled'>('pending');
  const [typeFilter, setTypeFilter] = useState<'all' | KhataPartyType>('all');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  // Inline feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3200);
  };

  // UPI ID quick setting
  const [showUpiEditor, setShowUpiEditor] = useState(false);
  const [upiDraft, setUpiDraft] = useState(shopUpiId);

  // Add / Edit Party Modal
  const [showPartyModal, setShowPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState<KhataParty | null>(null);
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyType, setPartyType] = useState<KhataPartyType>('customer');
  const [partyShopName, setPartyShopName] = useState('');
  const [partyAddress, setPartyAddress] = useState('');
  const [partyDueDate, setPartyDueDate] = useState('');
  const [partyNotes, setPartyNotes] = useState('');
  const [openingAmount, setOpeningAmount] = useState('');
  const [openingDesc, setOpeningDesc] = useState('');

  // Add Udhaar / Receive Payment Modal
  const [entryModalMode, setEntryModalMode] = useState<'udhaar' | 'payment' | null>(null);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryMode, setEntryMode] = useState<KhataPaymentMode>('Cash');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryDate, setEntryDate] = useState('');

  // WhatsApp Reminder Modal
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [reminderText, setReminderText] = useState('');
  const [copiedReminder, setCopiedReminder] = useState(false);
  const [isSendingReminderImg, setIsSendingReminderImg] = useState(false);
  const [reminderImgStatus, setReminderImgStatus] = useState('');

  // Inline delete confirmation state
  const [confirmDeletePartyId, setConfirmDeletePartyId] = useState<string | null>(null);
  const [confirmDeleteEntryId, setConfirmDeleteEntryId] = useState<string | null>(null);

  useModalBackHandler(showPartyModal, () => setShowPartyModal(false), 'khata-party-modal');
  useModalBackHandler(Boolean(entryModalMode), () => setEntryModalMode(null), 'khata-entry-modal');
  useModalBackHandler(
    showReminderModal,
    () => {
      setShowReminderModal(false);
      setReminderImgStatus('');
    },
    'khata-reminder-modal'
  );

  // Compute balance per party
  const partySummaries = useMemo(() => {
    const entriesByParty = new Map<string, KhataEntry[]>();
    khataEntries.forEach((e) => {
      const list = entriesByParty.get(e.partyId) || [];
      list.push(e);
      entriesByParty.set(e.partyId, list);
    });

    const todayKey = getLocalDateKey();

    return khataParties.map((party) => {
      const list = entriesByParty.get(party.id) || [];
      let totalUdhaar = 0;
      let totalPaid = 0;
      list.forEach((e) => {
        if (e.entryType === 'udhaar') totalUdhaar += Number(e.amount) || 0;
        else totalPaid += Number(e.amount) || 0;
      });
      const balance = Math.round((totalUdhaar - totalPaid) * 100) / 100;
      const isOverdue = !!(party.dueDate && balance > 0 && party.dueDate < todayKey);
      return {
        party,
        totalUdhaar,
        totalPaid,
        balance,
        entryCount: list.length,
        isOverdue
      };
    });
  }, [khataParties, khataEntries]);

  // Global KPI stats
  const kpiStats = useMemo(() => {
    const todayKey = getLocalDateKey();
    const totalPending = partySummaries.reduce((sum, s) => sum + (s.balance > 0 ? s.balance : 0), 0);
    const pendingPartiesCount = partySummaries.filter((s) => s.balance > 0).length;
    const overdueCount = partySummaries.filter((s) => s.isOverdue).length;

    let todayCollected = 0;
    let todayUdhaar = 0;
    khataEntries.forEach((e) => {
      if (getLocalDateKey(e.date) === todayKey) {
        if (e.entryType === 'payment') todayCollected += Number(e.amount) || 0;
        else todayUdhaar += Number(e.amount) || 0;
      }
    });

    return { totalPending, pendingPartiesCount, overdueCount, todayCollected, todayUdhaar };
  }, [partySummaries, khataEntries]);

  // Filtered list of parties
  const filteredParties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partySummaries
      .filter((s) => {
        if (statusFilter === 'pending' && s.balance <= 0) return false;
        if (statusFilter === 'settled' && s.balance > 0) return false;
        if (typeFilter !== 'all' && s.party.partyType !== typeFilter) return false;
        if (q) {
          const hay = `${s.party.name} ${s.party.phone} ${s.party.shopName || ''} ${s.party.address || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.balance > 0 && b.balance <= 0) return -1;
        if (b.balance > 0 && a.balance <= 0) return 1;
        return new Date(b.party.updatedAt).getTime() - new Date(a.party.updatedAt).getTime();
      });
  }, [partySummaries, searchQuery, statusFilter, typeFilter]);

  const activePartySummary = useMemo(() => {
    if (!selectedPartyId) return null;
    return partySummaries.find((s) => s.party.id === selectedPartyId) || null;
  }, [partySummaries, selectedPartyId]);

  // Statement rows with running balance (oldest -> newest for balance calculation, then reversed for display)
  const activePartyStatement = useMemo(() => {
    if (!selectedPartyId) return [];
    const entries = khataEntries
      .filter((e) => e.partyId === selectedPartyId)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let running = 0;
    const withBalance = entries.map((e) => {
      running += e.entryType === 'udhaar' ? e.amount : -e.amount;
      return { ...e, runningBalance: Math.round(running * 100) / 100 };
    });

    return withBalance.reverse();
  }, [khataEntries, selectedPartyId]);

  // Handlers
  const openNewPartyModal = () => {
    setEditingParty(null);
    setPartyName('');
    setPartyPhone('');
    setPartyType('customer');
    setPartyShopName('');
    setPartyAddress('');
    setPartyDueDate('');
    setPartyNotes('');
    setOpeningAmount('');
    setOpeningDesc('');
    setShowPartyModal(true);
  };

  const openEditPartyModal = (party: KhataParty) => {
    setEditingParty(party);
    setPartyName(party.name);
    setPartyPhone(party.phone || '');
    setPartyType(party.partyType || 'customer');
    setPartyShopName(party.shopName || '');
    setPartyAddress(party.address || '');
    setPartyDueDate(party.dueDate || '');
    setPartyNotes(party.notes || '');
    setOpeningAmount('');
    setOpeningDesc('');
    setShowPartyModal(true);
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyName.trim()) {
      showFeedback('Please enter customer or dealer name.', 'error');
      return;
    }

    if (editingParty) {
      onUpdateParty(editingParty.id, {
        name: partyName.trim(),
        phone: partyPhone.trim(),
        partyType,
        shopName: partyShopName.trim(),
        address: partyAddress.trim(),
        dueDate: partyDueDate.trim(),
        notes: partyNotes.trim()
      });
      showFeedback(`Updated account for ${partyName.trim()}.`);
    } else {
      const parsedOpening = parseFloat(openingAmount) || 0;
      const created = onAddParty(
        {
          name: partyName.trim(),
          phone: partyPhone.trim(),
          partyType,
          shopName: partyShopName.trim(),
          address: partyAddress.trim(),
          dueDate: partyDueDate.trim(),
          notes: partyNotes.trim()
        },
        parsedOpening > 0
          ? {
              amount: parsedOpening,
              description: openingDesc.trim() || 'Opening Udhaar Balance',
              recordedBy: activeUserName
            }
          : undefined
      );
      setSelectedPartyId(created.id);
      showFeedback(`Added ${created.name} to Khata Book.`);
    }

    setShowPartyModal(false);
  };

  const openEntryModal = (mode: 'udhaar' | 'payment') => {
    setEntryModalMode(mode);
    setEntryAmount(
      mode === 'payment' && activePartySummary && activePartySummary.balance > 0
        ? String(activePartySummary.balance)
        : ''
    );
    setEntryMode('Cash');
    setEntryDesc('');
    setEntryDate(getLocalDateKey());
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartySummary || !entryModalMode) return;

    const amt = parseFloat(entryAmount);
    if (isNaN(amt) || amt <= 0) {
      showFeedback('Enter a valid amount greater than ₹0.', 'error');
      return;
    }

    const now = new Date();
    let entryIso = now.toISOString();
    if (entryDate && entryDate !== getLocalDateKey()) {
      entryIso = new Date(`${entryDate}T12:00:00`).toISOString();
    }

    onAddEntry({
      partyId: activePartySummary.party.id,
      partyName: activePartySummary.party.name,
      entryType: entryModalMode,
      amount: amt,
      paymentMode: entryModalMode === 'payment' ? entryMode : undefined,
      description:
        entryDesc.trim() ||
        (entryModalMode === 'payment'
          ? `Payment received via ${entryMode}`
          : 'Udhaar / Credit Given'),
      date: entryIso,
      recordedBy: activeUserName
    });

    const isFullySettled =
      entryModalMode === 'payment' &&
      activePartySummary.balance > 0 &&
      activePartySummary.balance - amt <= 0.01;

    showFeedback(
      isFullySettled
        ? `₹${amt.toLocaleString('en-IN')} received (${entryMode}) — Account settled & moved to Settled tab! Linked bills marked Paid.`
        : entryModalMode === 'payment'
          ? `₹${amt.toLocaleString('en-IN')} payment recorded (${entryMode}).`
          : `₹${amt.toLocaleString('en-IN')} udhaar added.`
    );
    setEntryModalMode(null);
  };

  const openWhatsAppReminder = () => {
    if (!activePartySummary) return;
    const { party, balance } = activePartySummary;
    const displayBalance = Math.max(0, balance);
    const upiLine = shopUpiId
      ? `\nUPI Payment ID: *${shopUpiId}*\n(Payment ke baad screenshot bhej dein)`
      : '';
    const dueLine = party.dueDate ? `\nDue Date: ${party.dueDate}` : '';
    const displayShop = (shopName || 'SHIVAJI MOBILE').trim();
    const text = `Namaste ${party.name} ji,\n\n*${displayShop}* se aapka pending balance reminder:\n\nPending Udhaar Amount: *₹${displayBalance.toLocaleString('en-IN')}*${dueLine}${upiLine}\n\nKripya samay par bhugtan karein. Dhanyawad!`;
    setReminderText(text);
    setCopiedReminder(false);
    setShowReminderModal(true);
  };

  const handleCopyReminder = async () => {
    try {
      await navigator.clipboard.writeText(reminderText);
      setCopiedReminder(true);
      setTimeout(() => setCopiedReminder(false), 2000);
    } catch {
      showFeedback('Could not copy automatically. Select text manually.', 'error');
    }
  };

  const handlePrintStatement = () => {
    if (!activePartySummary) return;
    const { party, totalUdhaar, totalPaid, balance } = activePartySummary;

    const rowsHtml = activePartyStatement
      .map(
        (row) => `
        <tr>
          <td>${escapeHtml(formatDateTime(row.date))}</td>
          <td>${escapeHtml(row.description)}${row.paymentMode ? ` (${escapeHtml(row.paymentMode)})` : ''}</td>
          <td style="text-align:right;color:#b91c1c;">${row.entryType === 'udhaar' ? `₹${row.amount.toLocaleString('en-IN')}` : '-'}</td>
          <td style="text-align:right;color:#15803d;">${row.entryType === 'payment' ? `₹${row.amount.toLocaleString('en-IN')}` : '-'}</td>
          <td style="text-align:right;font-weight:700;">₹${row.runningBalance.toLocaleString('en-IN')}</td>
        </tr>
      `
      )
      .join('');

    const html = `
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>Khata Statement - ${escapeHtml(party.name)}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #111827; padding: 24px; max-width: 760px; margin: 0 auto; }
          h1 { margin: 0; font-size: 20px; letter-spacing: 0.5px; }
          .sub { color: #4b5563; font-size: 12px; margin-top: 4px; }
          .meta { display: flex; justify-content: space-between; margin: 18px 0; padding: 12px; border: 1px solid #d1d5db; border-radius: 8px; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
          th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: left; }
          th { background: #f3f4f6; font-weight: 700; }
          .summary { display: flex; gap: 16px; margin-top: 16px; justify-content: flex-end; font-size: 13px; }
          .summary div { padding: 8px 14px; border: 1px solid #d1d5db; border-radius: 6px; }
          @media print { body { padding: 8px; } }
        </style>
      </head>
      <body>
        <h1>${escapeHtml((shopName || 'SHIVAJI MOBILE').trim().toUpperCase())} — KHATA STATEMENT</h1>
        <div class="sub">Generated on ${escapeHtml(new Date().toLocaleString('en-IN'))}${shopUpiId ? ` • UPI: ${escapeHtml(shopUpiId)}` : ''}</div>
        <div class="meta">
          <div>
            <strong>Party:</strong> ${escapeHtml(party.name)}<br/>
            ${party.shopName ? `<strong>Shop:</strong> ${escapeHtml(party.shopName)}<br/>` : ''}
            <strong>Mobile:</strong> ${escapeHtml(party.phone || 'N/A')}
          </div>
          <div style="text-align:right;">
            <strong>Account Type:</strong> ${escapeHtml(party.partyType)}<br/>
            <strong>Net Pending Balance:</strong> <span style="font-size:16px;color:${balance > 0 ? '#b91c1c' : '#15803d'};">₹${balance.toLocaleString('en-IN')}</span>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th style="text-align:right;">Udhaar (+)</th>
              <th style="text-align:right;">Paid (-)</th>
              <th style="text-align:right;">Balance</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="5" style="text-align:center;">No entries recorded yet.</td></tr>'}
          </tbody>
        </table>
        <div class="summary">
          <div>Total Udhaar: <strong>₹${totalUdhaar.toLocaleString('en-IN')}</strong></div>
          <div>Total Paid: <strong>₹${totalPaid.toLocaleString('en-IN')}</strong></div>
          <div>Balance Due: <strong>₹${balance.toLocaleString('en-IN')}</strong></div>
        </div>
      </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const docRef = iframe.contentWindow?.document;
    if (docRef) {
      docRef.open();
      docRef.write(html);
      docRef.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 1200);
      }, 200);
    }
  };

  const whatsappHref = useMemo(() => {
    if (!activePartySummary) return '#';
    const cleanPhone = sanitizeWhatsAppPhone(activePartySummary.party.phone || '');
    const encoded = encodeURIComponent(reminderText);
    return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }, [activePartySummary, reminderText]);

  return (
    <div className="space-y-4">
      {/* Inline Action Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top KPI Summary Strip (Flat Single-Elevation Bento Grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Total Market Udhaar</div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
            ₹{kpiStats.totalPending.toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpiStats.pendingPartiesCount} pending accounts
            {kpiStats.overdueCount > 0 ? ` · ${kpiStats.overdueCount} overdue` : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Today Wasooli (Collected)</div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            ₹{kpiStats.todayCollected.toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Auto-added to Daily Galla</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Today New Udhaar</div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
            ₹{kpiStats.todayUdhaar.toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Direct + POS credit bills</div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Shop UPI for Reminders</span>
            <button
              type="button"
              onClick={() => {
                setUpiDraft(shopUpiId);
                setShowUpiEditor((v) => !v);
              }}
              className="text-[11px] text-blue-600 dark:text-blue-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <Settings2 size={12} />
              <span>{shopUpiId ? 'Edit' : 'Set UPI'}</span>
            </button>
          </div>
          {showUpiEditor ? (
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="text"
                value={upiDraft}
                onChange={(e) => setUpiDraft(e.target.value)}
                placeholder="yourshop@upi"
                className="w-full min-w-0 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
              <button
                type="button"
                onClick={() => {
                  onUpdateShopUpiId(upiDraft);
                  setShowUpiEditor(false);
                  showFeedback('Shop UPI ID saved for WhatsApp reminders.');
                }}
                className="px-2.5 py-1 bg-blue-600 text-white font-bold text-xs rounded-lg cursor-pointer shrink-0"
              >
                Save
              </button>
            </div>
          ) : (
            <div className="mt-1 text-xs font-mono text-slate-800 dark:text-slate-100 truncate">
              {shopUpiId || 'Not configured yet'}
            </div>
          )}
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Included in WhatsApp messages</div>
        </div>
      </div>

      {/* Main Master-Detail Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Parties List */}
        <div
          className={`lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col ${
            selectedPartyId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Toolbar */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Khata Accounts ({filteredParties.length})</h3>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openSafeUrl(getOpenableKhataSheetUrl().url)}
                  title="Open Khata Auto-Backup Google Sheet"
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-full border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet size={13} />
                  <span>Open Khata Sheet</span>
                  <ExternalLink size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={openNewPartyModal}
                  className="theme-accent-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-sm active:scale-[0.98]"
                >
                  <UserPlus size={14} />
                  <span>Add Party</span>
                </button>
              </div>
            </div>

            <div className="relative">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer, dealer, mobile or shop..."
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-full pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              {/* Status rounded-full filter pills */}
              <div className="flex items-center gap-1">
                {(['pending', 'settled', 'all'] as const).map((st) => {
                  const pillCount =
                    st === 'pending'
                      ? kpiStats.pendingPartiesCount
                      : st === 'settled'
                        ? partySummaries.length - kpiStats.pendingPartiesCount
                        : partySummaries.length;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-full transition-all cursor-pointer capitalize border tabular-nums ${
                        statusFilter === st
                          ? 'theme-accent-btn border-transparent font-bold shadow-sm'
                          : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                      }`}
                    >
                      {st === 'all' ? 'All' : st === 'pending' ? 'Pending' : 'Settled'} ({pillCount})
                    </button>
                  );
                })}
              </div>

              {/* Party type segmented filter */}
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as any)}
                className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              >
                <option value="all">All Types</option>
                <option value="customer">Customers</option>
                <option value="shopkeeper">Shopkeepers</option>
                <option value="dealer">Dealers</option>
              </select>
            </div>
          </div>

          {/* Parties Rows */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
            {filteredParties.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Wallet size={28} className="mx-auto text-gray-600" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {statusFilter === 'pending' && partySummaries.length > 0 && !searchQuery
                    ? 'All Khata accounts are settled!'
                    : 'No Khata accounts found'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {statusFilter === 'pending' && partySummaries.length > 0 && !searchQuery
                    ? 'Zero pending udhaar right now. Switch to Settled tab to view cleared accounts.'
                    : 'Add a customer or dealer account to track udhaar and partial payments.'}
                </p>
                {statusFilter === 'pending' && partySummaries.length > 0 && !searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('settled')}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full theme-accent-btn text-xs font-bold cursor-pointer"
                  >
                    View Settled Accounts ({partySummaries.length - kpiStats.pendingPartiesCount})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openNewPartyModal}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Add First Account</span>
                  </button>
                )}
              </div>
            ) : (
              filteredParties.map(({ party, balance, entryCount, isOverdue }) => {
                const isSelected = selectedPartyId === party.id;
                return (
                  <button
                    key={party.id}
                    type="button"
                    onClick={() => {
                      setSelectedPartyId(party.id);
                      setConfirmDeletePartyId(null);
                      setConfirmDeleteEntryId(null);
                    }}
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50 dark:bg-blue-500/15' : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{party.name}</span>
                        {isOverdue && (
                          <span className="text-[10px] font-mono font-bold text-rose-700 dark:text-rose-400 shrink-0">
                            Overdue
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        <span>{party.phone || 'No phone'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{party.partyType}</span>
                        {party.shopName ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{party.shopName}</span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm font-bold font-mono tabular-nums ${
                          balance > 0 ? 'text-rose-700 dark:text-rose-400' : balance < 0 ? 'text-teal-700 dark:text-teal-300' : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        ₹{Math.abs(balance).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {balance > 0 ? 'Baaki (Due)' : balance < 0 ? 'Advance' : 'Settled'} · {entryCount}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Selected Party Ledger Detail */}
        <div
          className={`lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[420px] ${
            selectedPartyId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activePartySummary ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
              <Wallet size={32} className="text-gray-600" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Select a party to view ledger</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Choose any customer, shopkeeper, or dealer on the left to add udhaar, receive partial payments, or send a WhatsApp reminder.
              </p>
            </div>
          ) : (
            <>
              {/* Party Header */}
              <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedPartyId(null)}
                      className="lg:hidden mt-0.5 p-1.5 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                      aria-label="Back to party list"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {activePartySummary.party.name}
                      </h3>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {activePartySummary.party.phone && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Phone size={11} className="text-slate-500 dark:text-slate-400" />
                            {activePartySummary.party.phone}
                          </span>
                        )}
                        {activePartySummary.party.shopName && (
                          <span className="inline-flex items-center gap-1">
                            <Building2 size={11} className="text-slate-500 dark:text-slate-400" />
                            {activePartySummary.party.shopName}
                          </span>
                        )}
                        {activePartySummary.party.dueDate && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono ${
                              activePartySummary.isOverdue ? 'text-rose-700 dark:text-rose-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Calendar size={11} />
                            Due {activePartySummary.party.dueDate}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Secondary utility actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditPartyModal(activePartySummary.party)}
                      className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                      title="Edit party details"
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintStatement}
                      className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                      title="Print Khata statement"
                    >
                      <Printer size={14} />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePartyId(activePartySummary.party.id)}
                        className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        title="Delete account (Owner only)"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Confirm Delete Party */}
                {isAdmin && confirmDeletePartyId === activePartySummary.party.id && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 rounded-lg text-xs">
                    <span className="text-rose-200">
                      Delete {activePartySummary.party.name} and all {activePartySummary.entryCount} entries?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePartyId(null)}
                        className="px-2.5 py-1 bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 rounded-md cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteParty(activePartySummary.party.id);
                          setSelectedPartyId(null);
                          setConfirmDeletePartyId(null);
                          showFeedback('Account deleted permanently.');
                        }}
                        className="px-2.5 py-1 bg-rose-600 text-white font-semibold rounded-md cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}

                {/* Balance Summary & Primary Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-4 text-xs">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Net Balance</div>
                      <div
                        className={`text-xl font-bold font-mono tabular-nums ${
                          activePartySummary.balance > 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : activePartySummary.balance < 0
                            ? 'text-teal-700 dark:text-teal-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        ₹{Math.abs(activePartySummary.balance).toLocaleString('en-IN')}{' '}
                        <span className="text-xs font-sans font-medium">
                          {activePartySummary.balance > 0
                            ? 'Due'
                            : activePartySummary.balance < 0
                            ? 'Advance'
                            : 'Clear'}
                        </span>
                      </div>
                    </div>
                    <div className="h-8 w-px bg-slate-100 dark:bg-slate-800" />
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 font-mono tabular-nums">
                      <div>Udhaar: ₹{activePartySummary.totalUdhaar.toLocaleString('en-IN')}</div>
                      <div>Paid: ₹{activePartySummary.totalPaid.toLocaleString('en-IN')}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => openEntryModal('udhaar')}
                      className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowUpRight size={14} />
                      <span>Give Udhaar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEntryModal('payment')}
                      className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowDownLeft size={14} />
                      <span>Receive Payment</span>
                    </button>
                    <button
                      type="button"
                      onClick={openWhatsAppReminder}
                      className="flex items-center gap-1.5 px-3 py-2 bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-[#25D366] text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <MessageCircle size={14} />
                      <span>WhatsApp</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Statement Table */}
              <div className="flex-1 overflow-x-auto max-h-[430px] overflow-y-auto">
                {activePartyStatement.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No udhaar or payment entries yet. Use "Give Udhaar" or "Receive Payment" above.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-100/80 dark:bg-[#090D16] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Date & Details</th>
                        <th className="py-2.5 px-3 font-medium text-right">Udhaar</th>
                        <th className="py-2.5 px-3 font-medium text-right">Received</th>
                        <th className="py-2.5 px-3 font-medium text-right">Balance</th>
                        {isAdmin && <th className="py-2.5 px-2 w-9"></th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {activePartyStatement.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-100 dark:hover:bg-slate-800/60">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-800 dark:text-slate-100">{entry.description}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {formatDateTime(entry.date)}
                              {entry.paymentMode ? ` · ${entry.paymentMode}` : ''}
                              {entry.recordedBy ? ` · ${entry.recordedBy}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                            {entry.entryType === 'udhaar' ? `₹${entry.amount.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {entry.entryType === 'payment' ? `₹${entry.amount.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            ₹{entry.runningBalance.toLocaleString('en-IN')}
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-2 text-right">
                              {confirmDeleteEntryId === entry.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteEntry(entry.id);
                                    setConfirmDeleteEntryId(null);
                                    showFeedback('Entry removed.');
                                  }}
                                  className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] rounded cursor-pointer"
                                >
                                  Sure?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteEntryId(entry.id)}
                                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-rose-400 cursor-pointer"
                                  title="Delete entry"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ADD / EDIT PARTY MODAL */}
      {showPartyModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingParty ? 'Edit Khata Account' : 'New Khata Party'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPartyModal(false)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveParty} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="e.g. Suresh Verma"
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Mobile / WhatsApp</label>
                  <input
                    type="tel"
                    value={partyPhone}
                    onChange={(e) => setPartyPhone(e.target.value)}
                    placeholder="10-digit number"
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Account Type</label>
                  <select
                    value={partyType}
                    onChange={(e) => setPartyType(e.target.value as KhataPartyType)}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    <option value="customer">Customer</option>
                    <option value="shopkeeper">Other Shopkeeper</option>
                    <option value="dealer">Dealer / Wholesaler</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Shop / Business Name</label>
                  <input
                    type="text"
                    value={partyShopName}
                    onChange={(e) => setPartyShopName(e.target.value)}
                    placeholder="Optional"
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Promised Due Date</label>
                  <input
                    type="date"
                    value={partyDueDate}
                    onChange={(e) => setPartyDueDate(e.target.value)}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">Address / Notes</label>
                <input
                  type="text"
                  value={partyAddress}
                  onChange={(e) => setPartyAddress(e.target.value)}
                  placeholder="Area, landmark, or remark"
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>

              {!editingParty && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Opening Udhaar (Optional)
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 dark:text-slate-400 mb-1">Amount (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={openingAmount}
                        onChange={(e) => setOpeningAmount(e.target.value)}
                        placeholder="0"
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 dark:text-slate-400 mb-1">Item / Reason</label>
                      <input
                        type="text"
                        value={openingDesc}
                        onChange={(e) => setOpeningDesc(e.target.value)}
                        placeholder="e.g. Folder + Charger"
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPartyModal(false)}
                  className="px-4 py-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg cursor-pointer"
                >
                  {editingParty ? 'Save Changes' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GIVE UDHAAR / RECEIVE PAYMENT MODAL */}
      {entryModalMode && activePartySummary && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {entryModalMode === 'payment'
                  ? `Receive Payment — ${activePartySummary.party.name}`
                  : `Give Udhaar — ${activePartySummary.party.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEntryModalMode(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-4 space-y-3.5 text-xs">
              <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400">Current Pending Balance</span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  ₹{activePartySummary.balance.toLocaleString('en-IN')}
                </span>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  {entryModalMode === 'payment' ? 'Amount Received (Partial or Full) *' : 'Udhaar Amount (₹) *'}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  autoFocus
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="Enter amount in ₹"
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2.5 text-base font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
                {entryModalMode === 'payment' && activePartySummary.balance > 0 && (
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    {[
                      { label: 'Full', val: activePartySummary.balance },
                      { label: '50%', val: Math.round(activePartySummary.balance / 2) },
                      { label: '₹500', val: 500 },
                      { label: '₹1,000', val: 1000 }
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setEntryAmount(String(preset.val))}
                        className="px-2 py-1 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {entryModalMode === 'payment' && (
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Payment Mode</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(['Cash', 'UPI', 'Bank Transfer', 'Card'] as KhataPaymentMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEntryMode(mode)}
                        className={`py-2 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          entryMode === mode
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Cash payments automatically add to Today's Daily Galla drawer balance.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Details / Item Note</label>
                  <input
                    type="text"
                    value={entryDesc}
                    onChange={(e) => setEntryDesc(e.target.value)}
                    placeholder={
                      entryModalMode === 'payment' ? 'e.g. Part cash received' : 'e.g. Vivo Y20 Display'
                    }
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Entry Date</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEntryModalMode(null)}
                  className="px-4 py-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 font-bold rounded-lg cursor-pointer ${
                    entryModalMode === 'payment'
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-[#0F1117]'
                      : 'bg-rose-500 hover:bg-rose-400 text-white'
                  }`}
                >
                  {entryModalMode === 'payment' ? 'Save Payment' : 'Save Udhaar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WHATSAPP REMINDER MODAL (DUAL SHARE: SEND AS TEXT | SEND AS IMAGE) */}
      {showReminderModal && activePartySummary && (() => {
        const recentUdhaar = activePartySummary.entries
          .filter((e) => e.entryType === 'udhaar')
          .slice(0, 6);
        const khataItems =
          recentUdhaar.length > 0
            ? recentUdhaar.map((e) => ({
                description: e.description || 'Udhaar / Credit Entry',
                subtext: formatDateTime(e.date),
                amount: e.amount
              }))
            : [
                {
                  description: 'Total Udhaar Account Balance',
                  subtext: 'Khata Book Statement',
                  amount: activePartySummary.totalUdhaar
                }
              ];

        const khataCardData: BrandedReceiptCardData = {
          documentType: 'KHATA STATEMENT',
          referenceId: `KHATA-${activePartySummary.party.id.slice(-6).toUpperCase()}`,
          date: new Date().toISOString(),
          customerName: activePartySummary.party.name,
          customerPhone: activePartySummary.party.phone,
          statusLabel: activePartySummary.balance > 0 ? 'PAYMENT DUE' : 'SETTLED',
          statusTone: activePartySummary.balance > 0 ? 'due' : 'paid',
          paymentMode: 'Khata / Udhaar',
          items: khataItems,
          subtotal: activePartySummary.totalUdhaar,
          totalPayable: activePartySummary.totalUdhaar,
          paidAmount: activePartySummary.totalPaid,
          balanceDue: Math.max(0, activePartySummary.balance),
          warrantyNote: activePartySummary.party.dueDate
            ? `Promised Due Date: ${activePartySummary.party.dueDate}`
            : 'Please clear the pending balance at your earliest convenience.'
        };

        const handleSendKhataImage = async () => {
          let targetPhone = activePartySummary.party.phone;
          if (!isValidWhatsAppPhone(targetPhone)) {
            const entered = await promptPhoneNumber({
              title: 'Enter Customer WhatsApp Number',
              message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
              initialValue: targetPhone,
              confirmLabel: 'Copy & Open WhatsApp'
            });
            if (!entered) return;
            targetPhone = entered;
          }
          setIsSendingReminderImg(true);
          setReminderImgStatus('');
          try {
            const res = await shareElementAsWhatsAppImage({
              elementId: 'shivaji-receipt-card',
              fileName: `Khata_${activePartySummary.party.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`,
              phone: targetPhone,
              text: reminderText,
              title: `${shopName} — Khata Statement`
            });
            if (res.method !== 'cancelled') {
              notify(res.message, 'success');
              setReminderImgStatus(res.message);
            }
          } catch (err: any) {
            showFeedback(err?.message || 'Could not generate Khata statement image.', 'error');
          } finally {
            setIsSendingReminderImg(false);
          }
        };

        const handleSystemShareKhataImage = async () => {
          setIsSendingReminderImg(true);
          try {
            const res = await shareElementViaSystemSheet({
              elementId: 'shivaji-receipt-card',
              fileName: `Khata_${activePartySummary.party.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`,
              text: reminderText,
              title: `${shopName} — Khata Statement`
            });
            if (res.method !== 'cancelled') {
              notify(res.message, 'success');
              setReminderImgStatus(res.message);
            }
          } catch (err: any) {
            showFeedback(err?.message || 'Could not share Khata statement file.', 'error');
          } finally {
            setIsSendingReminderImg(false);
          }
        };

        return (
          <>
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
              <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <MessageCircle size={15} className="text-[#25D366]" />
                    <span>WhatsApp Payment Reminder</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowReminderModal(false);
                      setReminderImgStatus('');
                    }}
                    className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-slate-500 dark:text-slate-400">
                      To:{' '}
                      <span className="text-slate-900 dark:text-white font-semibold">
                        {activePartySummary.party.name}
                      </span>
                      {activePartySummary.party.phone ? (
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {' '}({activePartySummary.party.phone})
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400"> (Pick contact in WhatsApp)</span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      Due: ₹{Math.max(0, activePartySummary.balance).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <textarea
                    rows={6}
                    value={reminderText}
                    onChange={(e) => setReminderText(e.target.value)}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-[#25D366]"
                  />

                  {/* Primary Direct WhatsApp Image Share + Secondary Share File + Text */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-stretch gap-2">
                      <button
                        type="button"
                        disabled={isSendingReminderImg}
                        onClick={handleSendKhataImage}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#25D366] hover:bg-[#20BD5A] text-[#0F1117] font-extrabold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <ImageIcon size={14} />
                        <span>{isSendingReminderImg ? 'Preparing...' : 'Send on WhatsApp'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSendingReminderImg}
                        onClick={handleSystemShareKhataImage}
                        title="Share File via System Share Sheet"
                        aria-label="Share File"
                        className="flex items-center justify-center gap-1 px-3 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Share2 size={14} />
                        <span className="hidden sm:inline">Share File</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        let targetPhone = activePartySummary.party.phone;
                        if (!isValidWhatsAppPhone(targetPhone)) {
                          const entered = await promptPhoneNumber({
                            title: 'Enter Customer WhatsApp Number',
                            message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
                            initialValue: targetPhone,
                            confirmLabel: 'Open WhatsApp'
                          });
                          if (!entered) return;
                          targetPhone = entered;
                        }
                        const url = buildWhatsAppTextUrl(targetPhone, reminderText);
                        openSafeUrl(url);
                      }}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold rounded-xl transition-colors cursor-pointer"
                    >
                      <MessageCircle size={14} className="text-[#25D366]" />
                      <span>Send as Text Only</span>
                    </button>
                  </div>

                  {reminderImgStatus && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300 text-[11px]">
                      {reminderImgStatus}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={handleCopyReminder}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                    >
                      {copiedReminder ? (
                        <Check size={13} className="text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Copy size={13} />
                      )}
                      <span>{copiedReminder ? 'Copied' : 'Copy Text'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowReminderModal(false);
                        setReminderImgStatus('');
                      }}
                      className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <BrandedReceiptCard
              id="shivaji-receipt-card"
              data={khataCardData}
              shopProfile={shopProfile}
              brandingSettings={brandingSettings}
              offscreen
            />
          </>
        );
      })()}
    </div>
  );
};
