import React, { useState, useMemo, useRef } from 'react';
import {
  KhataParty,
  KhataEntry,
  KhataPartyType,
  KhataPaymentMode,
  ShopProfile,
  ShopBrandingSettings,
  DEFAULT_SHOP_BRANDING
} from '../types';
import { escapeHtml } from '../utils/security';
import {
  BrandedReceiptCard,
  BrandedReceiptCardData,
  DEFAULT_MASTER_LOGO_SRC
} from './BrandedReceiptCard';
import {
  buildWhatsAppTextUrl,
  downloadElementAsPng,
  isValidWhatsAppPhone,
  shareElementAsWhatsAppImage,
  shareElementViaSystemSheet,
  shareKhataReminderNativeOrWhatsApp
} from '../utils/shareReceiptImage';
import { compressBrandingImage } from '../utils/imageCompress';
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
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Share2,
  FileSpreadsheet,
  ExternalLink,
  QrCode,
  Upload,
  Receipt,
  Download,
  Users,
  Store,
  Hash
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
  onUpdateShopProfile?: (updates: Partial<ShopProfile>) => void;
  onUpdateBrandingSettings?: (updates: Partial<ShopBrandingSettings>) => void;
  onAddParty: (
    party: Omit<KhataParty, 'id' | 'createdAt' | 'updatedAt'>,
    openingUdhaar?: { amount: number; description: string; recordedBy?: string }
  ) => KhataParty;
  onUpdateParty: (id: string, updates: Partial<KhataParty>) => void;
  onDeleteParty: (id: string) => void;
  onAddEntry: (entry: Omit<KhataEntry, 'id' | 'date'> & { date?: string }) => KhataEntry | null;
  onUpdateEntry?: (id: string, updates: Partial<Omit<KhataEntry, 'id' | 'partyId' | 'partyName'>>) => void;
  onDeleteEntry: (id: string) => void;
}

interface PartySummaryItem {
  party: KhataParty;
  entries: KhataEntry[];
  totalUdhaar: number;
  totalPaid: number;
  balance: number;
  entryCount: number;
  isOverdue: boolean;
  isDueToday: boolean;
  isDueTodayOrOverdue: boolean;
  isUpcoming: boolean;
  latestItemNote: string;
}

const MERCHANT_NAME_STORAGE_KEY = 'shivaji_upi_merchant_name';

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

const formatShortDate = (dateKey?: string): string => {
  if (!dateKey) return '';
  const parsed = new Date(`${dateKey}T12:00:00`);
  if (isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const getStoredMerchantName = (fallback?: string): string => {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(MERCHANT_NAME_STORAGE_KEY) : '';
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore storage read error
  }
  return (fallback || 'Shivaji Mobile').trim();
};

const isDealerParty = (party?: KhataParty | null): boolean =>
  Boolean(party && (party.partyType === 'dealer' || party.partyType === 'shopkeeper'));

const formatShortStatementDate = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

interface DealerMaalLiyaRow {
  id: string;
  name: string;
  qty: string;
  rate: string;
}

const makeEmptyMaalRow = (): DealerMaalLiyaRow => ({
  id: `mrow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  qty: '1',
  rate: ''
});

const formatMaalNum = (value: number): string => {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  return rounded.toLocaleString('en-IN', {
    maximumFractionDigits: 2
  });
};

const getMaalRowsTotal = (rows: DealerMaalLiyaRow[]): number => {
  const sum = rows.reduce((acc, row) => {
    const qty = Math.max(0, parseFloat(row.qty) || 0);
    const rate = Math.max(0, parseFloat(row.rate) || 0);
    return acc + qty * rate;
  }, 0);
  return Math.round(sum * 100) / 100;
};

const buildMaalLiyaDescription = (rows: DealerMaalLiyaRow[], optionalNote: string): string => {
  const lines: string[] = [];
  rows.forEach((row) => {
    const cleanName = row.name.trim();
    const qty = Math.max(0, parseFloat(row.qty) || 0);
    const rate = Math.max(0, parseFloat(row.rate) || 0);
    if (!cleanName) return;
    if (qty > 0 && rate > 0) {
      const lineTotal = Math.round(qty * rate * 100) / 100;
      lines.push(`${cleanName} (${formatMaalNum(qty)} × ₹${formatMaalNum(rate)}) — ₹${formatMaalNum(lineTotal)}`);
    } else {
      lines.push(cleanName);
    }
  });
  const extra = optionalNote.trim();
  if (extra) lines.push(extra);
  return lines.join('\n');
};

const parseMaalLiyaDescription = (
  raw?: string
): { rows: DealerMaalLiyaRow[]; note: string } => {
  const text = (raw || '').trim();
  if (!text) return { rows: [makeEmptyMaalRow()], note: '' };

  const parsedRows: DealerMaalLiyaRow[] = [];
  const otherLines: string[] = [];
  const lineRegex =
    /^(.+?)\s*\((\d+(?:\.\d+)?)\s*[×xX]\s*₹?\s*([0-9,]+(?:\.[0-9]+)?)\)\s*(?:—|-)\s*₹?\s*[0-9,]+(?:\.[0-9]+)?$/;

  text.split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    const match = line.match(lineRegex);
    if (match) {
      parsedRows.push({
        id: `mrow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: match[1].trim(),
        qty: match[2].trim(),
        rate: match[3].replace(/,/g, '').trim()
      });
    } else {
      otherLines.push(line);
    }
  });

  if (parsedRows.length === 0) {
    return { rows: [makeEmptyMaalRow()], note: otherLines.join(' ') };
  }
  return { rows: parsedRows, note: otherLines.join(' ') };
};

interface DealerStatementCardProps {
  id?: string;
  summary: PartySummaryItem;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  offscreen?: boolean;
}

const DealerStatementCard: React.FC<DealerStatementCardProps> = ({
  id = 'shivaji-dealer-statement-capture',
  summary,
  shopProfile,
  brandingSettings,
  offscreen = false
}) => {
  const { party, totalUdhaar, totalPaid, balance, entries } = summary;
  const shopName = (shopProfile?.shopName || 'SHIVAJI MOBILE').trim().toUpperCase();
  const addressText =
    (shopProfile?.address || '').trim() &&
    (shopProfile?.address || '').trim().toLowerCase() !== 'chhatarpur chowk, main road, bagdona'
      ? (shopProfile?.address || '').trim()
      : 'Chhatarpur Chowk, Main Road, Bagdona, Betul (M.P.)';
  const shopPhoneText = ((shopProfile?.phone || '9926557638, 8602574418').trim()).replace(
    /8602574148/g,
    '8602574418'
  );
  const rawInsta = (shopProfile?.instagramHandle || '@shivaji_mobile_').trim();
  const instaHandle = rawInsta.startsWith('@') ? rawInsta : `@${rawInsta}`;
  const hasCustomLogo = Boolean((brandingSettings?.customLogoDataUrl || '').trim());
  const logoSrc = hasCustomLogo ? (brandingSettings?.customLogoDataUrl || '') : DEFAULT_MASTER_LOGO_SRC;

  const chronoEntries = [...entries].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const statementDate = formatShortStatementDate(new Date().toISOString());

  const cardNode = (
    <div
      id={id}
      style={{
        width: '720px',
        backgroundColor: '#F7F5F0',
        padding: '28px',
        boxSizing: 'border-box',
        color: '#0F172A',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        WebkitFontSmoothing: 'antialiased'
      }}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '24px',
          border: '1px solid #EAE6DD',
          boxShadow:
            '0 18px 40px -10px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.06)',
          padding: '28px 30px 24px 30px',
          boxSizing: 'border-box'
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px'
          }}
        >
          <div
            style={{
              width: '66px',
              height: '66px',
              borderRadius: hasCustomLogo ? '14px' : '9999px',
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: hasCustomLogo ? '1px solid #E2E8F0' : 'none'
            }}
          >
            <img
              src={logoSrc}
              alt={shopName}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          </div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: '26px', fontWeight: 900, letterSpacing: '0.02em', color: '#0F172A', lineHeight: 1.08 }}>
              {shopName}
            </div>
            <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px', fontWeight: 500 }}>
              {addressText}
            </div>
            <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px', fontWeight: 600 }}>
              Mo: {shopPhoneText} &nbsp;|&nbsp; {instaHandle}
            </div>
          </div>
        </div>

        {/* Badge & Dealer Meta */}
        <div style={{ textAlign: 'center', marginTop: '16px', marginBottom: '14px' }}>
          <span
            style={{
              display: 'inline-block',
              padding: '5px 16px',
              borderRadius: '9999px',
              backgroundColor: '#FEF3C7',
              color: '#92400E',
              border: '1px solid #FCD34D',
              fontSize: '11px',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase'
            }}
          >
            DEALER / WHOLESALE STATEMENT (DENA HAI)
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            padding: '12px 16px',
            borderRadius: '14px',
            backgroundColor: '#F8FAFC',
            border: '1px solid #E2E8F0',
            fontSize: '12.5px',
            marginBottom: '14px'
          }}
        >
          <div>
            <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: '#64748B', letterSpacing: '0.05em' }}>
              Dealer / Supplier
            </div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
              {party.name}
            </div>
            {party.shopName && (
              <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '1px' }}>{party.shopName}</div>
            )}
            {party.phone && (
              <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px', fontFamily: 'monospace' }}>
                {party.phone}
              </div>
            )}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: '#64748B', letterSpacing: '0.05em' }}>
              Statement Date
            </div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>
              {statementDate}
            </div>
            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '3px' }}>
              {chronoEntries.length} total entr{chronoEntries.length === 1 ? 'y' : 'ies'}
            </div>
          </div>
        </div>

        {/* Summary 3-Box */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: '10px',
            marginBottom: '16px'
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              backgroundColor: '#FFF1F2',
              border: '1px solid #FECDD3'
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#9F1239', textTransform: 'uppercase' }}>
              Total Maal Liya
            </div>
            <div style={{ fontSize: '17px', fontWeight: 900, color: '#BE123C', marginTop: '3px', fontFamily: 'monospace' }}>
              ₹{totalUdhaar.toLocaleString('en-IN')}
            </div>
          </div>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              backgroundColor: '#ECFDF5',
              border: '1px solid #A7F3D0'
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#065F46', textTransform: 'uppercase' }}>
              Total Diya
            </div>
            <div style={{ fontSize: '17px', fontWeight: 900, color: '#047857', marginTop: '3px', fontFamily: 'monospace' }}>
              ₹{totalPaid.toLocaleString('en-IN')}
            </div>
          </div>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              backgroundColor: balance > 0 ? '#FEF3C7' : '#F0FDF4',
              border: balance > 0 ? '1px solid #FCD34D' : '1px solid #BBF7D0'
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, color: balance > 0 ? '#92400E' : '#166534', textTransform: 'uppercase' }}>
              {balance > 0 ? 'Baaki Dena' : balance < 0 ? 'Advance' : 'Settled'}
            </div>
            <div
              style={{
                fontSize: '17px',
                fontWeight: 900,
                color: balance > 0 ? '#B45309' : '#15803D',
                marginTop: '3px',
                fontFamily: 'monospace'
              }}
            >
              ₹{Math.abs(balance).toLocaleString('en-IN')}
            </div>
          </div>
        </div>

        {/* Date-wise Item Ledger Table */}
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '11.5px',
            borderRadius: '10px',
            overflow: 'hidden',
            border: '1px solid #E2E8F0'
          }}
        >
          <thead>
            <tr style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}>
              <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, width: '96px' }}>Date</th>
              <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, width: '108px' }}>Type</th>
              <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700 }}>Item Note</th>
              <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, width: '96px' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {chronoEntries.length === 0 ? (
              <tr>
                <td colSpan={4} style={{ padding: '16px', textAlign: 'center', color: '#64748B' }}>
                  No entries recorded yet.
                </td>
              </tr>
            ) : (
              chronoEntries.map((entry, idx) => {
                const isPurchase = entry.entryType === 'udhaar';
                return (
                  <tr
                    key={entry.id}
                    style={{
                      backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                      borderTop: '1px solid #E2E8F0'
                    }}
                  >
                    <td style={{ padding: '8px 10px', color: '#334155', verticalAlign: 'top', fontFamily: 'monospace', fontSize: '11px' }}>
                      {formatShortStatementDate(entry.date)}
                    </td>
                    <td style={{ padding: '8px 10px', verticalAlign: 'top' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 7px',
                          borderRadius: '6px',
                          fontSize: '10px',
                          fontWeight: 700,
                          backgroundColor: isPurchase ? '#FFE4E6' : '#D1FAE5',
                          color: isPurchase ? '#BE123C' : '#047857'
                        }}
                      >
                        {isPurchase ? 'Maal Liya' : `Paid${entry.paymentMode ? ` (${entry.paymentMode})` : ''}`}
                      </span>
                    </td>
                    <td
                      style={{
                        padding: '8px 10px',
                        color: '#0F172A',
                        verticalAlign: 'top',
                        whiteSpace: 'pre-line',
                        lineHeight: 1.4
                      }}
                    >
                      {entry.description || (isPurchase ? 'Parts / Stock Purchase' : 'Payment Paid')}
                      {entry.referenceTxId ? ` (Bill #${entry.referenceTxId})` : ''}
                    </td>
                    <td
                      style={{
                        padding: '8px 10px',
                        textAlign: 'right',
                        verticalAlign: 'top',
                        fontFamily: 'monospace',
                        fontWeight: 800,
                        color: isPurchase ? '#BE123C' : '#047857'
                      }}
                    >
                      {isPurchase ? '+' : '-'}₹{Number(entry.amount || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {/* Footer */}
        <div
          style={{
            marginTop: '16px',
            paddingTop: '12px',
            borderTop: '1px dashed #CBD5E1',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11px',
            color: '#64748B'
          }}
        >
          <span>Generated by {shopName}</span>
          <span>Follow us on Instagram: {instaHandle}</span>
        </div>
      </div>
    </div>
  );

  if (offscreen) {
    return (
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: '0',
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1
        }}
      >
        {cardNode}
      </div>
    );
  }

  return cardNode;
};

export const KhataBookView: React.FC<KhataBookViewProps> = ({
  isAdmin,
  activeUserName,
  khataParties,
  khataEntries,
  shopUpiId,
  shopName = 'Shivaji Mobile',
  shopProfile,
  brandingSettings,
  onUpdateShopUpiId,
  onUpdateBrandingSettings,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry
}) => {
  const { notify, promptPhoneNumber, confirmAction } = useAppDialog();
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerTab, setLedgerTab] = useState<'customers' | 'dealers'>('customers');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due_overdue' | 'upcoming' | 'settled'>('all');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  // Inline feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3600);
  };

  // Shop QR & UPI Setup Modal
  const [showQrSetupModal, setShowQrSetupModal] = useState(false);
  const [upiDraft, setUpiDraft] = useState(shopUpiId);
  const [merchantNameDraft, setMerchantNameDraft] = useState(() =>
    getStoredMerchantName(brandingSettings?.authorizedSignatureName || shopName)
  );
  const [qrImageDraft, setQrImageDraft] = useState(brandingSettings?.upiQrImageDataUrl || '');
  const [isCompressingQr, setIsCompressingQr] = useState(false);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Add / Edit Entry Modal (Udhaar Given (+) / Payment Received (-))
  const [entryModalMode, setEntryModalMode] = useState<'udhaar' | 'payment' | null>(null);
  const [editingEntry, setEditingEntry] = useState<KhataEntry | null>(null);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryMode, setEntryMode] = useState<KhataPaymentMode>('Cash');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryBillNo, setEntryBillNo] = useState('');
  const [entryPromiseDate, setEntryPromiseDate] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [maalRows, setMaalRows] = useState<DealerMaalLiyaRow[]>([makeEmptyMaalRow()]);
  const [maalOptionalNote, setMaalOptionalNote] = useState('');

  // View / Share Receipt Modal
  const [receiptPreviewPartyId, setReceiptPreviewPartyId] = useState<string | null>(null);
  const [isBusyReceiptAction, setIsBusyReceiptAction] = useState(false);

  // Editable WhatsApp Reminder Modal
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [reminderText, setReminderText] = useState('');
  const [copiedReminder, setCopiedReminder] = useState(false);
  const [isSendingReminderImg, setIsSendingReminderImg] = useState(false);
  const [reminderImgStatus, setReminderImgStatus] = useState('');

  // Quick 1-Click Card WhatsApp Reminder Target (for offscreen QR receipt capture)
  const [quickReminderPartyId, setQuickReminderPartyId] = useState<string | null>(null);
  const [quickReminderBusyId, setQuickReminderBusyId] = useState<string | null>(null);
  const [isDealerStatementBusy, setIsDealerStatementBusy] = useState(false);

  useModalBackHandler(showQrSetupModal, () => setShowQrSetupModal(false), 'khata-qr-setup-modal');
  useModalBackHandler(showPartyModal, () => setShowPartyModal(false), 'khata-party-modal');
  useModalBackHandler(
    Boolean(entryModalMode),
    () => {
      setEntryModalMode(null);
      setEditingEntry(null);
    },
    'khata-entry-modal'
  );
  useModalBackHandler(
    Boolean(receiptPreviewPartyId),
    () => setReceiptPreviewPartyId(null),
    'khata-receipt-preview-modal'
  );
  useModalBackHandler(
    showReminderModal,
    () => {
      setShowReminderModal(false);
      setReminderImgStatus('');
    },
    'khata-reminder-modal'
  );

  const effectiveUpiId = (shopUpiId || shopProfile?.upiId || '').trim();
  const effectiveMerchantName =
    (brandingSettings?.authorizedSignatureName || '').trim() ||
    getStoredMerchantName(shopName);
  const uploadedQrDataUrl = (brandingSettings?.upiQrImageDataUrl || '').trim();

  // Compute balance & status metadata per party
  const partySummaries = useMemo<PartySummaryItem[]>(() => {
    const entriesByParty = new Map<string, KhataEntry[]>();
    khataEntries.forEach((e) => {
      const list = entriesByParty.get(e.partyId) || [];
      list.push(e);
      entriesByParty.set(e.partyId, list);
    });

    const todayKey = getLocalDateKey();

    return khataParties.map((party) => {
      const list = [...(entriesByParty.get(party.id) || [])].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      let totalUdhaar = 0;
      let totalPaid = 0;
      list.forEach((e) => {
        if (e.entryType === 'udhaar') totalUdhaar += Number(e.amount) || 0;
        else totalPaid += Number(e.amount) || 0;
      });
      const balance = Math.round((totalUdhaar - totalPaid) * 100) / 100;
      const isOverdue = !!(party.dueDate && balance > 0 && party.dueDate < todayKey);
      const isDueToday = !!(party.dueDate && balance > 0 && party.dueDate === todayKey);
      const isDueTodayOrOverdue = isOverdue || isDueToday;
      const isUpcoming = balance > 0 && !isDueTodayOrOverdue;

      const udhaarNotes = list
        .filter((e) => e.entryType === 'udhaar' && e.description && e.description.trim())
        .slice(0, 2)
        .map((e) => e.description.trim());
      const latestItemNote =
        udhaarNotes.length > 0
          ? udhaarNotes.join(', ')
          : party.notes?.trim() || 'Mobile Repair / Accessories Udhaar';

      return {
        party,
        entries: list,
        totalUdhaar: Math.round(totalUdhaar * 100) / 100,
        totalPaid: Math.round(totalPaid * 100) / 100,
        balance,
        entryCount: list.length,
        isOverdue,
        isDueToday,
        isDueTodayOrOverdue,
        isUpcoming,
        latestItemNote
      };
    });
  }, [khataParties, khataEntries]);

  // Global OkCredit-style KPI stats
  const kpiStats = useMemo(() => {
    const todayKey = getLocalDateKey();

    let totalLenaHai = 0;
    let lenaCount = 0;
    let totalDenaHai = 0;
    let denaCount = 0;
    let overdueOrTodayCount = 0;

    partySummaries.forEach((s) => {
      if (s.balance > 0) {
        if (s.party.partyType === 'customer') {
          totalLenaHai += s.balance;
          lenaCount += 1;
        } else {
          totalDenaHai += s.balance;
          denaCount += 1;
        }
      }
      if (s.isDueTodayOrOverdue) {
        overdueOrTodayCount += 1;
      }
    });

    let todayCollected = 0;
    khataEntries.forEach((e) => {
      if (e.entryType === 'payment' && getLocalDateKey(e.date) === todayKey) {
        todayCollected += Number(e.amount) || 0;
      }
    });

    return {
      totalLenaHai: Math.round(totalLenaHai),
      lenaCount,
      totalDenaHai: Math.round(totalDenaHai),
      denaCount,
      overdueOrTodayCount,
      todayCollected: Math.round(todayCollected)
    };
  }, [partySummaries, khataEntries]);

  // Parties scoped to active ledger tab (Customers vs Dealers / Suppliers)
  const tabScopedSummaries = useMemo(() => {
    return partySummaries.filter((s) =>
      ledgerTab === 'customers'
        ? s.party.partyType === 'customer'
        : s.party.partyType === 'dealer' || s.party.partyType === 'shopkeeper'
    );
  }, [partySummaries, ledgerTab]);

  const tabFilterCounts = useMemo(() => {
    let dueOverdue = 0;
    let upcoming = 0;
    let settled = 0;
    tabScopedSummaries.forEach((s) => {
      if (s.balance <= 0) settled += 1;
      else if (s.isDueTodayOrOverdue) dueOverdue += 1;
      else upcoming += 1;
    });
    return {
      all: tabScopedSummaries.length,
      due_overdue: dueOverdue,
      upcoming,
      settled
    };
  }, [tabScopedSummaries]);

  // Filtered list of parties inside active tab
  const filteredParties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabScopedSummaries
      .filter((s) => {
        if (statusFilter === 'due_overdue' && !s.isDueTodayOrOverdue) return false;
        if (statusFilter === 'upcoming' && !s.isUpcoming) return false;
        if (statusFilter === 'settled' && s.balance > 0) return false;
        if (q) {
          const hay = `${s.party.name} ${s.party.phone} ${s.party.shopName || ''} ${s.party.address || ''} ${s.latestItemNote}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isDueTodayOrOverdue !== b.isDueTodayOrOverdue) return a.isDueTodayOrOverdue ? -1 : 1;
        if (a.balance > 0 && b.balance <= 0) return -1;
        if (b.balance > 0 && a.balance <= 0) return 1;
        return new Date(b.party.updatedAt).getTime() - new Date(a.party.updatedAt).getTime();
      });
  }, [tabScopedSummaries, searchQuery, statusFilter]);

  const activePartySummary = useMemo(() => {
    if (!selectedPartyId) return null;
    return partySummaries.find((s) => s.party.id === selectedPartyId) || null;
  }, [partySummaries, selectedPartyId]);

  const receiptPreviewSummary = useMemo(() => {
    if (!receiptPreviewPartyId) return null;
    return partySummaries.find((s) => s.party.id === receiptPreviewPartyId) || null;
  }, [partySummaries, receiptPreviewPartyId]);

  const quickReminderSummary = useMemo(() => {
    if (!quickReminderPartyId) return null;
    return partySummaries.find((s) => s.party.id === quickReminderPartyId) || null;
  }, [partySummaries, quickReminderPartyId]);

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

  // Build structured polite WhatsApp reminder text (NO raw upi:// links!)
  const buildStructuredReminderMessage = (summary: PartySummaryItem): string => {
    const { party, totalUdhaar, totalPaid, balance, latestItemNote } = summary;
    const pendingDue = Math.max(0, balance);
    const dueLine = party.dueDate ? `\nDue / Promise Date: ${formatShortDate(party.dueDate)}` : '';
    const upiBlock = effectiveUpiId
      ? `\n\n*Payment UPI ID:* ${effectiveUpiId}\n*Merchant Name:* ${effectiveMerchantName}\n(Payment karne ke baad screenshot bhej dein)`
      : '';

    return [
      `Namaste *${party.name}* ji,`,
      ``,
      `*Shivaji Mobile* (Main Road, Chhatarpur Chowk, Bagdona) ki taraf se aapka Khata payment reminder:`,
      ``,
      `Service / Item: ${latestItemNote}`,
      `Total Billed: ₹${totalUdhaar.toLocaleString('en-IN')}`,
      `Paid Amount: ₹${totalPaid.toLocaleString('en-IN')}`,
      `*Pending Due: ₹${pendingDue.toLocaleString('en-IN')}*${dueLine}${upiBlock}`,
      ``,
      `Kripya samay par bhugtan karein. Dhanyawad!`
    ].join('\n');
  };

  // Build Dealer / Wholesale statement WhatsApp text (Dena Hai)
  const buildDealerStatementWhatsAppText = (summary: PartySummaryItem): string => {
    const { party, totalUdhaar, totalPaid, balance, entries } = summary;
    const chronoEntries = [...entries].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    const entryLines =
      chronoEntries.length > 0
        ? chronoEntries.flatMap((e) => {
            const dStr = formatShortStatementDate(e.date);
            const tag =
              e.entryType === 'udhaar'
                ? 'Maal Liya (+)'
                : `Payment Diya (-)${e.paymentMode ? ` [${e.paymentMode}]` : ''}`;
            const header = `• ${dStr} | ${tag} | ₹${Number(e.amount || 0).toLocaleString('en-IN')}`;
            const rawLines = (e.description || '')
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            if (rawLines.length === 0) return [header];
            if (rawLines.length === 1) return [`${header}\n  - ${rawLines[0]}`];
            return [header, ...rawLines.map((l) => `  - ${l}`)];
          })
        : ['• No entries recorded yet.'];

    const balanceLabel =
      balance > 0
        ? `*Baaki Dena: ₹${balance.toLocaleString('en-IN')}*`
        : balance < 0
          ? `*Advance: ₹${Math.abs(balance).toLocaleString('en-IN')}*`
          : `*Settled (₹0 Baaki)*`;

    return [
      `*Shivaji Mobile* — Dealer Statement`,
      `Dealer: *${party.name}*${party.shopName ? ` (${party.shopName})` : ''}`,
      `Date: ${formatShortStatementDate(new Date().toISOString())}`,
      ``,
      `Total Maal Liya: ₹${totalUdhaar.toLocaleString('en-IN')}`,
      `Total Diya: ₹${totalPaid.toLocaleString('en-IN')}`,
      balanceLabel,
      ``,
      `*Date-wise Ledger:*`,
      ...entryLines,
      ``,
      `Shivaji Mobile, Bagdona`,
      `📞 9926557638, 8602574418 | IG: @shivaji_mobile_`
    ].join('\n');
  };

  const handleDownloadDealerStatementPng = async (summary: PartySummaryItem) => {
    setIsDealerStatementBusy(true);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 100));
      const safeDealerName = summary.party.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      await downloadElementAsPng({
        elementId: 'shivaji-dealer-statement-capture',
        fileName: `Shivaji_Mobile_Dealer_${safeDealerName}.png`
      });
      notify('Dealer Statement PNG downloaded!', 'success');
      showFeedback('Dealer statement PNG saved.');
    } catch (err: any) {
      showFeedback(err?.message || 'Could not download dealer statement PNG.', 'error');
    } finally {
      setIsDealerStatementBusy(false);
    }
  };

  const handleWhatsAppDealerStatement = async (summary: PartySummaryItem) => {
    let targetPhone = summary.party.phone;
    if (!isValidWhatsAppPhone(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: 'Enter Dealer WhatsApp Number',
        message: 'Enter a valid 10-digit WhatsApp number to send this dealer statement directly.',
        initialValue: targetPhone,
        confirmLabel: 'Open WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
    }
    const text = buildDealerStatementWhatsAppText(summary);
    openSafeUrl(buildWhatsAppTextUrl(targetPhone, text));
    showFeedback('Opened dealer statement in WhatsApp.');
  };

  // Build BrandedReceiptCardData for any party summary (preserves existing Shivaji Mobile receipt layout)
  const buildKhataReceiptCardData = (summary: PartySummaryItem): BrandedReceiptCardData => {
    const recentUdhaar = summary.entries.filter((e) => e.entryType === 'udhaar').slice(0, 8);
    const khataItems =
      recentUdhaar.length > 0
        ? recentUdhaar.map((e) => ({
            description: e.description || 'Udhaar / Credit Entry',
            subtext: `${formatDateTime(e.date)}${e.referenceTxId ? ` • Bill #${e.referenceTxId}` : ''}`,
            amount: e.amount
          }))
        : [
            {
              description: 'Total Udhaar Account Balance',
              subtext: 'Khata Book Statement',
              amount: summary.totalUdhaar
            }
          ];

    return {
      documentType: 'KHATA STATEMENT',
      referenceId: `KHATA-${summary.party.id.slice(-6).toUpperCase()}`,
      date: new Date().toISOString(),
      customerName: summary.party.name,
      customerPhone: summary.party.phone,
      statusLabel: summary.balance > 0 ? 'PAYMENT DUE' : 'SETTLED',
      statusTone: summary.balance > 0 ? 'due' : 'paid',
      paymentMode: 'Khata / Udhaar',
      items: khataItems,
      subtotal: summary.totalUdhaar,
      totalPayable: summary.totalUdhaar,
      paidAmount: summary.totalPaid,
      balanceDue: Math.max(0, summary.balance),
      warrantyNote: summary.party.dueDate
        ? `Collection / Promise Date: ${formatShortDate(summary.party.dueDate)}`
        : 'Please scan the Shop QR code or pay via UPI ID to clear your pending due.'
    };
  };

  // Shop QR & UPI Setup Modal handlers
  const openQrSetupModal = () => {
    setUpiDraft(effectiveUpiId);
    setMerchantNameDraft(effectiveMerchantName);
    setQrImageDraft(uploadedQrDataUrl);
    setShowQrSetupModal(true);
  };

  const handleQrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsCompressingQr(true);
    try {
      const compressed = await compressBrandingImage(file, {
        maxDimension: 560,
        maxChars: 200000,
        preserveTransparency: false,
        initialQuality: 0.88
      });
      setQrImageDraft(compressed);
      showFeedback('QR code photo optimized & ready to save!');
    } catch (err: any) {
      showFeedback(err?.message || 'Could not process selected QR image.', 'error');
    } finally {
      setIsCompressingQr(false);
    }
  };

  const handleSaveQrAndUpiSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUpi = upiDraft.trim().slice(0, 120);
    const cleanMerchant = (merchantNameDraft.trim() || 'Shivaji Mobile').slice(0, 100);

    onUpdateShopUpiId(cleanUpi);
    try {
      window.localStorage.setItem(MERCHANT_NAME_STORAGE_KEY, cleanMerchant);
    } catch {
      // ignore localStorage error
    }

    if (onUpdateBrandingSettings) {
      onUpdateBrandingSettings({
        ...DEFAULT_SHOP_BRANDING,
        ...(brandingSettings || {}),
        upiQrImageDataUrl: qrImageDraft,
        authorizedSignatureName: cleanMerchant
      });
    }

    setShowQrSetupModal(false);
    notify('Shop Payment QR & UPI settings saved!', 'success');
    showFeedback('Shop QR code & UPI details synced to receipts and WhatsApp reminders.');
  };

  // Party Modal handlers
  const openNewPartyModal = () => {
    setEditingParty(null);
    setPartyName('');
    setPartyPhone('');
    setPartyType(ledgerTab === 'dealers' ? 'dealer' : 'customer');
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
      setLedgerTab(partyType === 'customer' ? 'customers' : 'dealers');
      setSelectedPartyId(created.id);
      showFeedback(`Added ${created.name} to Khata Book.`);
    }

    setShowPartyModal(false);
  };

  // Add / Edit Entry Modal handlers
  const updateMaalRowsAndTotal = (nextRows: DealerMaalLiyaRow[]) => {
    setMaalRows(nextRows);
    const total = getMaalRowsTotal(nextRows);
    if (total > 0) {
      setEntryAmount(String(total));
    } else if (nextRows.every((r) => !r.rate.trim())) {
      // Allow manual amount editing when no rates are filled
    }
  };

  const openEntryModal = (mode: 'udhaar' | 'payment', existing?: KhataEntry) => {
    const resolvedMode = existing ? existing.entryType : mode;
    const isDealer = isDealerParty(activePartySummary?.party);
    setEditingEntry(existing || null);
    setEntryModalMode(resolvedMode);
    setEntryAmount(
      existing
        ? String(existing.amount)
        : mode === 'payment' && activePartySummary && activePartySummary.balance > 0
          ? String(activePartySummary.balance)
          : ''
    );
    setEntryMode(existing?.paymentMode || 'Cash');
    if (isDealer && resolvedMode === 'udhaar') {
      const parsed = parseMaalLiyaDescription(existing?.description);
      setMaalRows(parsed.rows);
      setMaalOptionalNote(parsed.note);
      setEntryDesc(existing?.description || '');
    } else {
      setMaalRows([makeEmptyMaalRow()]);
      setMaalOptionalNote('');
      setEntryDesc(existing?.description || '');
    }
    setEntryBillNo(existing?.referenceTxId || '');
    setEntryPromiseDate(activePartySummary?.party.dueDate || '');
    setEntryDate(existing ? getLocalDateKey(existing.date) : getLocalDateKey());
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartySummary || !entryModalMode) return;

    const isDealer = isDealerParty(activePartySummary.party);
    const rowsSum = isDealer && entryModalMode === 'udhaar' ? getMaalRowsTotal(maalRows) : 0;
    const parsedManualAmt = parseFloat(entryAmount);
    const amt = !isNaN(parsedManualAmt) && parsedManualAmt > 0 ? parsedManualAmt : rowsSum;
    if (isNaN(amt) || amt <= 0) {
      showFeedback('Enter a valid amount greater than ₹0.', 'error');
      return;
    }

    const now = new Date();
    let entryIso = editingEntry ? editingEntry.date : now.toISOString();
    if (entryDate) {
      const existingDateKey = editingEntry ? getLocalDateKey(editingEntry.date) : getLocalDateKey();
      if (entryDate !== existingDateKey) {
        entryIso = new Date(`${entryDate}T12:00:00`).toISOString();
      }
    }

    const structuredDealerDesc =
      isDealer && entryModalMode === 'udhaar'
        ? buildMaalLiyaDescription(maalRows, maalOptionalNote)
        : '';

    const cleanDescription = (
      isDealer && entryModalMode === 'udhaar'
        ? structuredDealerDesc || 'Parts / Maal purchased on credit'
        : entryDesc.trim() ||
          (isDealer
            ? `Payment paid via ${entryMode}`
            : entryModalMode === 'payment'
              ? `Payment received via ${entryMode}`
              : 'Udhaar / Credit Given')
    ).slice(0, 400);
    const cleanBillNo = entryBillNo.trim().slice(0, 100);
    const cleanPromiseDate = entryPromiseDate.trim();

    if (editingEntry && onUpdateEntry) {
      onUpdateEntry(editingEntry.id, {
        entryType: entryModalMode,
        amount: amt,
        paymentMode: entryModalMode === 'payment' ? entryMode : undefined,
        description: cleanDescription,
        referenceTxId: cleanBillNo || undefined,
        date: entryIso,
        recordedBy: activeUserName
      });
      if (cleanPromiseDate !== (activePartySummary.party.dueDate || '')) {
        onUpdateParty(activePartySummary.party.id, { dueDate: cleanPromiseDate });
      }
      showFeedback(`Updated entry (₹${amt.toLocaleString('en-IN')}).`);
    } else {
      onAddEntry({
        partyId: activePartySummary.party.id,
        partyName: activePartySummary.party.name,
        entryType: entryModalMode,
        amount: amt,
        paymentMode: entryModalMode === 'payment' ? entryMode : undefined,
        description: cleanDescription,
        referenceTxId: cleanBillNo || undefined,
        date: entryIso,
        recordedBy: activeUserName
      });

      if (cleanPromiseDate !== (activePartySummary.party.dueDate || '')) {
        onUpdateParty(activePartySummary.party.id, { dueDate: cleanPromiseDate });
      }

      const isFullySettled =
        entryModalMode === 'payment' &&
        activePartySummary.balance > 0 &&
        activePartySummary.balance - amt <= 0.01;

      showFeedback(
        isDealer
          ? isFullySettled
            ? `₹${amt.toLocaleString('en-IN')} paid (${entryMode}) — Dealer balance settled!`
            : entryModalMode === 'payment'
              ? `₹${amt.toLocaleString('en-IN')} payment diya (${entryMode}) recorded.`
              : `₹${amt.toLocaleString('en-IN')} maal liya added to dealer khata.`
          : isFullySettled
            ? `₹${amt.toLocaleString('en-IN')} received (${entryMode}) — Account settled! Linked bills marked Paid.`
            : entryModalMode === 'payment'
              ? `₹${amt.toLocaleString('en-IN')} payment recorded (${entryMode}).`
              : `₹${amt.toLocaleString('en-IN')} udhaar added.`
      );
    }

    setEntryModalMode(null);
    setEditingEntry(null);
  };

  // Editable WhatsApp Reminder Modal opener
  const openEditableReminderModal = () => {
    if (!activePartySummary) return;
    setReminderText(buildStructuredReminderMessage(activePartySummary));
    setCopiedReminder(false);
    setReminderImgStatus('');
    setShowReminderModal(true);
  };

  // 1-Click Direct WhatsApp Reminder (uses navigator.share + canShare image+text if supported, else wa.me)
  const handleQuickWhatsAppReminder = async (summary: PartySummaryItem) => {
    let targetPhone = summary.party.phone;
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { canShare?: (d?: ShareData) => boolean }) : null;
    const supportsNativeShare = Boolean(nav && typeof nav.share === 'function' && typeof nav.canShare === 'function');

    if (!supportsNativeShare && !isValidWhatsAppPhone(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit mobile number to send this payment reminder directly on WhatsApp.',
        initialValue: targetPhone,
        confirmLabel: 'Send Reminder'
      });
      if (!entered) return;
      targetPhone = entered;
    }

    const message = buildStructuredReminderMessage(summary);
    setQuickReminderPartyId(summary.party.id);
    setQuickReminderBusyId(summary.party.id);

    try {
      await new Promise((resolve) => window.setTimeout(resolve, 140));
      const res = await shareKhataReminderNativeOrWhatsApp({
        elementId: 'shivaji-khata-quick-receipt',
        fileName: `Shivaji_Mobile_Khata_${summary.party.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`,
        phone: targetPhone,
        text: message,
        title: `Shivaji Mobile — Payment Reminder (${summary.party.name})`
      });
      if (res.method !== 'cancelled') {
        notify(res.message, 'success');
        showFeedback(res.message);
      }
    } catch (err: any) {
      // Fallback to direct wa.me text if image render fails
      openSafeUrl(buildWhatsAppTextUrl(targetPhone, message));
      showFeedback(err?.message || 'Opened WhatsApp reminder directly.', 'success');
    } finally {
      setQuickReminderBusyId(null);
    }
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

  const handlePrintStatement = (targetSummary?: PartySummaryItem) => {
    const summary = targetSummary || activePartySummary;
    if (!summary) return;
    const { party, totalUdhaar, totalPaid, balance, entries } = summary;

    const sortedChrono = [...entries].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    let running = 0;
    const rows = sortedChrono
      .map((e) => {
        running += e.entryType === 'udhaar' ? e.amount : -e.amount;
        return { ...e, runningBalance: Math.round(running * 100) / 100 };
      })
      .reverse();

    const rowsHtml = rows
      .map(
        (row) => `
        <tr>
          <td>${escapeHtml(formatDateTime(row.date))}</td>
          <td>${escapeHtml(row.description)}${row.referenceTxId ? ` (Bill #${escapeHtml(row.referenceTxId)})` : ''}${row.paymentMode ? ` (${escapeHtml(row.paymentMode)})` : ''}</td>
          <td style="text-align:right;color:#b91c1c;">${row.entryType === 'udhaar' ? `₹${row.amount.toLocaleString('en-IN')}` : '-'}</td>
          <td style="text-align:right;color:#15803d;">${row.entryType === 'payment' ? `₹${row.amount.toLocaleString('en-IN')}` : '-'}</td>
          <td style="text-align:right;font-weight:700;">₹${row.runningBalance.toLocaleString('en-IN')}</td>
        </tr>
      `
      )
      .join('');

    const qrBlockHtml = uploadedQrDataUrl
      ? `
        <div style="display:flex;align-items:center;gap:14px;margin-top:18px;padding:12px;border:1px solid #d1d5db;border-radius:10px;">
          <img src="${uploadedQrDataUrl}" alt="Shop Payment QR" style="width:96px;height:96px;object-fit:contain;border:1px solid #e5e7eb;border-radius:8px;padding:4px;" />
          <div style="font-size:12px;">
            <div style="font-weight:700;font-size:13px;">SCAN TO PAY — ${escapeHtml(effectiveMerchantName)}</div>
            ${balance > 0 ? `<div style="color:#b91c1c;font-weight:700;margin-top:4px;">Pending Due: ₹${balance.toLocaleString('en-IN')}</div>` : ''}
            ${effectiveUpiId ? `<div style="margin-top:3px;font-family:monospace;">UPI ID: ${escapeHtml(effectiveUpiId)}</div>` : ''}
          </div>
        </div>
      `
      : '';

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
        <div class="sub">Main Road, Chhatarpur Chowk, Bagdona • Generated on ${escapeHtml(new Date().toLocaleString('en-IN'))}${effectiveUpiId ? ` • UPI: ${escapeHtml(effectiveUpiId)}` : ''}</div>
        <div class="meta">
          <div>
            <strong>Party:</strong> ${escapeHtml(party.name)}<br/>
            ${party.shopName ? `<strong>Shop:</strong> ${escapeHtml(party.shopName)}<br/>` : ''}
            <strong>Mobile:</strong> ${escapeHtml(party.phone || 'N/A')}
          </div>
          <div style="text-align:right;">
            <strong>Account Type:</strong> ${escapeHtml(party.partyType)}<br/>
            ${party.dueDate ? `<strong>Due Date:</strong> ${escapeHtml(formatShortDate(party.dueDate))}<br/>` : ''}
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
          <div>Total Billed: <strong>₹${totalUdhaar.toLocaleString('en-IN')}</strong></div>
          <div>Total Paid: <strong>₹${totalPaid.toLocaleString('en-IN')}</strong></div>
          <div>Pending Due: <strong>₹${Math.max(0, balance).toLocaleString('en-IN')}</strong></div>
        </div>
        ${qrBlockHtml}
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
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* OkCredit-Style Top Summary Cards (Total Lena Hai, Total Dena Hai, Overdue Count, Shop QR & UPI Setup) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => setLedgerTab('customers')}
          className={`text-left bg-white dark:bg-[#111827] border rounded-xl p-3 transition-colors cursor-pointer ${
            ledgerTab === 'customers'
              ? 'border-emerald-400 dark:border-emerald-500/60'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            Total Lena Hai (Customers)
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            ₹{kpiStats.totalLenaHai.toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpiStats.lenaCount} pending customer{kpiStats.lenaCount === 1 ? '' : 's'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLedgerTab('dealers')}
          className={`text-left bg-white dark:bg-[#111827] border rounded-xl p-3 transition-colors cursor-pointer ${
            ledgerTab === 'dealers'
              ? 'border-amber-400 dark:border-amber-500/60'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            Total Dena Hai (Dealers)
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
            ₹{kpiStats.totalDenaHai.toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpiStats.denaCount} pending dealer{kpiStats.denaCount === 1 ? '' : 's'} / shop
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('due_overdue')}
          className="text-left bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-500/50 rounded-xl p-3 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Overdue / Due Today
            </span>
            {kpiStats.overdueOrTodayCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-bold font-mono">
                Action
              </span>
            )}
          </div>
          <div
            className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums ${
              kpiStats.overdueOrTodayCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-800 dark:text-slate-200'
            }`}
          >
            {kpiStats.overdueOrTodayCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Today Wasooli: ₹{kpiStats.todayCollected.toLocaleString('en-IN')}
          </div>
        </button>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Shop Payment QR & UPI
            </div>
            <div className="mt-1 text-xs font-mono font-semibold text-slate-900 dark:text-white truncate">
              {effectiveUpiId || 'UPI not set'}
            </div>
            <button
              type="button"
              onClick={openQrSetupModal}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <QrCode size={12} />
              <span>{uploadedQrDataUrl ? 'Manage Shop QR & UPI' : 'Shop QR & UPI Setup'}</span>
            </button>
          </div>
          {uploadedQrDataUrl ? (
            <button
              type="button"
              onClick={openQrSetupModal}
              title="View or replace uploaded Shop QR"
              className="w-12 h-12 rounded-lg bg-white border border-slate-200 p-0.5 shrink-0 overflow-hidden cursor-pointer"
            >
              <img
                src={uploadedQrDataUrl}
                alt="Shop QR"
                className="w-full h-full object-contain"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={openQrSetupModal}
              title="Upload Shop Payment QR"
              className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-blue-600 shrink-0 cursor-pointer"
            >
              <QrCode size={18} />
            </button>
          )}
        </div>
      </div>

      {/* Header Action Bar: OkCredit Ledger Tabs + Shop QR & UPI Setup + Sheet Link + Add Party */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 overflow-hidden">
        {/* Segmented Tabs: Customers (Lena Hai) vs Dealers / Suppliers (Dena Hai) */}
        <div className="grid grid-cols-2 sm:inline-flex items-stretch sm:items-center gap-1 bg-slate-100 dark:bg-[#090D16] p-1 rounded-xl border border-slate-200 dark:border-slate-800 w-full sm:w-auto max-w-full overflow-hidden">
          <button
            type="button"
            onClick={() => {
              setLedgerTab('customers');
              setSelectedPartyId(null);
            }}
            className={`min-w-0 flex items-center justify-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer text-center leading-tight sm:whitespace-nowrap ${
              ledgerTab === 'customers'
                ? 'theme-accent-btn shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Users size={14} className="shrink-0" />
            <span className="min-w-0">
              Customers <span className="block sm:inline">(Lena Hai)</span>
            </span>
            <span className="font-mono text-[10px] opacity-90 shrink-0">({kpiStats.lenaCount})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLedgerTab('dealers');
              setSelectedPartyId(null);
            }}
            className={`min-w-0 flex items-center justify-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer text-center leading-tight sm:whitespace-nowrap ${
              ledgerTab === 'dealers'
                ? 'theme-accent-btn shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Store size={14} className="shrink-0" />
            <span className="min-w-0">
              Dealers / Suppliers <span className="block sm:inline">(Dena Hai)</span>
            </span>
            <span className="font-mono text-[10px] opacity-90 shrink-0">({kpiStats.denaCount})</span>
          </button>
        </div>

        {/* Utility Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={openQrSetupModal}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-full border border-blue-200 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            <QrCode size={14} />
            <span>Shop QR & UPI Setup</span>
          </button>

          <button
            type="button"
            onClick={() => openSafeUrl(getOpenableKhataSheetUrl().url)}
            title="Open Khata Auto-Backup Google Sheet (Shivaji_Mobile_Khata_Udhaar)"
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet size={13} />
            <span>Open Khata Sheet</span>
            <ExternalLink size={11} className="opacity-70" />
          </button>

          <button
            type="button"
            onClick={openNewPartyModal}
            className="theme-accent-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer whitespace-nowrap shadow-sm active:scale-[0.98]"
          >
            <UserPlus size={14} />
            <span>Add {ledgerTab === 'dealers' ? 'Dealer' : 'Customer'}</span>
          </button>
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
          {/* Search & OkCredit Filter Pills */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="relative">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  ledgerTab === 'dealers'
                    ? 'Search dealer, shopkeeper, mobile or item...'
                    : 'Search customer, mobile, address or item...'
                }
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-full pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            {/* Filter Pills: All | Due Today / Overdue | Upcoming | Settled */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All', count: tabFilterCounts.all },
                  { id: 'due_overdue', label: 'Due Today / Overdue', count: tabFilterCounts.due_overdue, isAlert: true },
                  { id: 'upcoming', label: 'Upcoming', count: tabFilterCounts.upcoming },
                  { id: 'settled', label: 'Settled', count: tabFilterCounts.settled }
                ] as const
              ).map((pill) => {
                const isActive = statusFilter === pill.id;
                const hasRedBadge = 'isAlert' in pill && pill.isAlert && pill.count > 0;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full transition-all cursor-pointer border tabular-nums ${
                      isActive
                        ? 'theme-accent-btn border-transparent font-bold shadow-sm'
                        : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                        hasRedBadge
                          ? 'bg-rose-600 text-white'
                          : isActive
                            ? 'bg-black/15 text-current'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Parties Cards List */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[580px] overflow-y-auto">
            {filteredParties.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Wallet size={28} className="mx-auto text-slate-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {statusFilter === 'due_overdue'
                    ? 'No overdue or due-today accounts!'
                    : statusFilter === 'settled'
                      ? 'No settled accounts yet'
                      : `No ${ledgerTab === 'dealers' ? 'dealer / supplier' : 'customer'} accounts found`}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {statusFilter !== 'all'
                    ? 'Try switching filter pills or adding a new account.'
                    : 'Add a customer or dealer account to track udhaar, due dates, and WhatsApp QR reminders.'}
                </p>
                {statusFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full theme-accent-btn text-xs font-bold cursor-pointer"
                  >
                    Show All ({tabFilterCounts.all})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openNewPartyModal}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Add First {ledgerTab === 'dealers' ? 'Dealer' : 'Customer'}</span>
                  </button>
                )}
              </div>
            ) : (
              filteredParties.map((summary) => {
                const { party, balance, entryCount, isOverdue, isDueToday } = summary;
                const isSelected = selectedPartyId === party.id;
                const isQuickBusy = quickReminderBusyId === party.id;

                return (
                  <div
                    key={party.id}
                    onClick={() => {
                      setSelectedPartyId(party.id);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPartyId(party.id);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50 dark:bg-blue-500/15' : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {party.name}
                          </span>
                          {isOverdue && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300 shrink-0">
                              Overdue
                            </span>
                          )}
                          {isDueToday && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300 shrink-0">
                              Due Today
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          <span>{party.phone || 'No phone'}</span>
                          {party.shopName ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{party.shopName}</span>
                            </>
                          ) : null}
                          {party.dueDate && balance > 0 ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className={isOverdue || isDueToday ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                                Promise: {formatShortDate(party.dueDate)}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-start gap-2 shrink-0">
                        <div className="text-right">
                          <div
                            className={`text-sm font-bold font-mono tabular-nums ${
                              balance > 0
                                ? 'text-rose-700 dark:text-rose-400'
                                : balance < 0
                                  ? 'text-teal-700 dark:text-teal-300'
                                  : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            ₹{Math.abs(balance).toLocaleString('en-IN')}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {balance > 0
                              ? party.partyType === 'customer'
                                ? 'Lena Hai'
                                : 'Dena Hai'
                              : balance < 0
                                ? 'Advance'
                                : 'Settled'}{' '}
                            · {entryCount}
                          </div>
                        </div>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const ok = await confirmAction({
                                title: 'Delete Khata Party?',
                                message: `Permanently delete "${party.name}" and all ${entryCount} linked Khata entries? This removes them from local SQLite & Firebase Firestore, updates Cash Galla totals, and syncs to Google Sheets.`,
                                confirmLabel: 'Delete Party',
                                destructive: true
                              });
                              if (ok) {
                                onDeleteParty(party.id);
                                if (selectedPartyId === party.id) {
                                  setSelectedPartyId(null);
                                }
                                showFeedback(`"${party.name}" deleted permanently.`);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-slate-200 dark:border-slate-800 hover:border-rose-500/40 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                            title="Delete Khata party & all entries"
                            aria-label={`Delete ${party.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Quick Action Buttons on every party card with pending balance (> 0) */}
                    {balance > 0 && (
                      <div
                        className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setReceiptPreviewPartyId(party.id)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <Receipt size={13} className="text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>View / Share Receipt</span>
                        </button>

                        <button
                          type="button"
                          disabled={isQuickBusy}
                          onClick={() => handleQuickWhatsAppReminder(summary)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-emerald-800 dark:text-[#25D366] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <MessageCircle size={13} className="shrink-0" />
                          <span>{isQuickBusy ? 'Preparing...' : 'WhatsApp Reminder'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Selected Party Ledger Detail */}
        <div
          className={`lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[440px] ${
            selectedPartyId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activePartySummary ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
              <Wallet size={32} className="text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Select a party to view ledger
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Choose any customer or dealer on the left to add/edit udhaar, record partial payments, view the QR payment receipt, or send a 1-click WhatsApp reminder.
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
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {activePartySummary.party.phone && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Phone size={11} />
                            {activePartySummary.party.phone}
                          </span>
                        )}
                        {activePartySummary.party.shopName && (
                          <span className="inline-flex items-center gap-1">
                            <Building2 size={11} />
                            {activePartySummary.party.shopName}
                          </span>
                        )}
                        {activePartySummary.party.dueDate && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono ${
                              activePartySummary.isDueTodayOrOverdue
                                ? 'text-rose-700 dark:text-rose-400 font-bold'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Calendar size={11} />
                            Due {formatShortDate(activePartySummary.party.dueDate)}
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
                      onClick={() => handlePrintStatement(activePartySummary)}
                      className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                      title="Print Khata statement"
                    >
                      <Printer size={14} />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          const p = activePartySummary.party;
                          const ok = await confirmAction({
                            title: 'Delete Khata Party?',
                            message: `Permanently delete "${p.name}" and all ${activePartySummary.entryCount} linked Khata entries? This removes them from local SQLite & Firebase Firestore, updates Cash Galla totals, and syncs to Google Sheets.`,
                            confirmLabel: 'Delete Party',
                            destructive: true
                          });
                          if (ok) {
                            onDeleteParty(p.id);
                            setSelectedPartyId(null);
                            showFeedback('Account deleted permanently.');
                          }
                        }}
                        className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                        title="Delete party & all entries"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Balance Summary & Primary Action Buttons */}
                {isDealerParty(activePartySummary.party) ? (
                  <div className="space-y-3 pt-1">
                    {/* Clear Dealer Totals Row */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl p-2.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                          Total Maal Liya
                        </div>
                        <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
                          ₹{activePartySummary.totalUdhaar.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="rounded-xl p-2.5 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                          Total Diya
                        </div>
                        <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                          ₹{activePartySummary.totalPaid.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div
                        className={`rounded-xl p-2.5 border ${
                          activePartySummary.balance > 0
                            ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/40'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-semibold uppercase tracking-wide ${
                            activePartySummary.balance > 0
                              ? 'text-amber-800 dark:text-amber-300'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {activePartySummary.balance > 0
                            ? 'Baaki Dena'
                            : activePartySummary.balance < 0
                              ? 'Advance'
                              : 'Settled'}
                        </div>
                        <div
                          className={`mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums ${
                            activePartySummary.balance > 0
                              ? 'text-amber-800 dark:text-amber-300'
                              : activePartySummary.balance < 0
                                ? 'text-teal-700 dark:text-teal-300'
                                : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          ₹{Math.abs(activePartySummary.balance).toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>

                    {/* Dealer Action Row */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openEntryModal('udhaar')}
                        className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                      >
                        <Plus size={14} />
                        <span>Maal Liya</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEntryModal('payment')}
                        className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                      >
                        <ArrowDownLeft size={14} />
                        <span>- Payment Diya</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDealerStatementBusy}
                        onClick={() => handleDownloadDealerStatementPng(activePartySummary)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Download size={14} />
                        <span>{isDealerStatementBusy ? 'Saving...' : 'Download PNG Statement'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWhatsAppDealerStatement(activePartySummary)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-[#25D366] hover:bg-[#20BD5A] text-[#0F1117] text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <MessageCircle size={14} />
                        <span>WhatsApp Share</span>
                      </button>
                    </div>
                  </div>
                ) : (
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
                      <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 font-mono tabular-nums">
                        <div>Billed: ₹{activePartySummary.totalUdhaar.toLocaleString('en-IN')}</div>
                        <div>Paid: ₹{activePartySummary.totalPaid.toLocaleString('en-IN')}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openEntryModal('udhaar')}
                        className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ArrowUpRight size={14} />
                        <span>Udhaar Given (+)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEntryModal('payment')}
                        className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ArrowDownLeft size={14} />
                        <span>Payment Received (-)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiptPreviewPartyId(activePartySummary.party.id)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Receipt size={14} />
                        <span>Receipt & QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={openEditableReminderModal}
                        className="flex items-center gap-1.5 px-3 py-2 bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-emerald-800 dark:text-[#25D366] text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <MessageCircle size={14} />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Statement Table */}
              <div className="flex-1 overflow-x-auto max-h-[450px] overflow-y-auto">
                {activePartyStatement.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {isDealerParty(activePartySummary.party)
                      ? 'No purchases or payments yet. Use "+ Maal Liya" or "- Payment Diya" above.'
                      : 'No udhaar or payment entries yet. Use "Udhaar Given (+)" or "Payment Received (-)" above.'}
                  </div>
                ) : isDealerParty(activePartySummary.party) ? (
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-100/95 dark:bg-[#090D16] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Date</th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Type</th>
                        <th className="py-2.5 px-3 font-medium">Item Note</th>
                        <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Amount</th>
                        <th className="py-2.5 px-2 w-16 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {activePartyStatement.map((entry) => {
                        const isPurchase = entry.entryType === 'udhaar';
                        return (
                          <tr key={entry.id} className="hover:bg-slate-100/70 dark:hover:bg-slate-800/60">
                            <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {formatShortStatementDate(entry.date)}
                            </td>
                            <td className="py-2.5 px-3 align-top whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  isPurchase
                                    ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                    : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {isPurchase ? '+ Maal Liya' : `- Paid${entry.paymentMode ? ` (${entry.paymentMode})` : ''}`}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 align-top">
                              <div className="font-medium text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed">
                                {entry.description}
                              </div>
                              {entry.referenceTxId && (
                                <span className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                                  <Hash size={9} />
                                  {entry.referenceTxId}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                              <div
                                className={`font-mono tabular-nums font-bold ${
                                  isPurchase
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {isPurchase ? '+' : '-'}₹{entry.amount.toLocaleString('en-IN')}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                Bal: ₹{entry.runningBalance.toLocaleString('en-IN')}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 align-top text-right">
                              <div className="inline-flex items-center gap-1">
                                {onUpdateEntry && (
                                  <button
                                    type="button"
                                    onClick={() => openEntryModal(entry.entryType, entry)}
                                    className="p-1 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                                    title="Edit entry"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await confirmAction({
                                        title: isPurchase ? 'Delete Maal Liya Entry?' : 'Delete Payment Diya Entry?',
                                        message: `Permanently delete this ₹${entry.amount.toLocaleString('en-IN')} ${isPurchase ? 'Maal Liya' : 'Payment Diya'} entry (${entry.description || 'Khata entry'}) for "${activePartySummary.party.name}"? This removes it from local SQLite & Firebase Firestore and recalculates the dealer balance.`,
                                        confirmLabel: 'Delete Entry',
                                        destructive: true
                                      });
                                      if (ok) {
                                        onDeleteEntry(entry.id);
                                        showFeedback('Entry removed.');
                                      }
                                    }}
                                    className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                    title="Delete entry"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-100/90 dark:bg-[#090D16] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Date & Details</th>
                        <th className="py-2.5 px-3 font-medium text-right">Udhaar (+)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Paid (-)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Balance</th>
                        <th className="py-2.5 px-2 w-16 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {activePartyStatement.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-100/70 dark:hover:bg-slate-800/60">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span>{entry.description}</span>
                              {entry.referenceTxId && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                                  <Hash size={9} />
                                  {entry.referenceTxId}
                                </span>
                              )}
                            </div>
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
                          <td className="py-2.5 px-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              {onUpdateEntry && (
                                <button
                                  type="button"
                                  onClick={() => openEntryModal(entry.entryType, entry)}
                                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                                  title="Edit entry"
                                >
                                  <Edit3 size={13} />
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await confirmAction({
                                      title: entry.entryType === 'udhaar' ? 'Delete Udhaar Entry?' : 'Delete Payment / Vasooli Entry?',
                                      message: `Permanently delete this ₹${entry.amount.toLocaleString('en-IN')} ${entry.entryType === 'udhaar' ? 'Udhaar' : 'Vasooli'} entry (${entry.description || 'Khata entry'}) for "${activePartySummary.party.name}"? This removes it from local SQLite & Firebase Firestore, recalculates the party balance and Cash Galla total, and syncs to Google Sheets.`,
                                      confirmLabel: 'Delete Entry',
                                      destructive: true
                                    });
                                    if (ok) {
                                      onDeleteEntry(entry.id);
                                      showFeedback('Entry removed.');
                                    }
                                  }}
                                  className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                  title="Delete entry"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </td>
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

      {/* SHOP QR CODE & UPI SETUP MODAL */}
      {showQrSetupModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <QrCode size={16} className="text-blue-600 dark:text-blue-400" />
                <span>Shop Payment QR & UPI Setup</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowQrSetupModal(false)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveQrAndUpiSettings} className="p-4 space-y-4 text-xs">
              {/* QR Photo Upload + Preview */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      Shop Payment QR Code Photo
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Upload PhonePe / GPay / Paytm / BharatPe QR (auto-compressed &lt;200KB)
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-3.5">
                  <div className="w-36 h-36 rounded-xl bg-white border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center p-2 overflow-hidden shrink-0">
                    {qrImageDraft ? (
                      <img
                        src={qrImageDraft}
                        alt="Uploaded Shop Payment QR Preview"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-slate-400 space-y-1">
                        <QrCode size={32} className="mx-auto opacity-60" />
                        <div className="text-[10px]">No QR uploaded</div>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 w-full space-y-2">
                    <input
                      ref={qrFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleQrFileSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isCompressingQr}
                      onClick={() => qrFileInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={14} />
                      <span>
                        {isCompressingQr
                          ? 'Optimizing QR...'
                          : qrImageDraft
                            ? 'Replace QR Photo'
                            : 'Upload QR from Gallery'}
                      </span>
                    </button>

                    {qrImageDraft && (
                      <>
                        <button
                          type="button"
                          onClick={() => setQrImageDraft('')}
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 font-semibold text-xs cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>Remove QR Image</span>
                        </button>
                        <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 text-center">
                          Ready (~{Math.max(1, Math.round((qrImageDraft.length * 0.75) / 1024))} KB)
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Plain UPI ID & Merchant Name */}
              <div className="space-y-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">
                    Shop UPI ID (Plain Text Only)
                  </label>
                  <input
                    type="text"
                    value={upiDraft}
                    onChange={(e) => setUpiDraft(e.target.value)}
                    placeholder="e.g. shivajimobile@ybl"
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">
                    Merchant Name
                  </label>
                  <input
                    type="text"
                    value={merchantNameDraft}
                    onChange={(e) => setMerchantNameDraft(e.target.value)}
                    placeholder="Shivaji Mobile"
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQrSetupModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-xl cursor-pointer font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer"
                >
                  Save QR & UPI
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / EDIT PARTY MODAL */}
      {showPartyModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingParty ? 'Edit Khata Account' : 'New Khata Account'}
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
                  className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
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
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Ledger Category</label>
                  <select
                    value={partyType}
                    onChange={(e) => setPartyType(e.target.value as KhataPartyType)}
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="customer">Customer (Lena Hai)</option>
                    <option value="dealer">Dealer / Supplier (Dena Hai)</option>
                    <option value="shopkeeper">Other Shopkeeper (Dena Hai)</option>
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
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Collection / Promise Date</label>
                  <input
                    type="date"
                    value={partyDueDate}
                    onChange={(e) => setPartyDueDate(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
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
                  className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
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
                        className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 dark:text-slate-400 mb-1">Item / Repair Note</label>
                      <input
                        type="text"
                        value={openingDesc}
                        onChange={(e) => setOpeningDesc(e.target.value)}
                        placeholder="e.g. Folder + Charger"
                        className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPartyModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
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

      {/* ADD / EDIT ENTRY MODAL (Udhaar/+ Maal Liya vs Payment Received/- Payment Diya) */}
      {entryModalMode && activePartySummary && (() => {
        const isDealer = isDealerParty(activePartySummary.party);
        const isDealerMaalLiya = isDealer && entryModalMode === 'udhaar';
        const liveMaalTotal = isDealerMaalLiya ? getMaalRowsTotal(maalRows) : 0;
        const liveMaalDesc = isDealerMaalLiya ? buildMaalLiyaDescription(maalRows, maalOptionalNote) : '';
        return (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <div
            className={`bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl ${
              isDealerMaalLiya ? 'max-w-xl' : 'max-w-md'
            }`}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingEntry
                  ? `Edit Entry — ${activePartySummary.party.name}`
                  : isDealer
                    ? entryModalMode === 'payment'
                      ? `- Payment Diya (Paid) — ${activePartySummary.party.name}`
                      : `+ Maal Liya (Purchase / Credit) — ${activePartySummary.party.name}`
                    : entryModalMode === 'payment'
                      ? `Payment Received (-) — ${activePartySummary.party.name}`
                      : `Udhaar Given (+) — ${activePartySummary.party.name}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEntryModalMode(null);
                  setEditingEntry(null);
                }}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-4 space-y-3.5 text-xs">
              {/* Toggle Udhaar/Maal Liya vs Payment Received/Payment Diya */}
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-[#111827] p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEntryModalMode('udhaar')}
                  className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    entryModalMode === 'udhaar'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ArrowUpRight size={14} />
                  <span>{isDealer ? '+ Maal Liya' : 'Udhaar Given (+)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEntryModalMode('payment')}
                  className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    entryModalMode === 'payment'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ArrowDownLeft size={14} />
                  <span>{isDealer ? '- Payment Diya' : 'Payment Received (-)'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-slate-500 dark:text-slate-400">
                  {isDealer ? 'Current Baaki Dena' : 'Current Pending Balance'}
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  ₹{activePartySummary.balance.toLocaleString('en-IN')}
                </span>
              </div>

              <div className={isDealer ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    {isDealer
                      ? entryModalMode === 'payment'
                        ? 'Amount Paid (₹) *'
                        : 'Purchase Amount (₹) *'
                      : entryModalMode === 'payment'
                        ? 'Amount Received (₹) *'
                        : 'Udhaar Amount (₹) *'}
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
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2.5 text-base font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                {isDealer && (
                  <div>
                    <label className="block text-slate-500 dark:text-slate-400 mb-1">Date *</label>
                    <input
                      type="date"
                      required
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              {entryModalMode === 'payment' && activePartySummary.balance > 0 && !editingEntry && (
                <div className="-mt-1.5 flex items-center gap-1.5 flex-wrap">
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
                      className="px-2 py-1 bg-slate-50 dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}

              {entryModalMode === 'payment' && (
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    {isDealer ? 'Mode (Cash / UPI / Bank)' : 'Payment Mode'}
                  </label>
                  <div className={`grid gap-1.5 ${isDealer ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
                    {(isDealer
                      ? (['Cash', 'UPI', 'Bank Transfer'] as KhataPaymentMode[])
                      : (['Cash', 'UPI', 'Bank Transfer', 'Card'] as KhataPaymentMode[])
                    ).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEntryMode(mode)}
                        className={`py-2 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          entryMode === mode
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-50 dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {mode === 'Bank Transfer' && isDealer ? 'Bank' : mode}
                      </button>
                    ))}
                  </div>
                  {!isDealer && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Cash payments automatically add to Today's Daily Galla drawer balance.
                    </p>
                  )}
                </div>
              )}

              {isDealerMaalLiya ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-slate-600 dark:text-slate-300 font-semibold">
                      Items List (Optional — auto-fills total)
                    </label>
                    {liveMaalTotal > 0 && (
                      <span className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        Items Total: ₹{formatMaalNum(liveMaalTotal)}
                      </span>
                    )}
                  </div>

                  {/* Column labels on desktop */}
                  <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    <div className="col-span-5">Item Name</div>
                    <div className="col-span-2">Qty</div>
                    <div className="col-span-2">Rate (₹)</div>
                    <div className="col-span-2 text-right">Total</div>
                    <div className="col-span-1" />
                  </div>

                  <div className="space-y-2">
                    {maalRows.map((row, idx) => {
                      const q = Math.max(0, parseFloat(row.qty) || 0);
                      const r = Math.max(0, parseFloat(row.rate) || 0);
                      const lineTotal = Math.round(q * r * 100) / 100;
                      return (
                        <div
                          key={row.id}
                          className="p-2 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 grid grid-cols-12 gap-2 items-center"
                        >
                          <div className="col-span-12 sm:col-span-5">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) => {
                                const next = maalRows.map((it) =>
                                  it.id === row.id ? { ...it, name: e.target.value } : it
                                );
                                setMaalRows(next);
                              }}
                              placeholder={idx === 0 ? 'e.g. Folder Y20' : 'Item name'}
                              className="w-full bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="col-span-3 sm:col-span-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.qty}
                              onChange={(e) => {
                                const next = maalRows.map((it) =>
                                  it.id === row.id ? { ...it, qty: e.target.value } : it
                                );
                                updateMaalRowsAndTotal(next);
                              }}
                              placeholder="Qty"
                              aria-label="Qty"
                              className="w-full bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.rate}
                              onChange={(e) => {
                                const next = maalRows.map((it) =>
                                  it.id === row.id ? { ...it, rate: e.target.value } : it
                                );
                                updateMaalRowsAndTotal(next);
                              }}
                              placeholder="Rate ₹"
                              aria-label="Rate"
                              className="w-full bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-2 text-right font-mono font-bold text-xs text-slate-800 dark:text-slate-100 tabular-nums">
                            {lineTotal > 0 ? `₹${formatMaalNum(lineTotal)}` : '—'}
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                if (maalRows.length === 1) {
                                  const reset = [makeEmptyMaalRow()];
                                  setMaalRows(reset);
                                  return;
                                }
                                const next = maalRows.filter((it) => it.id !== row.id);
                                updateMaalRowsAndTotal(next);
                              }}
                              title="Remove item"
                              aria-label="Remove item"
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setMaalRows((prev) => [...prev, makeEmptyMaalRow()])}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-blue-400 dark:border-blue-500/60 bg-blue-50/70 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Add Another Item</span>
                  </button>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-slate-500 dark:text-slate-400">
                        Extra / Lump-Sum Note (Optional)
                      </label>
                      <span
                        className={`text-[10px] font-mono ${
                          liveMaalDesc.length > 400
                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {liveMaalDesc.length}/400
                      </span>
                    </div>
                    <input
                      type="text"
                      value={maalOptionalNote}
                      onChange={(e) => setMaalOptionalNote(e.target.value)}
                      placeholder="Optional remark or lump-sum note"
                      className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    {isDealer ? 'Note (Optional)' : 'Item / Repair Note'}
                  </label>
                  <input
                    type="text"
                    value={entryDesc}
                    onChange={(e) => setEntryDesc(e.target.value)}
                    placeholder={
                      isDealer
                        ? 'e.g. Cash paid to boy / PhonePe UPI ref'
                        : entryModalMode === 'payment'
                          ? 'e.g. Part UPI received'
                          : 'e.g. Vivo Y20 Folder + Tempered'
                    }
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              {!isDealer ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 dark:text-slate-400 mb-1">
                        Collection / Promise Date
                      </label>
                      <input
                        type="date"
                        value={entryPromiseDate}
                        onChange={(e) => setEntryPromiseDate(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 dark:text-slate-400 mb-1">
                        Bill No Reference (Optional)
                      </label>
                      <input
                        type="text"
                        value={entryBillNo}
                        onChange={(e) => setEntryBillNo(e.target.value)}
                        placeholder="e.g. INV-1042"
                        className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-500 dark:text-slate-400 mb-1">Entry Date</label>
                    <input
                      type="date"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    Bill / Slip No (Optional)
                  </label>
                  <input
                    type="text"
                    value={entryBillNo}
                    onChange={(e) => setEntryBillNo(e.target.value)}
                    placeholder="e.g. W-104"
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEntryModalMode(null);
                    setEditingEntry(null);
                  }}
                  className="px-4 py-2 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 font-bold rounded-lg cursor-pointer ${
                    entryModalMode === 'payment'
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {editingEntry
                    ? 'Update Entry'
                    : isDealer
                      ? entryModalMode === 'payment'
                        ? 'Save Payment Diya'
                        : 'Save Maal Liya'
                      : entryModalMode === 'payment'
                        ? 'Save Payment'
                        : 'Save Udhaar'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* VIEW / SHARE RECEIPT MODAL (Existing Shivaji Mobile Receipt Layout + Uploaded QR Code) */}
      {receiptPreviewSummary && (() => {
        const cardData = buildKhataReceiptCardData(receiptPreviewSummary);
        const reminderMsg = buildStructuredReminderMessage(receiptPreviewSummary);
        const safeFileName = `Shivaji_Mobile_Khata_${receiptPreviewSummary.party.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;

        const handleShareReceiptImage = async () => {
          setIsBusyReceiptAction(true);
          try {
            const res = await shareElementViaSystemSheet({
              elementId: 'shivaji-khata-preview-capture',
              fileName: safeFileName,
              text: reminderMsg,
              title: `${shopName} — Khata Receipt (${receiptPreviewSummary.party.name})`
            });
            if (res.method !== 'cancelled') {
              notify(res.message, 'success');
              showFeedback(res.message);
            }
          } catch (err: any) {
            showFeedback(err?.message || 'Could not share receipt image.', 'error');
          } finally {
            setIsBusyReceiptAction(false);
          }
        };

        const handleWhatsAppReceiptDirect = async () => {
          let targetPhone = receiptPreviewSummary.party.phone;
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
          setIsBusyReceiptAction(true);
          try {
            const res = await shareElementAsWhatsAppImage({
              elementId: 'shivaji-khata-preview-capture',
              fileName: safeFileName,
              phone: targetPhone,
              text: reminderMsg,
              title: `${shopName} — Khata Receipt`
            });
            if (res.method !== 'cancelled') {
              notify(res.message, 'success');
              showFeedback(res.message);
            }
          } catch (err: any) {
            showFeedback(err?.message || 'Could not generate receipt image.', 'error');
          } finally {
            setIsBusyReceiptAction(false);
          }
        };

        const handleDownloadReceiptPng = async () => {
          setIsBusyReceiptAction(true);
          try {
            await downloadElementAsPng({
              elementId: 'shivaji-khata-preview-capture',
              fileName: safeFileName
            });
            notify('HD Receipt PNG saved!', 'success');
          } catch (err: any) {
            showFeedback(err?.message || 'Could not download receipt PNG.', 'error');
          } finally {
            setIsBusyReceiptAction(false);
          }
        };

        return (
          <>
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
              <div className="bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                      <Receipt size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>Khata Payment Receipt — {receiptPreviewSummary.party.name}</span>
                    </h3>
                    {!uploadedQrDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setReceiptPreviewPartyId(null);
                          openQrSetupModal();
                        }}
                        className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        + Upload Shop Payment QR Code to embed it on receipts
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceiptPreviewPartyId(null)}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X size={17} />
                  </button>
                </div>

                {/* Live Scaled Preview of Exact Shivaji Mobile Receipt Card */}
                <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950 p-3 flex justify-center">
                  <div className="w-full overflow-x-auto flex justify-center">
                    <div className="origin-top scale-[0.46] sm:scale-[0.72] md:scale-[0.86] -mb-[50%] sm:-mb-[24%] md:-mb-[10%]">
                      <BrandedReceiptCard
                        id="shivaji-khata-preview-visible"
                        data={cardData}
                        shopProfile={shopProfile}
                        brandingSettings={brandingSettings}
                      />
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090D16] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap flex-1">
                    <button
                      type="button"
                      disabled={isBusyReceiptAction}
                      onClick={handleWhatsAppReceiptDirect}
                      className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#25D366] hover:bg-[#20BD5A] text-[#0F1117] font-extrabold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      <MessageCircle size={14} />
                      <span>Send on WhatsApp</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusyReceiptAction}
                      onClick={handleShareReceiptImage}
                      className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      <Share2 size={14} />
                      <span>Share Receipt Image</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePrintStatement(receiptPreviewSummary)}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs rounded-xl cursor-pointer"
                    >
                      <Printer size={14} />
                      <span>Print</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusyReceiptAction}
                      onClick={handleDownloadReceiptPng}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      <Download size={14} />
                      <span>PNG</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setReceiptPreviewPartyId(null)}
                    className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>

            {/* Full-Resolution Offscreen Card for Crisp PNG Export */}
            <BrandedReceiptCard
              id="shivaji-khata-preview-capture"
              data={cardData}
              shopProfile={shopProfile}
              brandingSettings={brandingSettings}
              offscreen
            />
          </>
        );
      })()}

      {/* EDITABLE WHATSAPP REMINDER MODAL (Detail View WhatsApp Button) */}
      {showReminderModal && activePartySummary && (() => {
        const khataCardData = buildKhataReceiptCardData(activePartySummary);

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
              <div className="bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md shadow-2xl">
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
                        <span className="text-amber-700 dark:text-amber-400"> (Will ask phone)</span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      Due: ₹{Math.max(0, activePartySummary.balance).toLocaleString('en-IN')}
                    </span>
                  </div>

                  {uploadedQrDataUrl && (
                    <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                      <img
                        src={uploadedQrDataUrl}
                        alt="Shop QR"
                        className="w-10 h-10 rounded-lg bg-white border border-slate-200 object-contain p-0.5 shrink-0"
                      />
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        Uploaded Shop QR Code is embedded automatically on the shared receipt image.
                      </div>
                    </div>
                  )}

                  <textarea
                    rows={8}
                    value={reminderText}
                    onChange={(e) => setReminderText(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-[#25D366]"
                  />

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
                        title="Share Receipt Image via System Share Sheet"
                        aria-label="Share File"
                        className="flex items-center justify-center gap-1 px-3 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Share2 size={14} />
                        <span className="hidden sm:inline">Share Image</span>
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
                        openSafeUrl(buildWhatsAppTextUrl(targetPhone, reminderText));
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
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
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

      {/* Offscreen Card for 1-Click Card WhatsApp Reminder Image Generation */}
      {quickReminderSummary && (
        <BrandedReceiptCard
          id="shivaji-khata-quick-receipt"
          data={buildKhataReceiptCardData(quickReminderSummary)}
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          offscreen
        />
      )}

      {/* Offscreen Branded Dealer / Wholesale Statement Card for PNG Export */}
      {activePartySummary && isDealerParty(activePartySummary.party) && (
        <DealerStatementCard
          id="shivaji-dealer-statement-capture"
          summary={activePartySummary}
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          offscreen
        />
      )}
    </div>
  );
};
