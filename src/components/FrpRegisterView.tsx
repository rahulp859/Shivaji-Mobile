import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  ShieldCheck, 
  Search, 
  Plus, 
  Printer, 
  Download, 
  AlertTriangle, 
  Smartphone, 
  UserCheck, 
  Building2, 
  CheckCircle2, 
  Clock, 
  FileText, 
  Copy, 
  Trash2, 
  Edit3, 
  Eye, 
  EyeOff,
  X, 
  Check, 
  ArrowUpDown,
  ArrowLeft,
  Lock,
  Unlock,
  Phone,
  FileCheck,
  HelpCircle,
  Hash,
  ShieldAlert,
  Key,
  Timer,
  Camera,
  Upload,
  Image as ImageIcon,
  ScanBarcode,
  FileSpreadsheet,
  ExternalLink,
  RefreshCw,
  Cloud,
  CloudOff,
  Share2,
  Loader2,
  PenTool,
  MessageCircle
} from 'lucide-react';
import {
  FrpRecord,
  CustomerType,
  FrpWorkType,
  BillStatus,
  IdProofType,
  DocumentProofType,
  FrpAttachmentItem,
  ShopProfile,
  ShopBrandingSettings,
  DEFAULT_SHOP_PROFILE,
  KhataParty,
  KhataEntry
} from '../types';
import { 
  maskAadhaar, 
  maskImei, 
  maskMobile, 
  maskIdNumber, 
  AppUserRole, 
  ROLE_PERMISSIONS, 
  AUTO_HIDE_SECONDS,
  escapeCsvCell
} from '../utils/security';
import { useAppDialog, openSafeUrl } from './AppDialogProvider';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { TouchSignaturePad } from './TouchSignaturePad';
import { LiveCounterCameraModal } from './LiveCounterCameraModal';
import { LegalUndertakingSlipCard } from './LegalUndertakingSlipCard';
import { FrpServiceReceiptCard } from './FrpServiceReceiptCard';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import {
  FrpLocalAssetBundle,
  deleteFrpLocalAssets,
  getAllFrpLocalAssetsMap,
  getHindiLegalUndertaking,
  saveFrpLocalAssets
} from '../services/frpLocalAssets';
import {
  captureElementAsCompressedJpeg,
  downloadElementAsPng,
  shareElementViaSystemSheet
} from '../utils/shareReceiptImage';
import {
  compressFrpDocumentToJpeg,
  FrpAttachmentPayload,
  FRP_MAX_ATTACHMENT_FILES,
  getDriveDisplayImageUrl,
  getDriveFallbackImageUrl,
  getOpenableFrpSheetUrl,
  isBase64ImageUrl,
  isBase64PdfUrl,
  isRemoteHttpUrl,
  readFrpAttachmentFile,
  testFrpDriveConnection,
  FrpDriveTestResult
} from '../services/frpDriveSync';

interface FrpRegisterViewProps {
  isAdmin?: boolean;
  activeUserName?: string;
  frpRecords: FrpRecord[];
  addFrpRecord: (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string },
    addToLedger?: boolean,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => FrpRecord;
  updateFrpRecord: (
    id: string,
    updates: Partial<FrpRecord>,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => void;
  deleteFrpRecord: (id: string) => void;
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  pendingFrpDriveCount?: number;
  pendingFrpPreviews?: Record<string, string>;
  retryFrpDriveSync?: (recordId?: string) => Promise<{ syncedCount: number; remainingCount: number; lastError?: string }>;
  uploadFrpSlipToDrive?: (
    record: FrpRecord,
    slipImageBase64?: string,
    docImageBase64?: string,
    attachments?: FrpAttachmentPayload[]
  ) => Promise<{
    status: 'synced' | 'pending' | 'failed';
    fileUrl?: string;
    slipDriveUrl?: string;
    docDriveUrl?: string;
    docDriveUrls?: string[];
    sheetUrl?: string;
    error?: string;
  }>;
  onPullFrpFromSheet?: () => Promise<{
    ok: boolean;
    message: string;
    sheetUrl?: string;
    addedCount?: number;
    updatedCount?: number;
  }>;
  missingFrpSalesCount?: number;
  onSyncMissingFrpSales?: () => Promise<{ ok: boolean; message: string; createdCount: number }>;
  formatCurrency?: (val: number) => string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  autoOpenNewEntryNonce?: number;
}

const COMMON_BRANDS = [
  'Samsung', 'Redmi', 'Xiaomi', 'Vivo', 'Oppo', 'Realme', 
  'OnePlus', 'Poco', 'Apple', 'Motorola', 'Tecno', 'Infinix', 'Itel', 'Other'
];

export const WORK_TYPES: FrpWorkType[] = [
  'FRP Unlock',
  'Google Account Bypass',
  'Mi Account Unlock',
  'Pattern / PIN / Password Unlock',
  'Flashing / Bootloop Repair',
  'Apple ID / iCloud Bypass',
  'Network / Country Unlock',
  'Hardware ISP Pinout',
  'Other Software Work'
];

export const DIRECT_ID_PROOF_TYPES: IdProofType[] = [
  'Aadhaar Card',
  'Driving License',
  'Voter ID',
  'PAN Card',
  'Passport'
];

export const DEALER_ID_PROOF_TYPES: IdProofType[] = [
  'No ID (Shop Dealer)',
  'Aadhaar Card',
  'Driving License',
  'Voter ID',
  'PAN Card',
  'Passport'
];

export const BILL_STATUS_OPTIONS: { value: BillStatus; label: string; shortLabel: string; badgeColor: string }[] = [
  { 
    value: 'bill_available', 
    label: '✅ Original GST Purchase Bill Available (पक्का बिल उपलब्ध है)', 
    shortLabel: 'GST Bill — Available',
    badgeColor: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
  },
  { 
    value: 'original_box_available', 
    label: '📦 Original Mobile Box Available (ओरिजिनल डिब्बा उपलब्ध है)', 
    shortLabel: 'Original Box — Available',
    badgeColor: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
  },
  { 
    value: 'aadhar_card_proof', 
    label: '🆔 Aadhaar Card ID Proof (आधार कार्ड प्रमाण पत्र - बिल नहीं है)', 
    shortLabel: 'Aadhaar Card — ID Proof',
    badgeColor: 'bg-blue-500/15 border-blue-500/30 text-blue-300'
  },
  { 
    value: 'shop_dealer_no_id', 
    label: '🏪 Shop / Dealer — No ID Proof Required (दुकानदार / डीलर)', 
    shortLabel: 'Shop / Dealer — Verified',
    badgeColor: 'bg-purple-500/15 border-purple-500/30 text-purple-300'
  },
  { 
    value: 'voter_id_proof', 
    label: '🗳️ Voter ID Card Proof (वोटर कार्ड पहचान प्रमाण - बिल नहीं है)', 
    shortLabel: 'Voter ID — ID Proof',
    badgeColor: 'bg-purple-500/15 border-purple-500/30 text-purple-300'
  },
  { 
    value: 'driving_license_proof', 
    label: '🪪 Driving License / Govt ID Proof (ड्राइविंग लाइसेंस प्रमाण)', 
    shortLabel: 'Driving License — ID Proof',
    badgeColor: 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
  },
  { 
    value: 'no_bill_forgot_pattern', 
    label: '⚠️ Forgot Password / Pattern - No Bill (पैटर्न भूल गए / बिल नहीं है)', 
    shortLabel: 'No Bill — Self Declaration',
    badgeColor: 'bg-amber-500/15 border-amber-500/30 text-amber-300'
  },
  { 
    value: 'second_hand_purchase', 
    label: '🔄 Second-Hand Old Phone Purchase (पुरानी खरीद / पुराना फोन)', 
    shortLabel: '2nd Hand Phone — Recorded',
    badgeColor: 'bg-orange-500/15 border-orange-500/30 text-orange-300'
  },
  { 
    value: 'other', 
    label: '📝 Other Special Ownership Reason (अन्य कारण)', 
    shortLabel: 'Other Proof — Recorded',
    badgeColor: 'bg-gray-500/15 border-gray-500/30 text-gray-300'
  }
];

export function getBillStatusInfo(status: BillStatus | string) {
  const match = BILL_STATUS_OPTIONS.find(o => o.value === status);
  if (match) return match;
  return {
    value: status as BillStatus,
    label: String(status).replace(/_/g, ' ').toUpperCase(),
    shortLabel: String(status).replace(/_/g, ' '),
    badgeColor: 'bg-gray-500/15 border-gray-500/30 text-gray-300'
  };
}

export const DOCUMENT_PROOF_OPTIONS: {
  value: DocumentProofType;
  label: string;
  helper: string;
}[] = [
  {
    value: 'Aadhaar Card',
    label: 'Aadhaar Card (आधार कार्ड)',
    helper: 'Upload Aadhaar Card photo or PDF (up to 2 files)'
  },
  {
    value: 'Mobile Purchase Bill',
    label: 'Mobile Purchase Bill (मोबाइल खरीद बिल)',
    helper: 'Upload Mobile Purchase Bill photo or PDF (up to 2 files)'
  },
  {
    value: 'Both (Aadhaar + Bill)',
    label: 'Both (Aadhaar + Bill) (आधार + बिल दोनों)',
    helper: 'Upload both Aadhaar & Purchase Bill (up to 2 files)'
  },
  {
    value: 'No',
    label: 'No (No Document Provided / कोई दस्तावेज़ नहीं)',
    helper: 'No document upload required — save cleanly without files'
  }
];

export function deriveBillStatusFromDocProof(
  docProof: DocumentProofType,
  customerType: CustomerType
): BillStatus {
  switch (docProof) {
    case 'Mobile Purchase Bill':
    case 'Both (Aadhaar + Bill)':
      return 'bill_available';
    case 'Aadhaar Card':
      return 'aadhar_card_proof';
    case 'No':
    default:
      return customerType === 'other_shop' ? 'shop_dealer_no_id' : 'no_bill_forgot_pattern';
  }
}

export function inferDocProofFromRecord(record: {
  documentProofType?: DocumentProofType | string;
  billStatus?: BillStatus | string;
  customerType?: CustomerType | string;
}): DocumentProofType {
  if (
    record.documentProofType === 'Aadhaar Card' ||
    record.documentProofType === 'Mobile Purchase Bill' ||
    record.documentProofType === 'Both (Aadhaar + Bill)' ||
    record.documentProofType === 'No'
  ) {
    return record.documentProofType;
  }
  if (record.billStatus === 'bill_available' || record.billStatus === 'original_box_available') {
    return 'Mobile Purchase Bill';
  }
  if (record.billStatus === 'aadhar_card_proof') {
    return 'Aadhaar Card';
  }
  if (record.customerType === 'other_shop') {
    return 'No';
  }
  if (record.billStatus === 'no_bill_forgot_pattern' || record.billStatus === 'shop_dealer_no_id') {
    return 'No';
  }
  return 'Aadhaar Card';
}

/**
 * Clean & accurate separation between:
 * 1. Ownership Proof (e.g. Original Mobile Box — Available, Original GST Bill — Available)
 * 2. ID Proof (e.g. Aadhaar Card (XXXX) — Verified, or "Not Provided" - NEVER falsely marked Verified)
 */
export function getProofSummary(record: {
  billStatus: BillStatus | string;
  documentProofType?: DocumentProofType | string;
  customerType?: CustomerType | string;
  customerAadhar?: string;
  idProofType?: string;
  idProofNumber?: string;
}, isMasked = true) {
  // --- 1. OWNERSHIP PROOF ---
  let ownershipProofName = 'No Bill (Forgot PIN / Pattern)';
  let ownershipStatus = 'Self Declaration';
  let ownershipBadgeColor = 'bg-amber-500/15 border-amber-500/30 text-amber-300';

  if (record.documentProofType === 'Both (Aadhaar + Bill)') {
    ownershipProofName = 'Both (Aadhaar + Bill)';
    ownershipStatus = 'Provided';
    ownershipBadgeColor = 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300';
  } else if (record.documentProofType === 'Mobile Purchase Bill') {
    ownershipProofName = 'Mobile Purchase Bill';
    ownershipStatus = 'Provided';
    ownershipBadgeColor = 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300';
  } else if (record.documentProofType === 'Aadhaar Card') {
    ownershipProofName = 'Aadhaar Card';
    ownershipStatus = 'Provided';
    ownershipBadgeColor = 'bg-blue-500/15 border-blue-500/30 text-blue-300';
  } else if (record.documentProofType === 'No') {
    ownershipProofName = record.customerType === 'other_shop' ? 'Dealer Reference (No Doc)' : 'No Document Provided';
    ownershipStatus = record.customerType === 'other_shop' ? 'Dealer Verified' : 'Self Declaration';
    ownershipBadgeColor =
      record.customerType === 'other_shop'
        ? 'bg-purple-500/15 border-purple-500/30 text-purple-300'
        : 'bg-amber-500/15 border-amber-500/30 text-amber-300';
  } else {
    switch (record.billStatus) {
    case 'bill_available':
      ownershipProofName = 'Original GST Purchase Bill';
      ownershipStatus = 'Available';
      ownershipBadgeColor = 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300';
      break;
    case 'original_box_available':
      ownershipProofName = 'Original Mobile Box';
      ownershipStatus = 'Available';
      ownershipBadgeColor = 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300';
      break;
    case 'shop_dealer_no_id':
      ownershipProofName = 'Shop / Dealer Reference';
      ownershipStatus = 'Dealer Verified';
      ownershipBadgeColor = 'bg-purple-500/15 border-purple-500/30 text-purple-300';
      break;
    case 'second_hand_purchase':
      ownershipProofName = 'Second-Hand Purchase / Old Device';
      ownershipStatus = 'Recorded';
      ownershipBadgeColor = 'bg-orange-500/15 border-orange-500/30 text-orange-300';
      break;
    case 'aadhar_card_proof':
      ownershipProofName = 'Aadhaar Card Undertaking (No Bill)';
      ownershipStatus = 'ID Provided';
      ownershipBadgeColor = 'bg-blue-500/15 border-blue-500/30 text-blue-300';
      break;
    case 'voter_id_proof':
      ownershipProofName = 'Voter ID Undertaking (No Bill)';
      ownershipStatus = 'ID Provided';
      ownershipBadgeColor = 'bg-purple-500/15 border-purple-500/30 text-purple-300';
      break;
    case 'driving_license_proof':
      ownershipProofName = 'Driving License Undertaking (No Bill)';
      ownershipStatus = 'ID Provided';
      ownershipBadgeColor = 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300';
      break;
    case 'no_bill_forgot_pattern':
      ownershipProofName = 'No Bill (Forgot PIN / Pattern)';
      ownershipStatus = 'Self Declaration';
      ownershipBadgeColor = 'bg-amber-500/15 border-amber-500/30 text-amber-300';
      break;
    default:
      ownershipProofName = 'Special Ownership Reason';
      ownershipStatus = 'Recorded';
      ownershipBadgeColor = 'bg-gray-500/15 border-gray-500/30 text-gray-300';
      break;
    }
  }

  // --- 2. ID PROOF (STRICT CHECK: NEVER FALSELY SHOW "VERIFIED") ---
  const cleanAadhar = record.customerAadhar ? record.customerAadhar.trim() : '';
  const cleanCustomId = record.idProofNumber ? record.idProofNumber.trim() : '';
  const isShopDealerNoId =
    record.idProofType === 'No ID (Shop Dealer)' ||
    record.billStatus === 'shop_dealer_no_id' ||
    (record.customerType === 'other_shop' && !cleanAadhar && !cleanCustomId);
  
  let idProofName = 'None';
  let isIdProvided = false;
  let isDealerNoId = false;
  let idStatus = 'Not Provided (Declaration Only)';
  let idBadgeColor = 'bg-gray-500/15 border-gray-500/30 text-gray-400';

  if (cleanAadhar.length >= 8 && record.idProofType !== 'No ID (Shop Dealer)') {
    idProofName = `Aadhaar (${isMasked ? maskAadhaar(cleanAadhar) : cleanAadhar})`;
    isIdProvided = true;
    idStatus = 'Verified';
    idBadgeColor = 'bg-blue-500/15 border-blue-500/30 text-blue-300';
  } else if (cleanCustomId.length >= 4 && record.idProofType !== 'No ID (Shop Dealer)') {
    idProofName = `${record.idProofType || 'Govt ID'} (${isMasked ? maskIdNumber(cleanCustomId) : cleanCustomId})`;
    isIdProvided = true;
    idStatus = 'Verified';
    idBadgeColor = 'bg-purple-500/15 border-purple-500/30 text-purple-300';
  } else if (isShopDealerNoId) {
    idProofName = 'No ID (Shop Dealer)';
    isIdProvided = false;
    isDealerNoId = true;
    idStatus = 'Dealer Verified';
    idBadgeColor = 'bg-purple-500/15 border-purple-500/30 text-purple-300';
  } else if (record.billStatus === 'aadhar_card_proof') {
    idProofName = 'Aadhaar Card';
    isIdProvided = cleanAadhar.length > 0;
    idStatus = isIdProvided ? 'Verified' : 'Pending / Not Recorded';
    idBadgeColor = isIdProvided ? 'bg-blue-500/15 border-blue-500/30 text-blue-300' : 'bg-amber-500/15 border-amber-500/30 text-amber-300';
  } else if (record.billStatus === 'voter_id_proof') {
    idProofName = 'Voter ID Card';
    isIdProvided = true;
    idStatus = 'Verified';
    idBadgeColor = 'bg-purple-500/15 border-purple-500/30 text-purple-300';
  } else if (record.billStatus === 'driving_license_proof') {
    idProofName = 'Driving License';
    isIdProvided = true;
    idStatus = 'Verified';
    idBadgeColor = 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300';
  }

  return {
    ownershipProofName,
    ownershipStatus,
    ownershipDisplay: `Ownership Proof: ${ownershipProofName} — ${ownershipStatus}`,
    ownershipBadgeColor,
    idProofName,
    isIdProvided,
    isDealerNoId,
    idStatus,
    idDisplay: isIdProvided
      ? `ID Proof: ${idProofName} — ${idStatus}`
      : isDealerNoId
      ? 'ID Proof: No ID (Shop Dealer)'
      : 'ID Proof: Not Provided (Declaration Only)',
    idBadgeColor
  };
}

export const FrpRegisterView: React.FC<FrpRegisterViewProps> = ({
  isAdmin = false,
  activeUserName,
  frpRecords,
  addFrpRecord,
  updateFrpRecord,
  deleteFrpRecord,
  khataParties = [],
  khataEntries = [],
  pendingFrpDriveCount = 0,
  pendingFrpPreviews = {},
  retryFrpDriveSync,
  uploadFrpSlipToDrive,
  onPullFrpFromSheet,
  missingFrpSalesCount = 0,
  onSyncMissingFrpSales,
  formatCurrency = (val) => `₹${val.toLocaleString('en-IN')}`,
  shopProfile,
  brandingSettings,
  autoOpenNewEntryNonce = 0
}) => {
  const { notify, promptPhoneNumber } = useAppDialog();
  const lastHandledAutoOpenNonceRef = useRef<number>(0);
  const [retryingDriveId, setRetryingDriveId] = useState<string | null>(null);
  const [testingDriveSync, setTestingDriveSync] = useState<boolean>(false);
  const [pullingFromSheet, setPullingFromSheet] = useState<boolean>(false);
  const [syncingMissingSales, setSyncingMissingSales] = useState<boolean>(false);
  const [driveTestResult, setDriveTestResult] = useState<FrpDriveTestResult | null>(null);
  const [localAssetsMap, setLocalAssetsMap] = useState<Record<string, FrpLocalAssetBundle>>({});
  const [slipActionBusy, setSlipActionBusy] = useState<'whatsapp' | 'system-share' | 'download' | 'drive' | null>(null);
  const [pendingSlipAutoUpload, setPendingSlipAutoUpload] = useState<{
    record: FrpRecord;
    livePhotoUrl?: string;
    docPhotoDataUrl?: string;
    signatureDataUrl?: string;
    attachments?: FrpAttachmentPayload[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    getAllFrpLocalAssetsMap()
      .then((map) => {
        if (active) setLocalAssetsMap(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const sheetLinkInfo = useMemo(
    () => getOpenableFrpSheetUrl(frpRecords),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [frpRecords, driveTestResult]
  );

  // Strictly returns ONLY a dedicated captured/uploaded customer/dealer live photo — NEVER document proofs
  const resolveCustomerLivePhoto = (record: FrpRecord): string => {
    const localLive = localAssetsMap[record.id]?.livePhotoDataUrl;
    if (localLive) return localLive;

    const candidate = (record.customerPhotoUrl || '').trim();
    if (!candidate) return '';

    const localDoc = (localAssetsMap[record.id]?.docPhotoDataUrl || '').trim();
    const localAttUrls = (localAssetsMap[record.id]?.attachments || [])
      .map((att) => (att.dataUrl || '').trim())
      .filter(Boolean);
    const docUrls = [
      localDoc,
      ...localAttUrls,
      (record.docDriveUrl || '').trim(),
      ...((record.docDriveUrls || []).map((u) => (u || '').trim())),
      (record.slipDriveUrl || '').trim(),
      (record.fileUrl || '').trim()
    ].filter(Boolean);

    if (docUrls.includes(candidate)) {
      return '';
    }
    return candidate;
  };

  // Returns document proof preview ONLY for Verification Dossier & doc badges
  const resolveRecordDocPreview = (record: FrpRecord): string => {
    const firstAttachmentImage = localAssetsMap[record.id]?.attachments?.find((att) =>
      isBase64ImageUrl(att.dataUrl)
    )?.dataUrl;
    return (
      localAssetsMap[record.id]?.docPhotoDataUrl ||
      firstAttachmentImage ||
      record.docDriveUrl ||
      record.docDriveUrls?.[0] ||
      (record.fileUrl && record.fileUrl !== record.slipDriveUrl ? record.fileUrl : '') ||
      pendingFrpPreviews[record.id] ||
      ''
    );
  };

  const resolveRecordDocPhoto = (record: FrpRecord): string => {
    const firstAttachmentImage = localAssetsMap[record.id]?.attachments?.find((att) =>
      isBase64ImageUrl(att.dataUrl)
    )?.dataUrl;
    return (
      localAssetsMap[record.id]?.docPhotoDataUrl ||
      firstAttachmentImage ||
      record.docDriveUrl ||
      record.docDriveUrls?.[0] ||
      ''
    );
  };

  const resolveRecordSignature = (record: FrpRecord): string => {
    return localAssetsMap[record.id]?.signatureDataUrl || '';
  };

  // Automatically capture & upload BOTH the Branded Legal Undertaking Slip JPEG and attached ID/Box Docs in a single POST
  useEffect(() => {
    if (!pendingSlipAutoUpload || !uploadFrpSlipToDrive) return;
    let cancelled = false;

    const runSlipUpload = async () => {
      const attachedDocBase64 = isBase64ImageUrl(pendingSlipAutoUpload.docPhotoDataUrl)
        ? pendingSlipAutoUpload.docPhotoDataUrl
        : undefined;
      const attachmentsToUpload = pendingSlipAutoUpload.attachments;
      const hasAttachedDocs = Boolean(
        attachedDocBase64 || (attachmentsToUpload && attachmentsToUpload.length > 0)
      );

      try {
        // Give the offscreen LegalUndertakingSlipCard a moment to mount and load logo/photo/signature
        await new Promise((resolve) => window.setTimeout(resolve, 260));
        if (cancelled) return;
        const slipJpeg = await captureElementAsCompressedJpeg({
          elementId: 'shivaji-legal-slip-auto-upload',
          maxWidth: 1024,
          quality: 0.8,
          pixelRatio: 2,
          backgroundColor: '#F7F5F0'
        });
        if (cancelled) return;
        const outcome = await uploadFrpSlipToDrive(
          pendingSlipAutoUpload.record,
          slipJpeg,
          attachedDocBase64,
          attachmentsToUpload
        );
        if (!cancelled) {
          if (outcome.status === 'synced') {
            notify(
              hasAttachedDocs
                ? 'Legal Undertaking Slip & Document Proof archived to Google Drive & FRP Sheet!'
                : 'Legal Undertaking Slip archived to Google Drive & FRP Google Sheet!',
              'success'
            );
          } else if (outcome.status === 'pending') {
            notify('Offline: Legal Undertaking Slip queued safely for Google Drive sync.', 'info');
          } else if (outcome.error) {
            notify(`Drive Sync Failed: ${outcome.error}`, 'error');
          }
        }
      } catch (err: any) {
        // Fallback: always sync the FRP entry row (+ any attached ID doc) to Google Sheet even if DOM slip capture fails
        const fallbackDoc = attachedDocBase64 || undefined;
        if (!cancelled) {
          console.error('Legal slip auto-upload fallback triggered:', err);
          await uploadFrpSlipToDrive(
            pendingSlipAutoUpload.record,
            '',
            fallbackDoc || '',
            attachmentsToUpload
          ).catch(() => {});
        }
      } finally {
        if (!cancelled) {
          setPendingSlipAutoUpload(null);
        }
      }
    };

    runSlipUpload();
    return () => {
      cancelled = true;
    };
  }, [pendingSlipAutoUpload, uploadFrpSlipToDrive, notify]);

  const handleTestDriveSync = async () => {
    if (testingDriveSync) return;
    setTestingDriveSync(true);
    setDriveTestResult(null);
    try {
      const result = await testFrpDriveConnection(isAdmin ? 'Owner' : 'Staff');
      setDriveTestResult(result);
      if (result.ok) {
        notify(result.message, 'success');
      } else {
        notify(result.message, 'error');
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Test request failed';
      setDriveTestResult({
        ok: false,
        mode: 'error',
        message: `Sync Failed: ${errMsg}`,
        error: errMsg,
        latencyMs: 0
      });
      notify(`Sync Failed: ${errMsg}`, 'error');
    } finally {
      setTestingDriveSync(false);
    }
  };

  const handlePullFromSheetClick = async () => {
    if (!onPullFrpFromSheet || pullingFromSheet) return;
    setPullingFromSheet(true);
    setDriveTestResult(null);
    try {
      const result = await onPullFrpFromSheet();
      setDriveTestResult({
        ok: result.ok,
        mode: result.ok ? 'cors' : 'error',
        sheetUrl: result.sheetUrl,
        message: result.message,
        error: result.ok ? undefined : result.message,
        latencyMs: 0
      });
      notify(result.message, result.ok ? 'success' : 'error');
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to pull FRP rows from Google Sheet';
      setDriveTestResult({
        ok: false,
        mode: 'error',
        message: errMsg,
        error: errMsg,
        latencyMs: 0
      });
      notify(errMsg, 'error');
    } finally {
      setPullingFromSheet(false);
    }
  };

  const handleSyncMissingSalesClick = async () => {
    if (!onSyncMissingFrpSales || syncingMissingSales) return;
    setSyncingMissingSales(true);
    setDriveTestResult(null);
    try {
      const result = await onSyncMissingFrpSales();
      setDriveTestResult({
        ok: result.ok,
        mode: result.ok ? 'cors' : 'error',
        message: result.message,
        error: result.ok ? undefined : result.message,
        latencyMs: 0
      });
      notify(result.message, result.ok ? 'success' : 'error');
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to sync missing FRP sales';
      setDriveTestResult({
        ok: false,
        mode: 'error',
        message: errMsg,
        error: errMsg,
        latencyMs: 0
      });
      notify(errMsg, 'error');
    } finally {
      setSyncingMissingSales(false);
    }
  };

  const handleTriggerDriveSync = async (recordId?: string) => {
    if (!retryFrpDriveSync) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notify('Shop internet is offline. Queued FRP records will auto-sync as soon as connection returns.', 'warning');
      return;
    }
    const key = recordId || '__ALL__';
    setRetryingDriveId(key);
    try {
      const res = await retryFrpDriveSync(recordId);
      if (res.syncedCount > 0) {
        notify(`Synced ${res.syncedCount} FRP record${res.syncedCount > 1 ? 's' : ''} to Google Drive & FRP Sheet!`, 'success');
      } else if (res.lastError) {
        notify(`Sync Failed: ${res.lastError}`, 'error');
      } else if (res.remainingCount > 0) {
        notify('Still pending Drive/Sheet sync. Will retry automatically when network is stable.', 'info');
      } else {
        notify('All FRP records are already synced with Google Drive & Sheet.', 'success');
      }
    } catch (err: any) {
      notify(`Sync Failed: ${err?.message || 'Retry deferred — queued safely'}`, 'error');
    } finally {
      setRetryingDriveId(null);
    }
  };

  const resolvedShop = useMemo(
    () => ({ ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) }),
    [shopProfile]
  );
  // --- 3-LAYER SECURITY & RBAC STATES (Bound to Authenticated App Session) ---
  const [currentUserRole, setCurrentUserRole] = useState<AppUserRole>(() => {
    if (!isAdmin) return 'SALES_STAFF';
    const saved = localStorage.getItem('shivaji_app_role') as AppUserRole;
    return saved || 'ADMIN';
  });

  useEffect(() => {
    if (!isAdmin) {
      setCurrentUserRole('SALES_STAFF');
      setMasterRevealExpiry(null);
      setFieldRevealExpiries({});
    } else {
      const saved = localStorage.getItem('shivaji_app_role') as AppUserRole;
      setCurrentUserRole(saved || 'ADMIN');
    }
  }, [isAdmin]);

  // Master reveal state & auto-lock timestamp
  const [masterRevealExpiry, setMasterRevealExpiry] = useState<number | null>(null);
  
  // Specific field reveals: key -> expiry timestamp
  const [fieldRevealExpiries, setFieldRevealExpiries] = useState<Record<string, number>>({});
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(Date.now());

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');

  // Modals
  const [isNewEntryOpen, setIsNewEntryOpen] = useState(false);
  const [selectedRecordForView, setSelectedRecordForView] = useState<FrpRecord | null>(null);
  const [selectedRecordForPrint, setSelectedRecordForPrint] = useState<FrpRecord | null>(null);
  const [isLegalHelpOpen, setIsLegalHelpOpen] = useState(false);
  const [isPrintAllOpen, setIsPrintAllOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Print Slip / Receipt Template Mode
  const [printSlipMode, setPrintSlipMode] = useState<'safe_masked' | 'full_audit'>('full_audit');
  const [printTemplateKind, setPrintTemplateKind] = useState<'receipt' | 'legal_slip'>('legal_slip');
  const [printAllMasked, setPrintAllMasked] = useState<boolean>(true);

  // Status & Feedback States
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [recordToDelete, setRecordToDelete] = useState<FrpRecord | null>(null);
  const [justSavedRecord, setJustSavedRecord] = useState<FrpRecord | null>(null);
  const [savedConfirmation, setSavedConfirmation] = useState<{
    record: FrpRecord;
    hasLegalSlip: boolean;
  } | null>(null);
  const [whatsAppSharingId, setWhatsAppSharingId] = useState<string | null>(null);
  const [downloadingPngId, setDownloadingPngId] = useState<string | null>(null);
  const [ledgerShareRecord, setLedgerShareRecord] = useState<FrpRecord | null>(null);

  // Form State
  const generateFreshFrpTokenNo = () =>
    `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`;
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [draftTokenNo, setDraftTokenNo] = useState<string>(() => generateFreshFrpTokenNo());
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);
  const [includeLegalSlip, setIncludeLegalSlip] = useState<boolean>(true);
  const [dealerProvidedCustomerDetails, setDealerProvidedCustomerDetails] = useState<boolean>(false);
  const [isImeiScannerOpen, setIsImeiScannerOpen] = useState<boolean>(false);
  const [photoProcessing, setPhotoProcessing] = useState<boolean>(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState<boolean>(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string>('');
  const [docPhotoDataUrl, setDocPhotoDataUrl] = useState<string>('');
  const [proofAttachments, setProofAttachments] = useState<FrpAttachmentItem[]>([]);
  const [proofUploadBusy, setProofUploadBusy] = useState<boolean>(false);
  const [proofUploadError, setProofUploadError] = useState<string | null>(null);
  const [viewingDocsModal, setViewingDocsModal] = useState<{
    title: string;
    subtitle?: string;
    attachments: FrpAttachmentItem[];
    driveUrls: string[];
  } | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const proofFileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const slipPreviewContainerRef = useRef<HTMLDivElement | null>(null);
  const slipPreviewCardWrapRef = useRef<HTMLDivElement | null>(null);
  const [slipPreviewScale, setSlipPreviewScale] = useState(0.5);
  const [slipPreviewHeight, setSlipPreviewHeight] = useState(560);
  const confirmedReceiptContainerRef = useRef<HTMLDivElement | null>(null);
  const confirmedReceiptWrapRef = useRef<HTMLDivElement | null>(null);
  const [confirmedReceiptScale, setConfirmedReceiptScale] = useState(0.55);
  const [confirmedReceiptHeight, setConfirmedReceiptHeight] = useState(420);

  const defaultVerifierName = (activeUserName || brandingSettings?.authorizedSignatureName || 'Rahul (Owner)').trim();

  const [formData, setFormData] = useState({
    customerType: 'direct_customer' as CustomerType,
    customerName: '',
    customerMobile: '',
    customerAadhar: '',
    customerAddress: '',
    idProofType: 'Aadhaar Card' as IdProofType,
    idProofNumber: '',
    customerPhotoUrl: '',
    shopName: '',
    shopkeeperName: '',
    shopkeeperMobile: '',
    mobileBrand: 'Samsung',
    modelName: '',
    basebandVersion: '',
    androidVersion: '',
    imei1: '',
    imei2: '',
    serialNumber: '',
    documentProofType: 'Aadhaar Card' as DocumentProofType,
    billStatus: 'aadhar_card_proof' as BillStatus,
    workType: 'FRP Unlock' as FrpWorkType | string,
    charge: 350,
    paymentMode: 'Cash' as 'Cash' | 'UPI' | 'Card' | 'Pending',
    status: 'Completed' as 'Completed' | 'In-Progress' | 'Suspicious / Rejected',
    technicianNotes: '',
    declarationAccepted: true,
    verifiedBy: defaultVerifierName,
    addToLedger: true
  });

  // --- DOCUMENT PHOTO COMPRESSION & CAMERA HELPERS (1024px JPEG, quality 0.75 for Google Drive) ---
  const compressSourceToJpeg = (
    source: HTMLImageElement | HTMLVideoElement,
    naturalW: number,
    naturalH: number
  ): string => {
    return compressFrpDocumentToJpeg(source, naturalW, naturalH, 1024, 0.75);
  };

  const stopCameraStream = () => {
    cameraSeqRef.current += 1;
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore
      }
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        stopCameraStream();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', stopCameraStream);
    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', stopCameraStream);
      stopCameraStream();
    };
  }, []);

  // Dynamically measure Legal Undertaking Slip preview width so 720px card fits cleanly on 360px phones & desktops
  useEffect(() => {
    if (!selectedRecordForPrint) return;
    const measure = () => {
      const containerW = slipPreviewContainerRef.current?.clientWidth || 340;
      const availableW = Math.max(220, containerW - 16);
      const nextScale = Math.min(1, Math.max(0.32, availableW / 720));
      setSlipPreviewScale(nextScale);
      const rawH = slipPreviewCardWrapRef.current?.scrollHeight || 1080;
      setSlipPreviewHeight(Math.ceil(rawH * nextScale));
    };
    measure();
    const t1 = window.setTimeout(measure, 120);
    const t2 = window.setTimeout(measure, 420);
    window.addEventListener('resize', measure);
    const ro =
      typeof ResizeObserver !== 'undefined' && slipPreviewContainerRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && slipPreviewContainerRef.current) {
      ro.observe(slipPreviewContainerRef.current);
    }
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [selectedRecordForPrint, printSlipMode, printTemplateKind]);

  // Dynamically measure Receipt Template preview inside Post-Save Confirmation Modal
  useEffect(() => {
    if (!savedConfirmation) return;
    const measure = () => {
      const containerW = confirmedReceiptContainerRef.current?.clientWidth || 340;
      const availableW = Math.max(220, containerW - 12);
      const nextScale = Math.min(1, Math.max(0.32, availableW / 720));
      setConfirmedReceiptScale(nextScale);
      const rawH = confirmedReceiptWrapRef.current?.scrollHeight || 720;
      setConfirmedReceiptHeight(Math.ceil(rawH * nextScale));
    };
    measure();
    const t1 = window.setTimeout(measure, 100);
    const t2 = window.setTimeout(measure, 350);
    window.addEventListener('resize', measure);
    const ro =
      typeof ResizeObserver !== 'undefined' && confirmedReceiptContainerRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && confirmedReceiptContainerRef.current) {
      ro.observe(confirmedReceiptContainerRef.current);
    }
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [savedConfirmation]);

  const handleOpenCamera = async () => {
    setPhotoError(null);
    setCameraError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      // Fallback to native mobile camera file picker
      cameraFallbackInputRef.current?.click();
      return;
    }

    stopCameraStream();
    const mySeq = cameraSeqRef.current;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      if (!isMountedRef.current || cameraSeqRef.current !== mySeq) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        return;
      }
      cameraStreamRef.current = stream;
      setIsCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current && cameraStreamRef.current === stream) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      // If browser/iframe denies live webcam or no webcam, fall back to native device camera input
      cameraFallbackInputRef.current?.click();
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera is still loading, please wait a moment and tap Capture again.');
      return;
    }
    try {
      setPhotoProcessing(true);
      const jpegDataUrl = compressSourceToJpeg(video, video.videoWidth, video.videoHeight);
      setFormData((prev) => ({
        ...prev,
        customerPhotoUrl: jpegDataUrl
      }));
      stopCameraStream();
      setIsCameraOpen(false);
    } catch {
      setCameraError('Failed to capture photo. Please try uploading a JPEG instead.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setIsCameraOpen(false);
    setCameraError(null);
  };

  // Android WebView / APK hardware Back navigation guards for all FRP modals
  useModalBackHandler(
    isNewEntryOpen,
    () => {
      stopCameraStream();
      setIsNewEntryOpen(false);
    },
    'frp-entry-form'
  );
  useModalBackHandler(Boolean(selectedRecordForView), () => setSelectedRecordForView(null), 'frp-view-dossier');
  useModalBackHandler(Boolean(selectedRecordForPrint), () => setSelectedRecordForPrint(null), 'frp-legal-slip');
  useModalBackHandler(isCameraOpen, handleCloseCamera, 'frp-doc-camera');
  useModalBackHandler(isExportModalOpen, () => setIsExportModalOpen(false), 'frp-export');
  useModalBackHandler(isPrintAllOpen, () => setIsPrintAllOpen(false), 'frp-print-all');
  useModalBackHandler(isLegalHelpOpen, () => setIsLegalHelpOpen(false), 'frp-legal-help');
  useModalBackHandler(Boolean(recordToDelete), () => setRecordToDelete(null), 'frp-delete-confirm');
  useModalBackHandler(Boolean(savedConfirmation), () => setSavedConfirmation(null), 'frp-save-confirmation');
  useModalBackHandler(Boolean(viewingDocsModal), () => setViewingDocsModal(null), 'frp-view-docs');

  const handleDocumentFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setPhotoError('⚠️ Only JPEG, PNG, or WebP photo files are supported.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setPhotoError('⚠️ Image is too large (max 15 MB). Please choose a smaller photo.');
      return;
    }

    setPhotoProcessing(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const compressed = compressSourceToJpeg(img, img.naturalWidth, img.naturalHeight);
          // Section 4 Photo Upload is strictly for dedicated Customer/Dealer Photo — never mix with docPhotoDataUrl
          setFormData((prev) => ({
            ...prev,
            customerPhotoUrl: compressed
          }));
        } catch {
          setPhotoError('⚠️ Could not process image. Please try another JPEG photo.');
        } finally {
          setPhotoProcessing(false);
        }
      };
      img.onerror = () => {
        setPhotoError('⚠️ Invalid or corrupted image file.');
        setPhotoProcessing(false);
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setPhotoError('⚠️ Failed to read selected file.');
      setPhotoProcessing(false);
    };
    reader.readAsDataURL(file);
  };

  const handleProofFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setProofUploadError(null);
    const remainingSlots = Math.max(0, FRP_MAX_ATTACHMENT_FILES - proofAttachments.length);
    if (remainingSlots <= 0) {
      setProofUploadError(
        `Maximum ${FRP_MAX_ATTACHMENT_FILES} files allowed. Remove a file (×) first to add another.`
      );
      return;
    }

    const selectedToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setProofUploadError(
        `Only ${FRP_MAX_ATTACHMENT_FILES} files can be uploaded per entry. Extra file(s) were skipped.`
      );
    }

    setProofUploadBusy(true);
    try {
      const processed: FrpAttachmentItem[] = [];
      for (const file of selectedToProcess) {
        const item = await readFrpAttachmentFile(file, formData.documentProofType);
        processed.push(item);
      }
      if (processed.length > 0) {
        setProofAttachments((prev) => [...prev, ...processed].slice(0, FRP_MAX_ATTACHMENT_FILES));
        const firstImage = processed.find((item) => isBase64ImageUrl(item.dataUrl));
        if (firstImage && !docPhotoDataUrl) {
          setDocPhotoDataUrl(firstImage.dataUrl);
        }
      }
    } catch (err: any) {
      setProofUploadError(err?.message || 'Could not process the selected document file.');
    } finally {
      setProofUploadBusy(false);
    }
  };

  const handleRemoveProofAttachment = (id: string) => {
    setProofUploadError(null);
    setProofAttachments((prev) => {
      const removed = prev.find((item) => item.id === id);
      const next = prev.filter((item) => item.id !== id);
      if (removed && removed.dataUrl === docPhotoDataUrl) {
        const nextImage = next.find((item) => isBase64ImageUrl(item.dataUrl));
        setDocPhotoDataUrl(nextImage ? nextImage.dataUrl : '');
      }
      return next;
    });
  };

  const handleDocumentProofTypeChange = (nextType: DocumentProofType) => {
    setFormError(null);
    setProofUploadError(null);
    setFormData((prev) => ({
      ...prev,
      documentProofType: nextType,
      billStatus: deriveBillStatusFromDocProof(nextType, prev.customerType)
    }));
    if (nextType === 'No') {
      setProofAttachments([]);
    } else {
      setProofAttachments((prev) => prev.map((item) => ({ ...item, docType: nextType })));
    }
  };

  const getRecordDriveDocUrls = (record: FrpRecord): string[] => {
    const urls: string[] = [];
    if (Array.isArray(record.docDriveUrls)) {
      for (const u of record.docDriveUrls) {
        if (u && isRemoteHttpUrl(u) && !urls.includes(u)) {
          urls.push(u);
        }
      }
    }
    if (record.docDriveUrl && isRemoteHttpUrl(record.docDriveUrl) && !urls.includes(record.docDriveUrl)) {
      urls.push(record.docDriveUrl);
    }
    if (
      urls.length === 0 &&
      record.fileUrl &&
      isRemoteHttpUrl(record.fileUrl) &&
      record.fileUrl !== record.slipDriveUrl
    ) {
      urls.push(record.fileUrl);
    }
    return urls;
  };

  const getRecordLocalAttachments = (record: FrpRecord): FrpAttachmentItem[] => {
    const localList = localAssetsMap[record.id]?.attachments;
    if (Array.isArray(localList) && localList.length > 0) return localList;
    const docPhoto = localAssetsMap[record.id]?.docPhotoDataUrl;
    if (docPhoto && (isBase64ImageUrl(docPhoto) || isBase64PdfUrl(docPhoto))) {
      return [
        {
          id: `legacy_${record.id}`,
          fileName: `${record.tokenNo || 'Document'}_Proof.${isBase64PdfUrl(docPhoto) ? 'pdf' : 'jpg'}`,
          mimeType: isBase64PdfUrl(docPhoto) ? 'application/pdf' : 'image/jpeg',
          sizeBytes: Math.round(((docPhoto.split(',')[1] || '').length * 3) / 4),
          dataUrl: docPhoto,
          docType: record.documentProofType || inferDocProofFromRecord(record)
        }
      ];
    }
    return [];
  };

  const handleOpenUploadedDocs = (record: FrpRecord) => {
    const driveUrls = getRecordDriveDocUrls(record);
    const localAtts = getRecordLocalAttachments(record);

    if (driveUrls.length === 1) {
      openSafeUrl(driveUrls[0]);
      return;
    }

    if (driveUrls.length > 0 || localAtts.length > 0) {
      setViewingDocsModal({
        title: `Uploaded Document Proof — ${record.tokenNo}`,
        subtitle: `${record.mobileBrand} ${record.modelName} • ${record.documentProofType || inferDocProofFromRecord(record)}`,
        attachments: localAtts,
        driveUrls
      });
    }
  };

  const handleDownloadDocumentPhoto = (record: FrpRecord) => {
    const photoSrc = resolveRecordDocPreview(record);
    if (!photoSrc) return;
    if (!ROLE_PERMISSIONS[currentUserRole].canViewFullAadhaar) {
      setStatusMessage('⚠️ Only Owner / Manager can download customer ID document photos.');
      setTimeout(() => setStatusMessage(null), 3500);
      return;
    }
    if (isRemoteHttpUrl(photoSrc)) {
      openSafeUrl(record.fileUrl || photoSrc);
      return;
    }
    const link = document.createElement('a');
    link.href = photoSrc;
    link.download = record.driveFileName || `${record.tokenNo}_Document.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const getEstimatedKb = (dataUrl?: string) => {
    if (!dataUrl) return 0;
    const base64Part = dataUrl.split(',')[1] || '';
    return Math.max(1, Math.round((base64Part.length * 3) / 4 / 1024));
  };

  // --- AUTO-HIDE TIMER TICKER ---
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Save role preference (Admin may preview lower roles; Staff cannot self-promote)
  const handleRoleChange = (newRole: AppUserRole) => {
    if (!isAdmin && (newRole === 'ADMIN' || newRole === 'OWNER' || newRole === 'MANAGER')) {
      return;
    }
    setCurrentUserRole(newRole);
    if (isAdmin) {
      localStorage.setItem('shivaji_app_role', newRole);
    }
    // When switching to staff or viewer, clear active reveals
    if (newRole === 'SALES_STAFF' || newRole === 'VIEWER') {
      setMasterRevealExpiry(null);
      setFieldRevealExpiries({});
    }
  };

  const isMasterRevealed = masterRevealExpiry !== null && masterRevealExpiry > currentTimeMs;
  const masterRemainingSec = masterRevealExpiry ? Math.max(0, Math.ceil((masterRevealExpiry - currentTimeMs) / 1000)) : 0;

  // Check if a specific field is revealed
  const isFieldRevealed = (fieldKey: string): boolean => {
    if (isMasterRevealed) return true;
    const exp = fieldRevealExpiries[fieldKey];
    return exp !== undefined && exp > currentTimeMs;
  };

  const getFieldRemainingSec = (fieldKey: string): number => {
    if (isMasterRevealed) return masterRemainingSec;
    const exp = fieldRevealExpiries[fieldKey];
    return exp ? Math.max(0, Math.ceil((exp - currentTimeMs) / 1000)) : 0;
  };

  // Toggle single field reveal
  const toggleFieldReveal = (fieldKey: string, fieldType: 'aadhaar' | 'imei' | 'mobile') => {
    const perms = ROLE_PERMISSIONS[currentUserRole];

    if (fieldType === 'aadhaar' && !perms.canViewFullAadhaar) {
      notify('Role Restriction: Sales Staff & Viewer roles cannot reveal full 12-digit Aadhaar. Switch to Manager or Admin.', 'warning');
      return;
    }
    if (fieldType === 'imei' && !perms.canViewFullImei) {
      notify('Role Restriction: Viewing full 15-digit IMEI is restricted for this role. Only last 4 digits are shown.', 'warning');
      return;
    }

    if (isFieldRevealed(fieldKey)) {
      // Hide immediately
      setFieldRevealExpiries(prev => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });
    } else {
      // Reveal for AUTO_HIDE_SECONDS
      const expiry = Date.now() + AUTO_HIDE_SECONDS * 1000;
      setFieldRevealExpiries(prev => ({
        ...prev,
        [fieldKey]: expiry
      }));
    }
  };

  // Master reveal all toggle
  const toggleMasterReveal = () => {
    const perms = ROLE_PERMISSIONS[currentUserRole];
    if (!perms.canViewFullAadhaar && !perms.canViewFullImei) {
      notify('Role Restriction: Full unmasking is only available for Admin and Manager roles.', 'warning');
      return;
    }

    if (isMasterRevealed) {
      setMasterRevealExpiry(null);
      setFieldRevealExpiries({});
    } else {
      setMasterRevealExpiry(Date.now() + AUTO_HIDE_SECONDS * 1000);
    }
  };

  // --- FORM HANDLERS ---
  const isDealerMode = formData.customerType === 'other_shop';
  const showCustomerKycFields = !isDealerMode || dealerProvidedCustomerDetails;
  const isNoIdSelected = formData.idProofType === 'No ID (Shop Dealer)';
  const availableIdProofTypes = isDealerMode ? DEALER_ID_PROOF_TYPES : DIRECT_ID_PROOF_TYPES;

  const handleCustomerTypeSwitch = (nextType: CustomerType) => {
    setFormError(null);
    setProofUploadError(null);
    if (nextType === 'other_shop') {
      setIncludeLegalSlip(false);
      setDealerProvidedCustomerDetails(false);
      setProofAttachments([]);
      setFormData((prev) => ({
        ...prev,
        customerType: 'other_shop',
        idProofType: 'No ID (Shop Dealer)',
        idProofNumber: '',
        customerAadhar: '',
        documentProofType: 'No',
        billStatus: 'shop_dealer_no_id'
      }));
    } else {
      setIncludeLegalSlip(true);
      setFormData((prev) => {
        const nextDocProof: DocumentProofType =
          prev.documentProofType === 'No' ? 'Aadhaar Card' : prev.documentProofType;
        return {
          ...prev,
          customerType: 'direct_customer',
          idProofType: prev.idProofType === 'No ID (Shop Dealer)' ? 'Aadhaar Card' : prev.idProofType,
          documentProofType: nextDocProof,
          billStatus: deriveBillStatusFromDocProof(nextDocProof, 'direct_customer')
        };
      });
    }
  };

  const handleDealerCustomerToggle = (hasDetails: boolean) => {
    setDealerProvidedCustomerDetails(hasDetails);
    setFormError(null);
    if (!hasDetails) {
      setFormData((prev) => ({
        ...prev,
        idProofType: 'No ID (Shop Dealer)',
        idProofNumber: '',
        customerAadhar: ''
      }));
    }
  };

  const resetForm = () => {
    setEditingRecordId(null);
    setDraftTokenNo(generateFreshFrpTokenNo());
    setIncludeLegalSlip(true);
    setDealerProvidedCustomerDetails(false);
    setFormError(null);
    setPhotoError(null);
    setProofUploadError(null);
    setProofUploadBusy(false);
    setSignatureDataUrl('');
    setDocPhotoDataUrl('');
    setProofAttachments([]);
    stopCameraStream();
    setIsCameraOpen(false);
    setIsLiveCameraOpen(false);
    setFormData({
      customerType: 'direct_customer',
      customerName: '',
      customerMobile: '',
      customerAadhar: '',
      customerAddress: '',
      idProofType: 'Aadhaar Card',
      idProofNumber: '',
      customerPhotoUrl: '',
      shopName: '',
      shopkeeperName: '',
      shopkeeperMobile: '',
      mobileBrand: 'Samsung',
      modelName: '',
      basebandVersion: '',
      androidVersion: '',
      imei1: '',
      imei2: '',
      serialNumber: '',
      documentProofType: 'Aadhaar Card',
      billStatus: 'aadhar_card_proof',
      workType: 'FRP Unlock',
      charge: 350,
      paymentMode: 'Cash',
      status: 'Completed',
      technicianNotes: '',
      declarationAccepted: true,
      verifiedBy: defaultVerifierName,
      addToLedger: true
    });
  };

  const handleOpenNewEntry = () => {
    resetForm();
    setIsNewEntryOpen(true);
  };

  useEffect(() => {
    if (autoOpenNewEntryNonce > 0 && autoOpenNewEntryNonce !== lastHandledAutoOpenNonceRef.current) {
      lastHandledAutoOpenNonceRef.current = autoOpenNewEntryNonce;
      resetForm();
      setIsNewEntryOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenNewEntryNonce]);

  const handleEditRecord = (record: FrpRecord) => {
    const perms = ROLE_PERMISSIONS[currentUserRole];
    if (!perms.canEditFrp) {
      setStatusMessage('⚠️ Role Restriction: Viewer role cannot edit records.');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    setFormError(null);
    setPhotoError(null);
    setProofUploadError(null);
    setEditingRecordId(record.id);
    const existingLivePhoto = resolveCustomerLivePhoto(record);
    const existingDocPhoto = resolveRecordDocPhoto(record);
    const existingSig = resolveRecordSignature(record);
    const inferredDocProof = inferDocProofFromRecord(record);
    const existingAttachments = localAssetsMap[record.id]?.attachments || [];
    setSignatureDataUrl(existingSig);
    setDocPhotoDataUrl(existingDocPhoto);
    setProofAttachments(inferredDocProof === 'No' ? [] : existingAttachments);
    setIncludeLegalSlip(
      Boolean(existingLivePhoto || existingSig || record.customerType === 'direct_customer')
    );

    const hasDistinctCustomerDetails =
      record.customerType !== 'other_shop' ||
      Boolean(
        record.customerAadhar ||
        record.idProofNumber ||
        record.customerAddress ||
        (record.customerName &&
          record.customerName !== record.shopName &&
          record.customerName !== record.shopkeeperName &&
          record.customerName !== 'Shop Dealer')
      );
    setDealerProvidedCustomerDetails(hasDistinctCustomerDetails);

    const resolvedIdProofType: IdProofType =
      record.idProofType ||
      (record.customerType === 'other_shop' && !record.customerAadhar && !record.idProofNumber
        ? 'No ID (Shop Dealer)'
        : 'Aadhaar Card');

    setFormData({
      customerType: record.customerType,
      customerName: hasDistinctCustomerDetails ? record.customerName : '',
      customerMobile: hasDistinctCustomerDetails ? record.customerMobile : '',
      customerAadhar: record.customerAadhar || '',
      customerAddress: record.customerAddress || '',
      idProofType: resolvedIdProofType,
      idProofNumber: record.idProofNumber || record.customerAadhar || '',
      customerPhotoUrl: existingLivePhoto,
      shopName: record.shopName || '',
      shopkeeperName: record.shopkeeperName || '',
      shopkeeperMobile: record.shopkeeperMobile || '',
      mobileBrand: record.mobileBrand,
      modelName: record.modelName,
      basebandVersion: record.basebandVersion || '',
      androidVersion: record.androidVersion || '',
      imei1: record.imei1 || '',
      imei2: record.imei2 || '',
      serialNumber: record.serialNumber || '',
      documentProofType: inferredDocProof,
      billStatus: record.billStatus || deriveBillStatusFromDocProof(inferredDocProof, record.customerType),
      workType: record.workType,
      charge: record.charge,
      paymentMode: record.paymentMode as any,
      status: record.status as any,
      technicianNotes: record.technicianNotes || '',
      declarationAccepted: record.declarationAccepted,
      verifiedBy: record.verifiedBy || defaultVerifierName,
      addToLedger: false
    });
    setIsNewEntryOpen(true);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;
    setFormError(null);

    const isDealer = formData.customerType === 'other_shop';
    const isDealerOnly = isDealer && !dealerProvidedCustomerDetails;
    const noIdSelected = formData.idProofType === 'No ID (Shop Dealer)';

    const cleanShopName = formData.shopName.trim();
    const cleanShopkeeperName = formData.shopkeeperName.trim();
    const cleanShopkeeperMobile = formData.shopkeeperMobile.replace(/\D/g, '').slice(0, 12);
    const cName = formData.customerName.trim();
    const cMobile = formData.customerMobile.replace(/\D/g, '').slice(0, 12);
    const cleanIdNum = (formData.idProofNumber || formData.customerAadhar).trim();

    if (isDealer && !cleanShopName && !cleanShopkeeperName) {
      setFormError('⚠️ Please enter Dealer Shop Name or Shopkeeper Name (दुकान / डीलर का नाम दर्ज करें)');
      return;
    }

    if (!isDealerOnly) {
      if (!cName) {
        setFormError('⚠️ Please enter Customer / Bringer Name (ग्राहक का नाम दर्ज करें)');
        return;
      }
      if (!isDealer && cMobile.length < 10) {
        setFormError('⚠️ Please enter a valid 10-digit Mobile Number (10 अंकों का वैध मोबाइल नंबर दर्ज करें)');
        return;
      }
      if (isDealer && cMobile.length > 0 && cMobile.length < 10) {
        setFormError('⚠️ Please enter a valid 10-digit Customer Mobile Number (or leave blank)');
        return;
      }
    }

    const mModel = formData.modelName.trim();
    if (!mModel) {
      setFormError('⚠️ Please enter Mobile Model Name (मोबाइल का मॉडल नाम दर्ज करें)');
      return;
    }

    const cleanImei1 = formData.imei1.replace(/\D/g, '').slice(0, 16);
    if (cleanImei1.length < 10) {
      setFormError('⚠️ Please enter or scan a valid IMEI 1 (15-digit IMEI दर्ज करें)');
      return;
    }

    if (includeLegalSlip && !formData.declarationAccepted) {
      setFormError('⚠️ Please confirm the Legal Undertaking declaration checkbox before saving.');
      return;
    }

    const finalCustomerName = isDealerOnly
      ? cleanShopkeeperName || cleanShopName || 'Shop Dealer'
      : cName;
    const finalCustomerMobile = isDealerOnly
      ? cleanShopkeeperMobile
      : cMobile || cleanShopkeeperMobile;
    const finalIdProofType: IdProofType = isDealerOnly ? 'No ID (Shop Dealer)' : formData.idProofType;
    const finalIdNum = isDealerOnly || noIdSelected ? '' : cleanIdNum;
    const finalAadhar =
      !isDealerOnly && !noIdSelected && finalIdProofType === 'Aadhaar Card'
        ? finalIdNum.replace(/\D/g, '').slice(0, 12)
        : finalIdNum;

    // Capture live counter photo & signature when Legal Undertaking Slip toggle is ON,
    // and preserve any uploaded Document Proof files (images/PDFs) in both modes
    const effectiveDocProof: DocumentProofType = formData.documentProofType;
    const effectiveBillStatus: BillStatus = deriveBillStatusFromDocProof(
      effectiveDocProof,
      formData.customerType
    );
    const attachmentsToSave: FrpAttachmentItem[] =
      effectiveDocProof === 'No' ? [] : proofAttachments.slice(0, FRP_MAX_ATTACHMENT_FILES);
    const attachmentsPayload: FrpAttachmentPayload[] = attachmentsToSave.map((att) => ({
      fileName: att.fileName,
      mimeType: att.mimeType,
      base64Data: att.dataUrl,
      docType: effectiveDocProof
    }));
    const firstAttachmentImage = attachmentsToSave.find((att) => isBase64ImageUrl(att.dataUrl))?.dataUrl;

    const capturedPhoto = includeLegalSlip ? formData.customerPhotoUrl || undefined : undefined;
    const capturedSignature = includeLegalSlip ? signatureDataUrl || undefined : undefined;
    const attachedDocJpeg =
      effectiveDocProof === 'No'
        ? isBase64ImageUrl(docPhotoDataUrl)
          ? docPhotoDataUrl
          : undefined
        : firstAttachmentImage || (isBase64ImageUrl(docPhotoDataUrl) ? docPhotoDataUrl : undefined);

    const payload = {
      customerType: formData.customerType,
      customerName: finalCustomerName,
      customerMobile: finalCustomerMobile,
      customerAadhar: finalAadhar,
      customerAddress: isDealerOnly ? '' : formData.customerAddress.trim(),
      idProofType: finalIdProofType,
      idProofNumber: finalIdNum,
      customerPhotoUrl: capturedPhoto,
      shopName: isDealer ? cleanShopName : '',
      shopkeeperName: isDealer ? cleanShopkeeperName : '',
      shopkeeperMobile: isDealer ? cleanShopkeeperMobile : '',
      mobileBrand: formData.mobileBrand,
      modelName: mModel,
      basebandVersion: formData.basebandVersion.trim(),
      androidVersion: formData.androidVersion.trim(),
      imei1: cleanImei1,
      imei2: formData.imei2.replace(/\D/g, '').slice(0, 16) || '',
      serialNumber: formData.serialNumber.trim() || '',
      documentProofType: effectiveDocProof,
      billStatus: effectiveBillStatus,
      workType: formData.workType,
      charge: Number(formData.charge) || 0,
      paymentMode: formData.paymentMode,
      status: formData.status,
      technicianNotes: formData.technicianNotes.trim(),
      declarationAccepted: includeLegalSlip ? formData.declarationAccepted : false,
      verifiedBy: formData.verifiedBy.trim() || defaultVerifierName
    };

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      if (editingRecordId) {
        const existingRec = frpRecords.find((r) => r.id === editingRecordId);
        const editPayload = includeLegalSlip
          ? payload
          : { ...payload, customerPhotoUrl: existingRec?.customerPhotoUrl };
        updateFrpRecord(editingRecordId, editPayload, {
          deferDriveSync: Boolean(includeLegalSlip && uploadFrpSlipToDrive),
          docImageBase64: attachedDocJpeg,
          attachments: attachmentsPayload.length > 0 ? attachmentsPayload : undefined
        });

        if (
          (includeLegalSlip && (capturedPhoto || capturedSignature)) ||
          attachedDocJpeg ||
          attachmentsToSave.length > 0
        ) {
          saveFrpLocalAssets(editingRecordId, {
            livePhotoDataUrl: capturedPhoto,
            docPhotoDataUrl: attachedDocJpeg,
            signatureDataUrl: capturedSignature,
            attachments: attachmentsToSave
          }).catch(() => {});
          setLocalAssetsMap((prev) => ({
            ...prev,
            [editingRecordId]: {
              recordId: editingRecordId,
              livePhotoDataUrl: capturedPhoto || prev[editingRecordId]?.livePhotoDataUrl,
              docPhotoDataUrl: attachedDocJpeg || prev[editingRecordId]?.docPhotoDataUrl,
              signatureDataUrl: capturedSignature || prev[editingRecordId]?.signatureDataUrl,
              attachments: attachmentsToSave.length > 0 ? attachmentsToSave : prev[editingRecordId]?.attachments,
              capturedAt: prev[editingRecordId]?.capturedAt || new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }
          }));
        }

        const updatedRec = existingRec ? { ...existingRec, ...editPayload } : null;
        if (includeLegalSlip && updatedRec && uploadFrpSlipToDrive) {
          setPendingSlipAutoUpload({
            record: updatedRec,
            livePhotoUrl: capturedPhoto,
            docPhotoDataUrl: attachedDocJpeg,
            signatureDataUrl: capturedSignature,
            attachments: attachmentsPayload.length > 0 ? attachmentsPayload : undefined
          });
        }
        if (updatedRec) {
          setJustSavedRecord(updatedRec);
          setPrintSlipMode('full_audit');
          setSavedConfirmation({
            record: updatedRec,
            hasLegalSlip: includeLegalSlip || updatedRec.customerType === 'direct_customer'
          });
        }

        setIsNewEntryOpen(false);
        resetForm();
        setStatusMessage(
          `✅ Entry updated & synced to Google Sheet! Job ID: ${updatedRec?.tokenNo || ''} (${payload.customerName} - ${payload.modelName})`
        );
        setTimeout(() => setStatusMessage(null), 5000);
      } else {
        // Unified Save & Complete flow for BOTH Customer and Other Shop / Dealer modes:
        // 1) Saves to Firebase Firestore (+ updates Dealer Ledger/Khata in Dealer mode)
        // 2) Auto-syncs in background to Google Apps Script (action: "save_frp_entry")
        // 3) Opens instant Post-Save WhatsApp & Legal Slip confirmation popup on the same screen
        const shouldGenerateSlip = includeLegalSlip;
        const payloadWithFreshToken = {
          ...payload,
          tokenNo: draftTokenNo || generateFreshFrpTokenNo()
        } as Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string; tokenNo?: string };
        const newRec = addFrpRecord(payloadWithFreshToken, formData.addToLedger, {
          deferDriveSync: Boolean(shouldGenerateSlip && uploadFrpSlipToDrive),
          docImageBase64: attachedDocJpeg,
          attachments: attachmentsPayload.length > 0 ? attachmentsPayload : undefined
        });
        setIsNewEntryOpen(false);
        resetForm();
        if (newRec) {
          if (
            (shouldGenerateSlip && (capturedPhoto || capturedSignature)) ||
            attachedDocJpeg ||
            attachmentsToSave.length > 0
          ) {
            saveFrpLocalAssets(newRec.id, {
              livePhotoDataUrl: capturedPhoto,
              docPhotoDataUrl: attachedDocJpeg,
              signatureDataUrl: capturedSignature,
              attachments: attachmentsToSave,
              capturedAt: newRec.date
            }).catch(() => {});
            setLocalAssetsMap((prev) => ({
              ...prev,
              [newRec.id]: {
                recordId: newRec.id,
                livePhotoDataUrl: capturedPhoto,
                docPhotoDataUrl: attachedDocJpeg,
                signatureDataUrl: capturedSignature,
                attachments: attachmentsToSave,
                capturedAt: newRec.date,
                updatedAt: new Date().toISOString()
              }
            }));
          }
          if (shouldGenerateSlip && uploadFrpSlipToDrive) {
            setPendingSlipAutoUpload({
              record: newRec,
              livePhotoUrl: capturedPhoto,
              docPhotoDataUrl: attachedDocJpeg,
              signatureDataUrl: capturedSignature,
              attachments: attachmentsPayload.length > 0 ? attachmentsPayload : undefined
            });
          }
          setJustSavedRecord(newRec);
          setPrintSlipMode('full_audit');
          setSavedConfirmation({
            record: newRec,
            hasLegalSlip: shouldGenerateSlip || newRec.customerType === 'direct_customer'
          });
          setStatusMessage(
            `✅ Entry Saved & Synced to Google Sheet! Job ID: ${newRec.tokenNo} (${newRec.customerName} - ${newRec.modelName})`
          );
        }
        setTimeout(() => setStatusMessage(null), 6000);
      }
    } finally {
      window.setTimeout(() => {
        isSubmittingRef.current = false;
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }, 250);
    }
  };

  const getDealerPendingLedgerBalance = (record: FrpRecord): number | null => {
    if (record.customerType !== 'other_shop') return null;
    const targetPhone = (record.shopkeeperMobile || record.customerMobile || '').replace(/\D/g, '').slice(-10);
    const candidateNames = [record.shopName, record.shopkeeperName, record.customerName]
      .map((n) => (n || '').trim().toLowerCase())
      .filter(Boolean);

    const matchedParty = khataParties.find((p) => {
      const pPhone = (p.phone || '').replace(/\D/g, '').slice(-10);
      if (targetPhone.length === 10 && pPhone === targetPhone) return true;
      const pName = (p.name || '').trim().toLowerCase();
      return candidateNames.includes(pName);
    });

    if (!matchedParty) {
      return record.paymentMode === 'Pending' ? Math.max(0, Number(record.charge) || 0) : 0;
    }

    const partyEntries = khataEntries.filter((e) => e.partyId === matchedParty.id);
    const balance = partyEntries.reduce(
      (sum, entry) => sum + (entry.entryType === 'udhaar' ? Number(entry.amount) || 0 : -(Number(entry.amount) || 0)),
      0
    );
    return Math.max(0, Math.round(balance));
  };

  const getRecordTechnicalNotes = (record: FrpRecord): string => {
    const ext = record as FrpRecord & { technicalNotes?: string; notes?: string };
    return (record.technicianNotes ?? ext.technicalNotes ?? ext.notes ?? '').trim();
  };

  const cleanIndianTenDigits = (rawPhone?: string): string => {
    let digits = (rawPhone || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    if (digits.length > 12 && digits.startsWith('91')) digits = digits.slice(-10);
    return digits.length === 10 ? digits : '';
  };

  const openDirectFrpWhatsAppChat = (rawPhone: string, message: string): boolean => {
    const clean10 = cleanIndianTenDigits(rawPhone);
    if (!clean10) return false;
    const waUrl = `https://wa.me/91${clean10}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    return true;
  };

  const buildFrpWhatsAppBillMessage = (record: FrpRecord, pendingLedgerBalance: number | null): string => {
    const resolvedShopName = (shopProfile?.shopName || DEFAULT_SHOP_PROFILE.shopName || 'Shivaji Mobile').trim();
    const resolvedCity = (shopProfile?.city || 'Bagdona').trim();
    const isDealer = record.customerType === 'other_shop';
    const partyDisplay = isDealer
      ? record.shopName && record.shopkeeperName && record.shopName.toLowerCase() !== record.shopkeeperName.toLowerCase()
        ? `${record.shopName} (${record.shopkeeperName})`
        : record.shopName || record.shopkeeperName || record.customerName
      : record.customerName;

    const paymentLabel =
      record.paymentMode === 'Pending'
        ? 'Udhaar (Pending)'
        : `Paid (${record.paymentMode || 'Cash'})`;

    const formattedDate = new Date(record.date || Date.now()).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const techNotes = getRecordTechnicalNotes(record);

    const lines: string[] = [
      `*${resolvedShopName.toUpperCase()}, ${resolvedCity.toUpperCase()}*`,
      `_FRP / Software Service Receipt_`,
      `--------------------------------`,
      `Job ID: *${record.tokenNo}*`,
      `Date: ${formattedDate}`,
      `${isDealer ? 'Dealer / Shop' : 'Customer'}: *${partyDisplay}*`,
      `Mobile Model: *${record.mobileBrand} ${record.modelName}*`,
      `IMEI: ${record.imei1}${record.imei2 ? ` / ${record.imei2}` : ''}`,
      `Service: ${record.workType || 'FRP / Software Unlock'}`,
      `Document Proof: *${record.documentProofType || inferDocProofFromRecord(record)}*`
    ];

    if (techNotes) {
      lines.push(`Technical Notes: ${techNotes}`);
    }

    lines.push(
      `Amount: *₹${Number(record.charge || 0).toLocaleString('en-IN')}*`,
      `Payment Status: *${paymentLabel}*`
    );

    if (isDealer && pendingLedgerBalance !== null) {
      lines.push(
        pendingLedgerBalance > 0
          ? `Pending Ledger Balance: *₹${pendingLedgerBalance.toLocaleString('en-IN')}*`
          : `Pending Ledger Balance: *₹0 (Account Clear)*`
      );
    }

    if (!isDealer) {
      lines.push(`Legal Undertaking Slip: Confirmed & Recorded`);
    }

    lines.push(`--------------------------------`);
    lines.push(`Thank you for visiting ${resolvedShopName}, ${resolvedCity}!`);
    return lines.join('\n');
  };

  const buildReceiptPngFileName = (record: FrpRecord) => {
    const safeName = (
      record.customerType === 'other_shop'
        ? record.shopName || record.shopkeeperName || record.customerName || 'Dealer'
        : record.customerName || 'Customer'
    )
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    return `Shivaji_Receipt_${record.tokenNo}_${safeName || 'Bill'}.png`;
  };

  const handleSendConfirmedBillWhatsApp = async (record: FrpRecord) => {
    if (whatsAppSharingId) return;
    let targetPhone =
      record.customerType === 'other_shop'
        ? record.shopkeeperMobile || record.customerMobile
        : record.customerMobile;

    if (!cleanIndianTenDigits(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: record.customerType === 'other_shop' ? 'Enter Dealer WhatsApp Number' : 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit mobile number to open the direct WhatsApp chat with this bill.',
        initialValue: targetPhone,
        confirmLabel: 'Send WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
    }

    if (!cleanIndianTenDigits(targetPhone)) {
      notify('Please enter a valid 10-digit Indian WhatsApp number.', 'error');
      return;
    }

    setWhatsAppSharingId(record.id);
    try {
      const dealerBalance = getDealerPendingLedgerBalance(record);
      const msg = buildFrpWhatsAppBillMessage(record, dealerBalance);
      openDirectFrpWhatsAppChat(targetPhone, msg);
      notify('Opened WhatsApp chat with FRP bill details.', 'success');
    } finally {
      setWhatsAppSharingId(null);
    }
  };

  const handleDownloadConfirmedReceiptPng = async (
    record: FrpRecord,
    elementId: string = 'shivaji-frp-confirmed-receipt-export'
  ) => {
    if (downloadingPngId) return;
    setDownloadingPngId(record.id);
    try {
      await downloadElementAsPng({
        elementId,
        fileName: buildReceiptPngFileName(record),
        pixelRatio: 3,
        backgroundColor: '#F7F5F0'
      });
      notify(`Receipt PNG downloaded for ${record.tokenNo}!`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not download receipt PNG.', 'error');
    } finally {
      setDownloadingPngId(null);
    }
  };

  const handleShareLedgerRecordWhatsApp = async (record: FrpRecord) => {
    if (whatsAppSharingId) return;
    let targetPhone =
      record.customerType === 'other_shop'
        ? record.shopkeeperMobile || record.customerMobile
        : record.customerMobile;

    if (!cleanIndianTenDigits(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: record.customerType === 'other_shop' ? 'Enter Dealer WhatsApp Number' : 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit mobile number to open the direct WhatsApp chat with this bill.',
        initialValue: targetPhone,
        confirmLabel: 'Send WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
    }

    if (!cleanIndianTenDigits(targetPhone)) {
      notify('Please enter a valid 10-digit Indian WhatsApp number.', 'error');
      return;
    }

    setWhatsAppSharingId(record.id);
    try {
      const dealerBalance = getDealerPendingLedgerBalance(record);
      const msg = buildFrpWhatsAppBillMessage(record, dealerBalance);
      openDirectFrpWhatsAppChat(targetPhone, msg);
      notify('Opened WhatsApp chat with FRP bill details.', 'success');
    } finally {
      setWhatsAppSharingId(null);
    }
  };

  const handleDownloadLedgerReceiptPng = async (record: FrpRecord) => {
    if (downloadingPngId) return;
    setDownloadingPngId(record.id);
    setLedgerShareRecord(record);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      await downloadElementAsPng({
        elementId: 'shivaji-frp-ledger-receipt-export',
        fileName: buildReceiptPngFileName(record),
        pixelRatio: 3,
        backgroundColor: '#F7F5F0'
      });
      notify(`Receipt PNG downloaded for ${record.tokenNo}!`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not download receipt PNG.', 'error');
    } finally {
      setLedgerShareRecord(null);
      setDownloadingPngId(null);
    }
  };

  const openRecordPrintOrReceiptModal = (record: FrpRecord) => {
    setPrintSlipMode('full_audit');
    setPrintTemplateKind(record.customerType === 'other_shop' ? 'receipt' : 'legal_slip');
    setSelectedRecordForPrint(record);
  };

  const buildSlipFileName = (record: FrpRecord) => {
    const safeName = (record.customerName || 'Customer')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    return printTemplateKind === 'receipt'
      ? `Shivaji_Receipt_${record.tokenNo}_${safeName || 'Bill'}.png`
      : `Shivaji_Undertaking_${record.tokenNo}_${safeName || 'Slip'}.png`;
  };

  const buildSlipSummaryText = (record: FrpRecord) => {
    if (printTemplateKind === 'receipt') {
      return buildFrpWhatsAppBillMessage(record, getDealerPendingLedgerBalance(record));
    }
    const techNotes = getRecordTechnicalNotes(record);
    const lines = [
      `SHIVAJI MOBILE — Undertaking & Service Slip`,
      `Job ID: ${record.tokenNo}`,
      `Device: ${record.mobileBrand} ${record.modelName}`,
      `Work: ${record.workType}`
    ];
    if (techNotes) {
      lines.push(`Technical Notes: ${techNotes}`);
    }
    lines.push(
      `Charge: ₹${record.charge} (${record.paymentMode})`,
      `Thank you for visiting Shivaji Mobile, Bagdona!`
    );
    return lines.join('\n');
  };

  const handleShareSlipWhatsApp = async (record: FrpRecord) => {
    if (slipActionBusy) return;
    let targetPhone =
      record.customerType === 'other_shop'
        ? record.shopkeeperMobile || record.customerMobile
        : record.customerMobile;

    if (!cleanIndianTenDigits(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: record.customerType === 'other_shop' ? 'Enter Dealer WhatsApp Number' : 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit mobile number to open the direct WhatsApp chat with this bill.',
        initialValue: targetPhone,
        confirmLabel: 'Send WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
    }

    if (!cleanIndianTenDigits(targetPhone)) {
      notify('Please enter a valid 10-digit Indian WhatsApp number.', 'error');
      return;
    }

    setSlipActionBusy('whatsapp');
    try {
      openDirectFrpWhatsAppChat(targetPhone, buildSlipSummaryText(record));
      notify('Opened WhatsApp chat with FRP bill details.', 'success');
    } finally {
      setSlipActionBusy(null);
    }
  };

  const handleSystemShareSlip = async (record: FrpRecord) => {
    if (slipActionBusy) return;
    setSlipActionBusy('system-share');
    try {
      const result = await shareElementViaSystemSheet({
        elementId: 'shivaji-legal-slip-export',
        fileName: buildSlipFileName(record),
        text: buildSlipSummaryText(record),
        title: `Shivaji Mobile Undertaking Slip - ${record.tokenNo}`,
        pixelRatio: 3,
        backgroundColor: '#F7F5F0'
      });
      if (result.method !== 'cancelled') {
        notify(result.message, 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'Could not share undertaking slip file.', 'error');
    } finally {
      setSlipActionBusy(null);
    }
  };

  const handleDownloadSlipPng = async (record: FrpRecord) => {
    if (slipActionBusy) return;
    setSlipActionBusy('download');
    try {
      await downloadElementAsPng({
        elementId: 'shivaji-legal-slip-export',
        fileName: buildSlipFileName(record),
        pixelRatio: 3,
        backgroundColor: '#F7F5F0'
      });
      notify('HD Legal Undertaking Slip PNG downloaded!', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not download undertaking slip PNG.', 'error');
    } finally {
      setSlipActionBusy(null);
    }
  };

  const handleManualUploadSlipToDrive = async (record: FrpRecord) => {
    if (slipActionBusy || !uploadFrpSlipToDrive) return;
    setSlipActionBusy('drive');
    try {
      const slipJpeg = await captureElementAsCompressedJpeg({
        elementId: 'shivaji-legal-slip-export',
        maxWidth: 1024,
        quality: 0.8,
        pixelRatio: 2,
        backgroundColor: '#F7F5F0'
      });
      const localDocJpeg = localAssetsMap[record.id]?.docPhotoDataUrl;
      const validDocBase64 = isBase64ImageUrl(localDocJpeg) ? localDocJpeg : undefined;
      const storedAttachments: FrpAttachmentPayload[] | undefined =
        localAssetsMap[record.id]?.attachments && localAssetsMap[record.id]!.attachments!.length > 0
          ? localAssetsMap[record.id]!.attachments!.map((att) => ({
              fileName: att.fileName,
              mimeType: att.mimeType,
              base64Data: att.dataUrl,
              docType: record.documentProofType || att.docType || inferDocProofFromRecord(record)
            }))
          : undefined;
      const outcome = await uploadFrpSlipToDrive(record, slipJpeg, validDocBase64, storedAttachments);
      if (outcome.status === 'synced') {
        notify(
          validDocBase64 || (storedAttachments && storedAttachments.length > 0)
            ? 'Legal Undertaking Slip & Document Proof uploaded to Google Drive & FRP Sheet!'
            : 'Legal Undertaking Slip uploaded to Google Drive & logged in Google Sheet!',
          'success'
        );
      } else if (outcome.status === 'pending') {
        notify('Offline: Slip queued for automatic Google Drive & Sheet sync.', 'info');
      } else {
        notify(`Sync Failed: ${outcome.error || 'Upload error'}`, 'error');
      }
    } catch (err: any) {
      notify(`Sync Failed: ${err?.message || 'Could not capture slip image'}`, 'error');
    } finally {
      setSlipActionBusy(null);
    }
  };

  // --- FILTERED RECORDS (SEARCH INCLUDES ACTUAL AND MASKED VALUES) ---
  const filteredRecords = useMemo(() => {
    return frpRecords.filter(rec => {
      // 1. Search across raw numbers AND masked strings
      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        const matchesCustomer = rec.customerName?.toLowerCase().includes(term);
        const matchesMobile = rec.customerMobile?.toLowerCase().includes(term);
        const matchesAadhar = rec.customerAadhar?.toLowerCase().includes(term);
        const matchesIdProof = rec.idProofNumber?.toLowerCase().includes(term);
        const matchesImei1 = rec.imei1?.toLowerCase().includes(term);
        const matchesImei2 = rec.imei2?.toLowerCase().includes(term);
        const matchesModel = rec.modelName?.toLowerCase().includes(term);
        const matchesBrand = rec.mobileBrand?.toLowerCase().includes(term);
        const matchesToken = rec.tokenNo?.toLowerCase().includes(term);
        const matchesShop = rec.shopName?.toLowerCase().includes(term);

        if (!matchesCustomer && !matchesMobile && !matchesAadhar && !matchesIdProof && 
            !matchesImei1 && !matchesImei2 && !matchesModel && !matchesBrand && 
            !matchesToken && !matchesShop) {
          return false;
        }
      }

      // 2. Brand Filter
      if (selectedBrand !== 'all' && rec.mobileBrand !== selectedBrand) {
        return false;
      }

      // 3. Source Filter
      if (selectedSource !== 'all' && rec.customerType !== selectedSource) {
        return false;
      }

      // 4. Status Filter
      if (selectedStatus !== 'all' && rec.status !== selectedStatus) {
        return false;
      }

      // 5. Date Filter
      if (dateFilter !== 'all') {
        const recDate = new Date(rec.date);
        const now = new Date();
        if (dateFilter === 'today') {
          const isToday = recDate.getDate() === now.getDate() && recDate.getMonth() === now.getMonth() && recDate.getFullYear() === now.getFullYear();
          if (!isToday) return false;
        } else if (dateFilter === 'week') {
          const diffDays = (now.getTime() - recDate.getTime()) / (1000 * 3600 * 24);
          if (diffDays > 7) return false;
        } else if (dateFilter === 'month') {
          const diffDays = (now.getTime() - recDate.getTime()) / (1000 * 3600 * 24);
          if (diffDays > 30) return false;
        }
      }

      return true;
    });
  }, [frpRecords, searchTerm, selectedBrand, selectedSource, selectedStatus, dateFilter]);

  // --- STATS ---
  const stats = useMemo(() => {
    const totalCount = frpRecords.length;
    const directCount = frpRecords.filter(r => r.customerType === 'direct_customer').length;
    const shopCount = frpRecords.filter(r => r.customerType === 'other_shop').length;
    const totalRev = frpRecords.reduce((acc, r) => acc + (r.charge || 0), 0);
    const suspiciousCount = frpRecords.filter(r => r.status === 'Suspicious / Rejected').length;

    const now = new Date();
    const todayCount = frpRecords.filter(r => {
      const d = new Date(r.date);
      return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    return { totalCount, directCount, shopCount, totalRev, suspiciousCount, todayCount };
  }, [frpRecords]);

  // --- 1-CLICK CLIPBOARD COPY FOR WHATSAPP / RECORD ---
  const copyPoliceText = (record: FrpRecord) => {
    const isRevealed = isMasterRevealed || isFieldRevealed(`${record.id}_aadhar`);
    const proof = getProofSummary(record, !isRevealed);
    
    const formatted = `📱 ${resolvedShop.shopName.toUpperCase()} - SOFTWARE SERVICE & OWNERSHIP RECORD
----------------------------------------
Token No: ${record.tokenNo}
Date/Time: ${new Date(record.date).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
Source: ${record.customerType === 'other_shop' ? `Other Shop: ${record.shopName} (${record.shopkeeperName})` : 'Direct Walk-in Customer'}

[CUSTOMER / OWNER IDENTITY]
Name: ${record.customerName}
Mobile: ${isRevealed ? record.customerMobile : maskMobile(record.customerMobile)}
Aadhaar / ID No: ${record.customerAadhar ? (isRevealed ? record.customerAadhar : maskAadhaar(record.customerAadhar)) : (record.idProofNumber ? (isRevealed ? record.idProofNumber : maskIdNumber(record.idProofNumber)) : 'Not Provided (Self Undertaking)')}
Address: ${record.customerAddress || 'Local Resident'}

[OWNERSHIP & IDENTITY PROOF VERIFICATION]
${proof.ownershipDisplay}
${proof.idDisplay}

[DEVICE TECHNICAL IDENTITY]
Brand & Model: ${record.mobileBrand} ${record.modelName}
Baseband / Software: ${record.basebandVersion || 'N/A'}
IMEI 1: ${isRevealed ? record.imei1 : maskImei(record.imei1)}
IMEI 2: ${record.imei2 ? (isRevealed ? record.imei2 : maskImei(record.imei2)) : 'N/A'}

[WORK & LEGAL VERIFICATION]
Work Done: ${record.workType}
Charges: ₹${record.charge} (${record.paymentMode})
Status: ${record.status}
Declaration: Undertaking Signed (Original Owner)
Verified By: ${record.verifiedBy || `${resolvedShop.shopName} Team`}
----------------------------------------`;

    navigator.clipboard.writeText(formatted);
    setCopiedId(record.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // --- EXPORT TO CSV / EXCEL ---
  const handleExportCSV = (isMasked: boolean) => {
    if (frpRecords.length === 0) {
      notify('No records to export!', 'info');
      return;
    }

    const perms = ROLE_PERMISSIONS[currentUserRole];
    if (!isMasked && !perms.canExportFullCsv) {
      notify('Role Restriction: Only Owner/Admin can export full unmasked master CSV.', 'warning');
      return;
    }

    const headers = [
      'Token No',
      'Date & Time',
      'Customer Type',
      'Customer Name',
      'Mobile Number',
      'Aadhaar Number',
      'Address',
      'Shop Name (If Dealer)',
      'Brand',
      'Model Name',
      'Baseband Version',
      'IMEI 1',
      'IMEI 2',
      'Ownership Proof',
      'Ownership Status',
      'ID Proof Detail',
      'ID Verification Status',
      'Work Type',
      'Charge ₹',
      'Payment Mode',
      'Status',
      'Technician Notes',
      'Verified By'
    ];

    const rows = frpRecords.map(r => {
      const p = getProofSummary(r, isMasked);
      const mob = isMasked ? maskMobile(r.customerMobile) : r.customerMobile;
      const aadhar = isMasked ? maskAadhaar(r.customerAadhar) : (r.customerAadhar || '');
      const imei1 = isMasked ? maskImei(r.imei1) : r.imei1;
      const imei2 = isMasked ? (r.imei2 ? maskImei(r.imei2) : '') : (r.imei2 || '');

      return [
        escapeCsvCell(r.tokenNo),
        escapeCsvCell(new Date(r.date).toLocaleString('en-IN')),
        escapeCsvCell(r.customerType === 'other_shop' ? 'Shop / Dealer' : 'Direct Customer'),
        escapeCsvCell(r.customerName),
        escapeCsvCell(mob),
        escapeCsvCell(aadhar),
        escapeCsvCell(r.customerAddress || ''),
        escapeCsvCell(r.shopName || ''),
        escapeCsvCell(r.mobileBrand),
        escapeCsvCell(r.modelName),
        escapeCsvCell(r.basebandVersion || ''),
        escapeCsvCell(imei1),
        escapeCsvCell(imei2),
        escapeCsvCell(p.ownershipProofName),
        escapeCsvCell(p.ownershipStatus),
        escapeCsvCell(p.idProofName),
        escapeCsvCell(p.idStatus),
        escapeCsvCell(r.workType),
        escapeCsvCell(r.charge),
        escapeCsvCell(r.paymentMode),
        escapeCsvCell(r.status),
        escapeCsvCell(r.technicianNotes || ''),
        escapeCsvCell(r.verifiedBy || '')
      ];
    });

    const prefix = isMasked ? 'Masked_Safe' : 'Master_Full';
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Shivaji_Mobile_FRP_${prefix}_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setIsExportModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* ========================================================================= */}
      {/* TOP HERO & POLICE REGISTER HEADER BANNER */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-gradient-to-r dark:from-[#111827] dark:via-[#162033] dark:to-[#111827] shadow-xs dark:shadow-xl border border-teal-200 dark:border-teal-500/40 p-5 rounded-3xl shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-teal-50 dark:bg-teal-500/15 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5">
              <div className="p-2 bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/40 rounded-xl text-teal-700 dark:text-teal-300 shadow-sm">
                <ShieldCheck size={24} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-wide">
                    Software & FRP Register
                  </h1>
                  <span className="bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/40 text-teal-700 dark:text-teal-300 text-[10px] font-mono px-2 py-0.5 rounded-full font-bold uppercase">
                    POLICE RECORD READY
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  सॉफ्टवेयर अनलॉकिंग, IMEI रिकॉर्ड, आधार सत्यापन एवं ग्राहक सुरक्षा शपथ-पत्र रजिस्टर
                </p>
              </div>
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingDriveSync}
              onClick={handleTestDriveSync}
              className="flex items-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl text-xs font-mono shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60"
              title="Send a test row + tiny JPEG to Google Apps Script to verify Drive & Google Sheet connection immediately"
            >
              <RefreshCw size={13} className={testingDriveSync ? 'animate-spin' : ''} />
              <span>{testingDriveSync ? 'TESTING SYNC...' : 'TEST DRIVE SYNC'}</span>
            </button>

            {onPullFrpFromSheet && (
              <button
                type="button"
                disabled={pullingFromSheet}
                onClick={handlePullFromSheetClick}
                className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs font-mono shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                title="Fetch all existing rows from Shivaji Mobile FRP Register Google Sheet, merge safely without deleting anything, and save straight to Firestore"
              >
                <Download size={13} className={pullingFromSheet ? 'animate-bounce' : ''} />
                <span>{pullingFromSheet ? 'PULLING...' : 'PULL FROM SHEET'}</span>
              </button>
            )}

            {missingFrpSalesCount > 0 && onSyncMissingFrpSales && (
              <button
                type="button"
                disabled={syncingMissingSales}
                onClick={handleSyncMissingSalesClick}
                className="flex items-center gap-1.5 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl text-xs font-mono shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                title="Create missing linked tx_frp_<id> sale transactions in Dashboard/POS & Firestore without double-counting"
              >
                <CheckCircle2 size={13} className={syncingMissingSales ? 'animate-pulse' : ''} />
                <span>{syncingMissingSales ? 'SYNCING SALES...' : `SYNC MISSING SALES (${missingFrpSalesCount})`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openSafeUrl(driveTestResult?.sheetUrl || sheetLinkInfo.url)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs font-mono shadow-sm transition-all active:scale-95 cursor-pointer"
              title="Open Shivaji_Mobile_FRP_Register in Google Sheets (view, download Excel/PDF, or share)"
            >
              <FileSpreadsheet size={14} />
              <span>OPEN FRP GOOGLE SHEET</span>
              <ExternalLink size={12} />
            </button>

            {pendingFrpDriveCount > 0 && retryFrpDriveSync && (
              <button
                type="button"
                disabled={retryingDriveId !== null}
                onClick={() => handleTriggerDriveSync()}
                className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer disabled:opacity-60"
                title="Pending or failed FRP entries queued to upload to Google Drive & Google Sheets"
              >
                <RefreshCw size={13} className={retryingDriveId ? 'animate-spin' : ''} />
                <span>RETRY PENDING ({pendingFrpDriveCount})</span>
              </button>
            )}

            <button
              onClick={() => setIsLegalHelpOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-mono transition-all cursor-pointer"
              title="Police rules and legal guidelines"
            >
              <HelpCircle size={14} className="text-blue-600 dark:text-blue-400" />
              <span>LEGAL RULES</span>
            </button>

            <button
              onClick={() => setIsExportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-mono transition-all cursor-pointer"
              title="Export complete register to CSV/Excel"
            >
              <Download size={14} className="text-emerald-700 dark:text-emerald-400" />
              <span>EXCEL EXPORT</span>
            </button>

            <button
              onClick={() => setIsPrintAllOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-mono transition-all cursor-pointer"
              title="Print register book"
            >
              <Printer size={14} className="text-blue-600 dark:text-blue-400" />
              <span>PRINT REGISTER</span>
            </button>

            <button
              onClick={handleOpenNewEntry}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-teal-600 to-blue-600 hover:from-teal-700 hover:to-blue-700 text-white font-bold rounded-xl text-xs font-mono shadow-lg shadow-[#2DD4BF]/20 transition-all active:scale-95 cursor-pointer"
            >
              <Plus size={16} className="stroke-[3]" />
              <span>+ NEW FRP / UNLOCK ENTRY</span>
            </button>
          </div>
        </div>

        {/* INLINE TEST DRIVE SYNC DIAGNOSTIC RESULT */}
        {driveTestResult && (
          <div
            className={`mt-3 relative z-10 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border text-xs font-mono ${
              driveTestResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {driveTestResult.ok ? (
                <CheckCircle2 size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle size={15} className="shrink-0 text-rose-600 dark:text-rose-400" />
              )}
              <span className="break-words">{driveTestResult.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {driveTestResult.sheetUrl && (
                <button
                  type="button"
                  onClick={() => openSafeUrl(driveTestResult.sheetUrl!)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                >
                  Open Sheet
                </button>
              )}
              {driveTestResult.fileUrl && (
                <button
                  type="button"
                  onClick={() => openSafeUrl(driveTestResult.fileUrl!)}
                  className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold cursor-pointer"
                >
                  View Test Photo
                </button>
              )}
              <button
                type="button"
                onClick={() => setDriveTestResult(null)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                title="Dismiss"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {/* 3-LAYER SECURITY CONTROLS BAR */}
        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-[#0B0E17]/80 p-3 rounded-2xl border">
          <div className="flex flex-wrap items-center gap-3">
            {/* Active User Role Selector */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 font-bold flex items-center gap-1">
                <Key size={12} className="text-teal-700 dark:text-teal-300" />
                Role:
              </span>
              {isAdmin ? (
                <select
                  value={currentUserRole}
                  onChange={(e) => handleRoleChange(e.target.value as AppUserRole)}
                  className="bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 text-xs font-mono text-slate-900 dark:text-white px-2.5 py-1 rounded-lg focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 cursor-pointer"
                >
                  <option value="ADMIN">👑 Owner / Admin (Full Access)</option>
                  <option value="MANAGER">👔 Manager (Show on Click)</option>
                  <option value="SALES_STAFF">👷 Staff (Masked Only)</option>
                  <option value="VIEWER">👁️ Viewer (Read Only Masked)</option>
                </select>
              ) : (
                <span className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-mono text-sky-700 dark:text-sky-300 px-2.5 py-1 rounded-lg">
                  👷 Staff (Masked Only • Owner PIN Required to Elevate)
                </span>
              )}
            </div>

            {/* Privacy Protection Badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 rounded-lg text-[10px] font-mono">
              <Lock size={11} />
              <span>Layer 1: Visual Masking Active (Aadhaar & IMEI Protected)</span>
            </div>
          </div>

          {/* Master Show / Hide Toggle with Auto-Hide Countdown */}
          <div className="flex items-center gap-2">
            {isMasterRevealed ? (
              <button
                onClick={toggleMasterReveal}
                className="flex items-center gap-2 px-3 py-1 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-mono font-bold rounded-lg transition-all cursor-pointer shadow-sm animate-pulse"
                title="Click to re-lock sensitive numbers immediately"
              >
                <Timer size={13} />
                <span>UNLOCKED ({masterRemainingSec}s) — CLICK TO LOCK</span>
              </button>
            ) : (
              <button
                onClick={toggleMasterReveal}
                className="flex items-center gap-1.5 px-3 py-1 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-[#2DD4BF]/50 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-mono rounded-lg transition-all cursor-pointer"
                title="Temporarily show full Aadhaar and IMEI for 10 seconds"
              >
                <Eye size={13} className="text-teal-700 dark:text-teal-300" />
                <span>👁 Reveal All (10s Auto-Lock)</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Highlight Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
          <div className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase">Total Unlocks (कुल कार्य)</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-lg font-black text-slate-900 dark:text-white font-mono">{stats.totalCount}</span>
              <span className="text-[10px] font-mono text-teal-700 dark:text-teal-300 font-semibold">({stats.todayCount} Today)</span>
            </div>
          </div>

          <div className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase">Direct Customers / Shops</span>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-lg font-black text-blue-600 dark:text-blue-400 font-mono">{stats.directCount}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">cust</span>
              <span className="text-gray-600">/</span>
              <span className="text-lg font-black text-purple-700 dark:text-purple-400 font-mono">{stats.shopCount}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">shops</span>
            </div>
          </div>

          <div className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase">Total Software Rev (कमाई)</span>
            <div className="mt-0.5">
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-400 font-mono">{formatCurrency(stats.totalRev)}</span>
            </div>
          </div>

          <div className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase">Suspicious / Flagged</span>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className={`text-lg font-black font-mono ${stats.suspiciousCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                {stats.suspiciousCount}
              </span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">({stats.suspiciousCount === 0 ? 'All Safe' : 'Alert'})</span>
            </div>
          </div>
        </div>
      </div>

      {/* STATUS & FEEDBACK NOTIFICATION BANNER */}
      {statusMessage && (
        <div className="bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 px-4 py-3 rounded-2xl flex items-center justify-between gap-3 shadow-lg animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5 text-xs font-mono font-semibold">
            <CheckCircle2 size={18} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <div className="flex items-center gap-2">
            {justSavedRecord && (
              <button
                onClick={() => setSelectedRecordForPrint(justSavedRecord)}
                className="px-3 py-1 bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-200 dark:border-emerald-500/35 text-emerald-200 text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
              >
                <Printer size={13} />
                <span>Print Slip</span>
              </button>
            )}
            <button
              onClick={() => {
                setStatusMessage(null);
                setJustSavedRecord(null);
              }}
              className="p-1 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 rounded-lg"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SEARCH & FILTER BAR */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          {/* Main Police Query Search Input */}
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-teal-700 dark:text-teal-300" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="🔍 Search by full/last-4 IMEI, Customer Name, Mobile, Aadhaar, Model, Shop Name, Token..."
              className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-teal-200 dark:border-teal-500/40 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 focus:ring-1 focus:ring-[#2DD4BF]/50"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Source */}
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-xs px-3 py-2.5 rounded-xl font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
            >
              <option value="all">All Sources (सभी ग्राहक/दुकानदार)</option>
              <option value="direct_customer">Direct Customer (सीधा ग्राहक)</option>
              <option value="other_shop">Other Mobile Shop (दुकानदार)</option>
            </select>

            {/* Brand */}
            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-xs px-3 py-2.5 rounded-xl font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
            >
              <option value="all">All Brands (सभी ब्रांड)</option>
              {COMMON_BRANDS.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>

            {/* Date filter */}
            <div className="flex items-center gap-1.5">
              {(['all', 'today', 'week', 'month'] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setDateFilter(d)}
                  className={`px-3 py-1.5 text-[11px] font-semibold capitalize rounded-full transition-all cursor-pointer border ${
                    dateFilter === d
                      ? 'theme-accent-btn border-transparent font-bold shadow-sm'
                      : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Result Counter */}
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono px-1">
          <span>
            Showing <strong className="text-slate-900 dark:text-white">{filteredRecords.length}</strong> of {frpRecords.length} Police Verification Records
          </span>
          {searchTerm && (
            <span className="text-teal-700 dark:text-teal-300">
              Filter active: "{searchTerm}" (Matches raw database and masked values)
            </span>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* RECORD LIST & POLICE TABLE */}
      {/* ========================================================================= */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-12 rounded-2xl text-center space-y-3">
          <div className="w-14 h-14 mx-auto bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 rounded-full flex items-center justify-center">
            <ShieldCheck size={28} />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">No FRP / Unlocking Records Found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {searchTerm ? `No matching records found for "${searchTerm}". Try searching by customer name, last 4 IMEI digits, or phone.` : 'Click "+ NEW FRP / UNLOCK ENTRY" above to create your first secure unlocking record!'}
          </p>
          {!searchTerm && (
            <button
              onClick={handleOpenNewEntry}
              className="mt-2 px-4 py-2 bg-teal-600 text-white text-xs font-mono font-bold rounded-xl hover:bg-[#2DD4BF]/90 cursor-pointer"
            >
              + Create First Entry
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((record) => {
            const aadharKey = `${record.id}_aadhar`;
            const imei1Key = `${record.id}_imei1`;
            const imei2Key = `${record.id}_imei2`;
            const mobileKey = `${record.id}_mobile`;

            const isAadharRevealed = isFieldRevealed(aadharKey);
            const isImei1Revealed = isFieldRevealed(imei1Key);
            const isImei2Revealed = isFieldRevealed(imei2Key);
            const isMobileRevealed = isFieldRevealed(mobileKey);

            const aadharRemaining = getFieldRemainingSec(aadharKey);
            const imei1Remaining = getFieldRemainingSec(imei1Key);
            const imei2Remaining = getFieldRemainingSec(imei2Key);

            const displayedAadhar = record.customerAadhar
              ? (isAadharRevealed ? record.customerAadhar : maskAadhaar(record.customerAadhar))
              : null;

            const displayedMobile = isMobileRevealed ? record.customerMobile : maskMobile(record.customerMobile);
            const displayedImei1 = isImei1Revealed ? record.imei1 : maskImei(record.imei1);
            const displayedImei2 = record.imei2 ? (isImei2Revealed ? record.imei2 : maskImei(record.imei2)) : null;

            const proof = getProofSummary(record, !isAadharRevealed);

            return (
              <div
                key={record.id}
                className="bg-white dark:bg-[#111827] hover:bg-[#1A1E2B] border border-slate-200 dark:border-slate-800 hover:border-[#2DD4BF]/40 p-4 rounded-2xl transition-all shadow-md group"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Identity Details */}
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    {/* Token Badge */}
                    <div className="shrink-0 flex flex-col items-center justify-center w-16 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-2 rounded-xl text-center">
                      <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase">TOKEN</span>
                      <span className="text-xs font-black font-mono text-teal-700 dark:text-teal-300">{record.tokenNo}</span>
                      <span className="text-[8px] font-mono text-gray-600 mt-1">
                        {new Date(record.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </div>

                    {/* Customer & Device Information */}
                    <div className="space-y-1.5 min-w-0 flex-1">
                      {/* Line 1: Customer Name & Source */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">{record.customerName}</span>
                        
                        {record.customerType === 'other_shop' ? (
                          <span className="flex items-center gap-1 bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-500/35 text-purple-700 dark:text-purple-300 text-[9px] font-mono px-2 py-0.5 rounded-md font-bold">
                            <Building2 size={10} />
                            {record.shopName || 'Shop / Dealer'}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400 text-[9px] font-mono px-2 py-0.5 rounded-md font-bold">
                            <UserCheck size={10} />
                            Direct Customer
                          </span>
                        )}

                        {/* Customer / Dealer Mobile with Show/Hide Control */}
                        {(record.customerMobile || record.shopkeeperMobile) && (
                          <div className="flex items-center gap-1 bg-slate-100/80 dark:bg-[#090D16] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 text-xs font-mono">
                            <Phone size={11} className="text-slate-500 dark:text-slate-400" />
                            <span className="text-slate-700 dark:text-slate-300">
                              {isMobileRevealed
                                ? record.customerMobile || record.shopkeeperMobile
                                : maskMobile(record.customerMobile || record.shopkeeperMobile || '')}
                            </span>
                            <button
                              onClick={() => toggleFieldReveal(mobileKey, 'mobile')}
                              className="text-slate-500 dark:text-slate-400 hover:text-[#2DD4BF] ml-1 cursor-pointer"
                              title={isMobileRevealed ? 'Hide mobile' : 'Show full mobile (10s)'}
                            >
                              {isMobileRevealed ? <EyeOff size={11} /> : <Eye size={11} />}
                            </button>
                          </div>
                        )}

                        {/* Aadhaar Number with Layer 2 Show/Hide Control */}
                        {displayedAadhar && (
                          <div className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono transition-all ${
                            isAadharRevealed 
                              ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-200 dark:border-blue-500/35 text-blue-200' 
                              : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                          }`}>
                            <span>🆔 Aadhaar:</span>
                            <strong className="text-slate-800 dark:text-slate-100 tracking-wider">{displayedAadhar}</strong>
                            <button
                              onClick={() => toggleFieldReveal(aadharKey, 'aadhaar')}
                              className="text-slate-500 dark:text-slate-400 hover:text-[#2DD4BF] ml-1 cursor-pointer flex items-center gap-0.5"
                              title={isAadharRevealed ? 'Hide Aadhaar' : 'Show full Aadhaar (10s)'}
                            >
                              {isAadharRevealed ? (
                                <>
                                  <EyeOff size={11} />
                                  <span className="text-[8px] text-amber-700 dark:text-amber-400 font-bold">{aadharRemaining}s</span>
                                </>
                              ) : (
                                <Eye size={11} />
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Line 2: Device Model, Baseband & Work Type */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-teal-700 dark:text-teal-300 flex items-center gap-1">
                          <Smartphone size={13} />
                          {record.mobileBrand} {record.modelName}
                        </span>

                        <span className="bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 font-mono text-[10px] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                          🔧 {record.workType}
                        </span>

                        {record.basebandVersion && (
                          <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-500/35">
                            Baseband: {record.basebandVersion}
                          </span>
                        )}

                        {/* Ownership Proof Badge */}
                        <span className={`text-[9px] font-mono px-2 py-0.5 rounded border ${proof.ownershipBadgeColor}`}>
                          📦 {proof.ownershipProofName} — {proof.ownershipStatus}
                        </span>

                        {/* ID Proof Badge */}
                        <span className={`text-[9px] font-mono px-2 py-0.5 rounded border ${proof.idBadgeColor}`}>
                          {proof.isIdProvided
                            ? `🆔 ${proof.idProofName} (Verified)`
                            : proof.isDealerNoId
                            ? '🏪 No ID (Shop Dealer)'
                            : '⚠️ No ID Attached'}
                        </span>

                        {/* Attached Document Photo Badge */}
                        {(resolveRecordDocPreview(record) || getRecordLocalAttachments(record).length > 0) && (
                          <span className="text-[9px] font-mono px-2 py-0.5 rounded border bg-cyan-50 dark:bg-cyan-500/15 border-cyan-200 dark:border-cyan-500/35 text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                            <ImageIcon size={10} />
                            <span>
                              {record.slipDriveUrl && (record.docDriveUrl || (record.docDriveUrls && record.docDriveUrls.length > 0))
                                ? 'Slip + ID Doc in Drive'
                                : record.slipDriveUrl
                                ? 'Drive Signed Slip'
                                : record.docDriveUrl || (record.docDriveUrls && record.docDriveUrls.length > 0) || record.fileUrl
                                ? 'Drive ID Doc'
                                : 'Doc Proof Attached'}
                            </span>
                          </span>
                        )}

                        {/* Google Drive & Sheet Sync Status Badge (Green / Amber / Red with 1-tap Retry Sync) */}
                        {record.driveSyncStatus === 'failed' ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5 text-[9px] font-mono px-2 py-0.5 rounded border bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-300 font-semibold max-w-full">
                            <AlertTriangle size={10} className="shrink-0" />
                            <span className="break-words">
                              Sync Failed: {record.driveSyncError || 'Network/CORS error'}
                            </span>
                            {retryFrpDriveSync && (
                              <button
                                type="button"
                                disabled={retryingDriveId !== null}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTriggerDriveSync(record.id);
                                }}
                                className="ml-0.5 px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50 shrink-0"
                                title="Retry uploading this record to Google Drive & Sheet now"
                              >
                                {retryingDriveId === record.id ? 'Retrying...' : 'Retry Sync'}
                              </button>
                            )}
                          </span>
                        ) : record.driveSyncStatus === 'pending' || Boolean(pendingFrpPreviews[record.id]) ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-mono px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 font-semibold">
                            <CloudOff size={10} />
                            <span>Pending Drive Sync</span>
                            {retryFrpDriveSync && (
                              <button
                                type="button"
                                disabled={retryingDriveId !== null}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTriggerDriveSync(record.id);
                                }}
                                className="ml-1 underline hover:text-amber-950 dark:hover:text-amber-100 cursor-pointer disabled:opacity-50"
                                title="Retry uploading to Google Drive & Sheet now"
                              >
                                {retryingDriveId === record.id ? 'Syncing...' : 'Retry Sync'}
                              </button>
                            )}
                          </span>
                        ) : record.driveSyncStatus === 'synced' ||
                          record.sheetUrl ||
                          record.slipDriveUrl ||
                          record.docDriveUrl ||
                          (record.docDriveUrls && record.docDriveUrls.length > 0) ||
                          record.fileUrl ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5 text-[9px] font-mono px-2 py-0.5 rounded border bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-semibold">
                            <Cloud size={10} />
                            <span>Synced to Drive &amp; Sheet</span>
                            {record.slipDriveUrl && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSafeUrl(record.slipDriveUrl!);
                                }}
                                className="underline hover:text-emerald-900 dark:hover:text-emerald-100 cursor-pointer"
                                title="Open Signed Legal Undertaking Slip in Google Drive"
                              >
                                Signed Slip
                              </button>
                            )}
                            {getRecordDriveDocUrls(record).length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenUploadedDocs(record);
                                }}
                                className="underline hover:text-emerald-900 dark:hover:text-emerald-100 cursor-pointer"
                                title="Open uploaded Document Proof in Google Drive"
                              >
                                {getRecordDriveDocUrls(record).length > 1
                                  ? `Uploaded Docs (${getRecordDriveDocUrls(record).length})`
                                  : 'ID Doc'}
                              </button>
                            )}
                            {!record.slipDriveUrl && getRecordDriveDocUrls(record).length === 0 && record.fileUrl && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSafeUrl(record.fileUrl!);
                                }}
                                className="underline hover:text-emerald-900 dark:hover:text-emerald-100 cursor-pointer"
                                title="Open archived photo in Google Drive"
                              >
                                Drive
                              </button>
                            )}
                          </span>
                        ) : retryFrpDriveSync ? (
                          <button
                            type="button"
                            disabled={retryingDriveId !== null}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTriggerDriveSync(record.id);
                            }}
                            className="inline-flex items-center gap-1 text-[9px] font-mono px-2 py-0.5 rounded border bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300 font-semibold cursor-pointer disabled:opacity-50"
                            title="Push this record to Google Drive & FRP Google Sheet"
                          >
                            <RefreshCw size={9} className={retryingDriveId === record.id ? 'animate-spin' : ''} />
                            <span>{retryingDriveId === record.id ? 'Syncing...' : 'Sync to Drive/Sheet'}</span>
                          </button>
                        ) : null}
                      </div>

                      {/* Line 3: IMEI Numbers with Layer 2 Show/Hide Controls */}
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono pt-0.5">
                        <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded border transition-all ${
                          isImei1Revealed 
                            ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/60 font-bold' 
                            : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                        }`}>
                          <Hash size={10} className="text-slate-500 dark:text-slate-400" />
                          <span>IMEI 1:</span>
                          <strong className="text-slate-900 dark:text-white tracking-wider">{displayedImei1}</strong>
                          <button
                            onClick={() => toggleFieldReveal(imei1Key, 'imei')}
                            className="text-slate-500 dark:text-slate-400 hover:text-[#2DD4BF] ml-1 cursor-pointer flex items-center gap-0.5"
                            title={isImei1Revealed ? 'Hide IMEI' : 'Show full 15-digit IMEI (10s)'}
                          >
                            {isImei1Revealed ? (
                              <>
                                <EyeOff size={11} />
                                <span className="text-[8px] text-amber-700 dark:text-amber-400 font-bold">{imei1Remaining}s</span>
                              </>
                            ) : (
                              <Eye size={11} />
                            )}
                          </button>
                        </div>

                        {displayedImei2 && (
                          <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded border transition-all ${
                            isImei2Revealed 
                              ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/60 font-bold' 
                              : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                          }`}>
                            <Hash size={10} className="text-slate-500 dark:text-slate-400" />
                            <span>IMEI 2:</span>
                            <strong className="text-slate-900 dark:text-white tracking-wider">{displayedImei2}</strong>
                            <button
                              onClick={() => toggleFieldReveal(imei2Key, 'imei')}
                              className="text-slate-500 dark:text-slate-400 hover:text-[#2DD4BF] ml-1 cursor-pointer flex items-center gap-0.5"
                              title={isImei2Revealed ? 'Hide IMEI 2' : 'Show full IMEI 2 (10s)'}
                            >
                              {isImei2Revealed ? (
                                <>
                                  <EyeOff size={11} />
                                  <span className="text-[8px] text-amber-700 dark:text-amber-400 font-bold">{imei2Remaining}s</span>
                                </>
                              ) : (
                                <Eye size={11} />
                              )}
                            </button>
                          </div>
                        )}

                        {record.declarationAccepted && (
                          <span className="text-[9px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 size={11} /> Declaration Signed
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions & Amount */}
                  <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-200 dark:border-slate-800">
                    <div className="text-right">
                      <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(record.charge)}
                      </span>
                      <span className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase">
                        {record.paymentMode} • {record.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* 1-Click Direct WhatsApp Chat */}
                      <button
                        type="button"
                        disabled={whatsAppSharingId !== null}
                        onClick={() => handleShareLedgerRecordWhatsApp(record)}
                        className="flex items-center gap-1 px-2.5 py-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-60"
                        title="Send WhatsApp Bill Directly"
                      >
                        {whatsAppSharingId === record.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <MessageCircle size={14} />
                        )}
                        <span className="hidden sm:inline">Send WhatsApp</span>
                      </button>

                      {/* Compact Download Receipt PNG */}
                      <button
                        type="button"
                        disabled={downloadingPngId !== null}
                        onClick={() => handleDownloadLedgerReceiptPng(record)}
                        className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer disabled:opacity-60"
                        title="Download Receipt PNG"
                        aria-label="Download Receipt PNG"
                      >
                        {downloadingPngId === record.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Download size={14} />
                        )}
                      </button>

                      {/* Copy WhatsApp / Police Text */}
                      <button
                        onClick={() => copyPoliceText(record)}
                        className={`p-2 rounded-xl border transition-all cursor-pointer ${
                          copiedId === record.id
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        title="Copy formatted police/customer text"
                      >
                        {copiedId === record.id ? <Check size={14} /> : <Copy size={14} />}
                      </button>

                      {/* View Dossier Details */}
                      <button
                        onClick={() => setSelectedRecordForView(record)}
                        className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                        title="View Full Police Dossier"
                      >
                        <Eye size={14} />
                      </button>

                      {/* Branded Receipt / Legal Undertaking Slip (HD PNG / WhatsApp / Print) */}
                      <button
                        onClick={() => openRecordPrintOrReceiptModal(record)}
                        className="flex items-center gap-1 px-3 py-2 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 rounded-xl text-teal-700 dark:text-teal-300 text-xs font-mono font-bold transition-all cursor-pointer whitespace-nowrap"
                        title={
                          record.customerType === 'other_shop'
                            ? 'View / Share Dealer Receipt Template'
                            : 'View / Share Legal Undertaking Slip (WhatsApp / PNG / Print)'
                        }
                      >
                        <FileText size={14} />
                        <span className="hidden sm:inline">
                          {record.customerType === 'other_shop' ? 'Receipt' : 'Legal Slip'}
                        </span>
                      </button>

                      {/* Edit Record */}
                      {ROLE_PERMISSIONS[currentUserRole].canEditFrp && (
                        <button
                          onClick={() => handleEditRecord(record)}
                          className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                          title="Edit record"
                        >
                          <Edit3 size={14} />
                        </button>
                      )}

                      {/* Delete Record (Owner / Permitted Role) */}
                      {(isAdmin || ROLE_PERMISSIONS[currentUserRole].canDeleteFrp) && (
                        <button
                          onClick={() => setRecordToDelete(record)}
                          className="p-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-slate-200 dark:border-slate-800 hover:border-rose-500/50 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-400 transition-all cursor-pointer"
                          title="Delete record"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: NEW / EDIT FRP ENTRY (Full Screen Friendly & Expansive) */}
      {/* ========================================================================= */}
      {isNewEntryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/85 backdrop-blur-md">
          <div className="bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 rounded-2xl sm:rounded-3xl w-full max-w-6xl h-full max-h-[96vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="flex-shrink-0 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 sm:px-7 py-4 bg-white dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 rounded-xl border border-teal-200 dark:border-teal-500/40">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono">
                    {editingRecordId ? `Edit Software Record: ${formData.modelName}` : '🛡️ New Software & FRP Service Entry'}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                    पुलिस दिशानिर्देशानुसार ग्राहक पहचान, बिल/डिब्बा प्रमाण एवं IMEI विवरण भरें
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsNewEntryOpen(false)}
                className="p-2 bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl border border-slate-200 dark:border-slate-800 hover:border-gray-500 transition-colors cursor-pointer"
                title="Close"
              >
                <X size={20} />
              </button>
            </div>

            {/* Form Scroll Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
              {formError && (
                <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 p-3.5 rounded-xl text-xs font-mono flex items-center gap-2.5 shadow-md animate-shake">
                  <AlertTriangle size={18} className="text-rose-700 dark:text-rose-400 shrink-0" />
                  <span className="font-semibold">{formError}</span>
                </div>
              )}

              <form id="frp-entry-form" onSubmit={handleSaveEntry} className="space-y-6">
                
                {/* SECTION 1: CUSTOMER & SOURCE TYPE (Unified with Software Tab) */}
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <span className="text-xs font-bold font-mono text-blue-600 dark:text-blue-400 uppercase flex items-center gap-1.5">
                      <UserCheck size={14} /> 1. Customer &amp; Bringer Identity (ग्राहक / दुकानदार पहचान)
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCustomerTypeSwitch('direct_customer')}
                        className={`flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-lg border transition-all cursor-pointer ${
                          formData.customerType === 'direct_customer'
                            ? 'bg-blue-600 text-white font-bold border-[#5B8DEF]'
                            : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <UserCheck size={13} />
                        <span>Direct Customer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCustomerTypeSwitch('other_shop')}
                        className={`flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-lg border transition-all cursor-pointer ${
                          formData.customerType === 'other_shop'
                            ? 'bg-teal-600 text-white font-bold border-[#2DD4BF]'
                            : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Building2 size={13} />
                        <span>Other Shop / Dealer</span>
                      </button>
                    </div>
                  </div>

                  {/* OPTIONAL LEGAL UNDERTAKING SLIP TOGGLE SWITCH (Auto ON for Direct Customer, Auto OFF for Other Shop / Dealer) */}
                  <div
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                      includeLegalSlip
                        ? 'bg-teal-50/80 dark:bg-teal-950/30 border-teal-300 dark:border-teal-500/50'
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          Include Legal Undertaking Slip &amp; Print (Photo + Sign)
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                            includeLegalSlip
                              ? 'bg-teal-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {includeLegalSlip ? 'ON' : 'OFF'}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {includeLegalSlip
                          ? 'Live Photo, Touch Signature & Hindi Undertaking shown below — Save immediately generates Slip PNG & syncs to Drive + Sheets.'
                          : 'Quick 1-click entry — hides Photo/Signature & saves directly to Firestore + FRP Google Sheet without generating a slip image.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={includeLegalSlip}
                      aria-label="Include Legal Undertaking Slip and Print (Photo + Sign)"
                      onClick={() => {
                        setFormError(null);
                        setIncludeLegalSlip((prev) => !prev);
                      }}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-teal-500/50 ${
                        includeLegalSlip ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                          includeLegalSlip ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Dealer fields + Customer Details Yes/No Toggle */}
                  {isDealerMode && (
                    <div className="space-y-3 bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 p-3.5 rounded-xl">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-teal-700 dark:text-teal-300 font-bold mb-1">Dealer Shop Name *</label>
                          <input
                            type="text"
                            value={formData.shopName}
                            onChange={(e) => setFormData(prev => ({ ...prev, shopName: e.target.value }))}
                            placeholder="e.g. Balaji Telecom"
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-mono text-teal-700 dark:text-teal-300 font-bold mb-1">Shopkeeper / Dealer Name</label>
                          <input
                            type="text"
                            value={formData.shopkeeperName}
                            onChange={(e) => setFormData(prev => ({ ...prev, shopkeeperName: e.target.value }))}
                            placeholder="e.g. Mukesh Bhai"
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-mono text-teal-700 dark:text-teal-300 font-bold mb-1">Dealer Mobile (10-digit)</label>
                          <input
                            type="tel"
                            value={formData.shopkeeperMobile}
                            onChange={(e) => setFormData(prev => ({ ...prev, shopkeeperMobile: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                            placeholder="10-digit mobile"
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          />
                        </div>
                      </div>

                      {/* Yes / No Option for Customer Details */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                        <span className="text-xs font-mono text-slate-700 dark:text-slate-300">
                          Customer Details (Name / Mobile / ID) diya hai?
                        </span>
                        <div className="grid grid-cols-2 gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDealerCustomerToggle(false)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                              !dealerProvidedCustomerDetails
                                ? 'bg-teal-600 border-teal-600 text-white'
                                : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            No (Dealer Only)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDealerCustomerToggle(true)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                              dealerProvidedCustomerDetails
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            Yes (Fill Customer)
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Customer Name, Mobile, ID Proof, Address & Document Photo (Hidden when Dealer Only) */}
                  {showCustomerKycFields && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                            Customer / Owner Full Name *
                          </label>
                          <input
                            type="text"
                            value={formData.customerName}
                            onChange={(e) => setFormData(prev => ({ ...prev, customerName: e.target.value }))}
                            placeholder="e.g. Ramesh Kumar"
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                            Mobile Number (10 Digits) {isDealerMode ? '(Optional)' : '*'}
                          </label>
                          <input
                            type="tel"
                            value={formData.customerMobile}
                            onChange={(e) => setFormData(prev => ({ ...prev, customerMobile: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                            placeholder="98XXXXXXXX"
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                            ID Proof Type
                          </label>
                          <select
                            value={formData.idProofType}
                            onChange={(e) => {
                              const next = e.target.value as IdProofType;
                              setFormData(prev => ({
                                ...prev,
                                idProofType: next,
                                ...(next === 'No ID (Shop Dealer)'
                                  ? { idProofNumber: '', customerAadhar: '', customerPhotoUrl: '' }
                                  : {})
                              }));
                            }}
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                          >
                            {availableIdProofTypes.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>

                        {isNoIdSelected ? (
                          <div className="flex items-end">
                            <div className="w-full bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 rounded-xl px-3 py-2 text-xs font-mono text-teal-700 dark:text-teal-300">
                              Shop Dealer — No Aadhaar / Document Required
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                              {formData.idProofType === 'Aadhaar Card'
                                ? '12-Digit Aadhaar Card Number'
                                : `${formData.idProofType} Number`}
                            </label>
                            <input
                              type="text"
                              value={formData.idProofNumber}
                              onChange={(e) => {
                                const val =
                                  formData.idProofType === 'Aadhaar Card'
                                    ? e.target.value.replace(/\D/g, '').slice(0, 12)
                                    : e.target.value.slice(0, 30);
                                setFormData(prev => ({
                                  ...prev,
                                  idProofNumber: val,
                                  customerAadhar: prev.idProofType === 'Aadhaar Card' ? val : ''
                                }));
                              }}
                              placeholder={formData.idProofType === 'Aadhaar Card' ? '1234 5678 9012' : 'Enter ID number'}
                              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                          Customer Residential Address (पता - Optional)
                        </label>
                        <input
                          type="text"
                          value={formData.customerAddress}
                          onChange={(e) => setFormData(prev => ({ ...prev, customerAddress: e.target.value }))}
                          placeholder="e.g. Ward No. 4, Shivaji Chowk, City"
                          className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                        />
                      </div>

                      {/* Hidden inputs for photo fallback & JPEG upload (triggered from Section 4 below) */}
                      <input
                        ref={uploadInputRef}
                        type="file"
                        accept="image/jpeg,image/jpg,image/png,image/webp"
                        onChange={handleDocumentFileChange}
                        className="hidden"
                      />
                      <input
                        ref={cameraFallbackInputRef}
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={handleDocumentFileChange}
                        className="hidden"
                      />
                    </>
                  )}
                </div>

                {/* SECTION 2: DEVICE & HARDWARE TECHNICAL DETAILS */}
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-4">
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                    <span className="text-xs font-bold font-mono text-teal-700 dark:text-teal-300 uppercase flex items-center gap-1.5">
                      <Smartphone size={14} /> 2. Device Technical &amp; Hardware Identity (मोबाइल विवरण)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">Brand *</label>
                      <select
                        value={formData.mobileBrand}
                        onChange={(e) => setFormData(prev => ({ ...prev, mobileBrand: e.target.value }))}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      >
                        {COMMON_BRANDS.map(b => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">Model Name / Number *</label>
                      <input
                        type="text"
                        value={formData.modelName}
                        onChange={(e) => setFormData(prev => ({ ...prev, modelName: e.target.value }))}
                        placeholder="e.g. Galaxy A52 (SM-A525F)"
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">Baseband / Android Ver</label>
                      <input
                        type="text"
                        value={formData.basebandVersion}
                        onChange={(e) => setFormData(prev => ({ ...prev, basebandVersion: e.target.value }))}
                        placeholder="e.g. A525FXXU4DVI3 / Android 13"
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono text-amber-700 dark:text-amber-300 font-bold mb-1">
                        15-Digit Primary IMEI 1 *
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={formData.imei1}
                          onChange={(e) => setFormData(prev => ({ ...prev, imei1: e.target.value.replace(/[^0-9]/g, '') }))}
                          placeholder="Enter or scan IMEI 1"
                          maxLength={15}
                          className="flex-1 min-w-0 bg-white dark:bg-[#111827] border border-amber-200 dark:border-amber-500/35 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono font-bold tracking-wider focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => setIsImeiScannerOpen(true)}
                          title="Scan IMEI Barcode"
                          className="px-2.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] cursor-pointer shrink-0 flex items-center gap-1 text-[11px] font-mono font-bold"
                        >
                          <ScanBarcode size={14} />
                          <span className="hidden sm:inline">Scan</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                        IMEI 2 (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.imei2}
                        onChange={(e) => setFormData(prev => ({ ...prev, imei2: e.target.value.replace(/[^0-9]/g, '') }))}
                        placeholder="86542105XXXXXXXX"
                        maxLength={15}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono tracking-wider focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION 3: OWNERSHIP PROOF & SERVICE TYPE */}
                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-4">
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                    <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-400 uppercase flex items-center gap-1.5">
                      <FileCheck size={14} /> 3. Ownership Proof &amp; Service Details (स्वामित्व प्रमाण एवं कार्य)
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                        Document Proof Given *
                      </label>
                      <select
                        value={formData.documentProofType}
                        onChange={(e) => handleDocumentProofTypeChange(e.target.value as DocumentProofType)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
                      >
                        {DOCUMENT_PROOF_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {DOCUMENT_PROOF_OPTIONS.find((o) => o.value === formData.documentProofType)?.helper}
                      </p>
                    </div>

                    <input
                      ref={proofFileInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      multiple
                      onChange={handleProofFilesSelected}
                      className="hidden"
                    />

                    {formData.documentProofType !== 'No' ? (
                      <div className="bg-white dark:bg-[#111827] border border-dashed border-emerald-300 dark:border-emerald-700/60 rounded-xl p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                              <Upload size={13} className="text-emerald-600 dark:text-emerald-400" />
                              <span>Upload {formData.documentProofType} (JPG / PNG / PDF)</span>
                            </div>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {proofAttachments.length}/{FRP_MAX_ATTACHMENT_FILES} files attached • Max 5MB each (auto-compressed for Drive)
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={proofUploadBusy || proofAttachments.length >= FRP_MAX_ATTACHMENT_FILES}
                            onClick={() => proofFileInputRef.current?.click()}
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-mono font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                          >
                            {proofUploadBusy ? (
                              <>
                                <Loader2 size={13} className="animate-spin" />
                                <span>Processing...</span>
                              </>
                            ) : (
                              <>
                                <Upload size={13} />
                                <span>
                                  {proofAttachments.length > 0 ? 'Add 2nd File' : 'Upload JPG / PNG / PDF'}
                                </span>
                              </>
                            )}
                          </button>
                        </div>

                        {proofUploadError && (
                          <div className="text-[11px] font-mono text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 px-3 py-2 rounded-xl flex items-center gap-1.5">
                            <AlertTriangle size={13} className="shrink-0" />
                            <span>{proofUploadError}</span>
                          </div>
                        )}

                        {proofAttachments.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {proofAttachments.map((att) => {
                              const isPdf = isBase64PdfUrl(att.dataUrl) || att.mimeType === 'application/pdf';
                              const kb = att.sizeBytes ? Math.max(1, Math.round(att.sizeBytes / 1024)) : getEstimatedKb(att.dataUrl);
                              return (
                                <div
                                  key={att.id}
                                  className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800"
                                >
                                  {isPdf ? (
                                    <div className="w-12 h-12 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center shrink-0">
                                      <FileText size={18} />
                                      <span className="text-[8px] font-mono font-bold mt-0.5">PDF</span>
                                    </div>
                                  ) : (
                                    <img
                                      src={att.dataUrl}
                                      alt={att.fileName}
                                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-slate-900 shrink-0"
                                    />
                                  )}

                                  <div className="min-w-0 flex-1">
                                    <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
                                      {att.fileName}
                                    </p>
                                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                      {isPdf ? 'PDF' : 'Compressed JPG'} • {kb} KB
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleRemoveProofAttachment(att.id)}
                                    aria-label={`Remove ${att.fileName}`}
                                    title="Remove file"
                                    className="w-7 h-7 rounded-lg bg-white dark:bg-[#111827] hover:bg-rose-50 dark:hover:bg-rose-500/20 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        No document upload required — entry will save cleanly without attached files.
                      </div>
                    )}
                  </div>

                  {/* Work Type 1-tap chips (Matching Software Tab) */}
                  <div>
                    <span className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1.5">
                      Software / Unlock Work Type *
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {WORK_TYPES.map((wt) => (
                        <button
                          key={wt}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, workType: wt }))}
                          className={`px-2.5 py-1.5 text-[11px] rounded-xl border transition-colors cursor-pointer ${
                            formData.workType === wt
                              ? 'bg-teal-50 dark:bg-teal-500/15 border-[#2DD4BF] text-teal-700 dark:text-teal-300 font-bold'
                              : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {wt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                        Service Charge (₹) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={formData.charge}
                        onChange={(e) => setFormData(prev => ({ ...prev, charge: Number(e.target.value) }))}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400 font-mono font-bold focus:outline-none focus:border-emerald-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">Payment Mode</label>
                      <select
                        value={formData.paymentMode}
                        onChange={(e) => setFormData(prev => ({ ...prev, paymentMode: e.target.value as any }))}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
                      >
                        <option value="Cash">Cash (नकद)</option>
                        <option value="UPI">UPI / GPay / PhonePe</option>
                        <option value="Card">Card Swipe</option>
                        <option value="Pending">Pending (उधार / बाद में)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">Job Status</label>
                      <select
                        value={formData.status}
                        onChange={(e) => setFormData(prev => ({ ...prev, status: e.target.value as any }))}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
                      >
                        <option value="Completed">Completed (सफल)</option>
                        <option value="In-Progress">In-Progress (प्रक्रिया में)</option>
                        <option value="Suspicious / Rejected">Suspicious / Rejected (संदिग्ध)</option>
                      </select>
                    </div>
                  </div>

                  <div className={includeLegalSlip ? '' : 'grid grid-cols-1 sm:grid-cols-3 gap-3'}>
                    <div className={includeLegalSlip ? '' : 'sm:col-span-2'}>
                      <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                        Technician Notes / Phone Physical Condition (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.technicianNotes}
                        onChange={(e) => setFormData(prev => ({ ...prev, technicianNotes: e.target.value }))}
                        placeholder="e.g. Screen cracked, FRP successfully bypassed via test point"
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                    {!includeLegalSlip && (
                      <div>
                        <label className="block text-[11px] font-mono text-slate-700 dark:text-slate-300 font-bold mb-1">
                          Entered / Verified By
                        </label>
                        <input
                          type="text"
                          value={formData.verifiedBy}
                          onChange={(e) => setFormData(prev => ({ ...prev, verifiedBy: e.target.value }))}
                          className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* SECTION 4 & 5: SHOWN ONLY WHEN 'Include Legal Undertaking Slip & Print (Photo + Sign)' IS ON */}
                {includeLegalSlip && (
                  <>
                    {/* SECTION 4: LIVE CAMERA PHOTO CAPTURE & ON-SCREEN TOUCH SIGNATURE PAD */}
                    <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-4 rounded-2xl space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold font-mono text-teal-700 dark:text-teal-300 uppercase flex items-center gap-1.5">
                          <Camera size={14} /> 4. Live Counter Photo &amp; Touch Signature ({isDealerMode ? 'डीलर लाइव फोटो व हस्ताक्षर' : 'ग्राहक लाइव फोटो व हस्ताक्षर'})
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          Auto-stamped with Date &amp; Time • Archived to Google Drive Slip
                        </span>
                      </div>

                      {/* Keep standalone file input always mounted (works even when Dealer Only hides Section 1 customer fields) */}
                      {!showCustomerKycFields && (
                        <input
                          ref={uploadInputRef}
                          type="file"
                          accept="image/jpeg,image/jpg,image/png,image/webp"
                          onChange={handleDocumentFileChange}
                          className="hidden"
                        />
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                        {/* Left: Live Photo Capture with Date & Time Stamp */}
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <label className="text-[11px] font-mono text-slate-800 dark:text-slate-200 font-bold flex items-center gap-1.5">
                                <Camera size={13} className="text-teal-600 dark:text-teal-400" />
                                <span>
                                  {isDealerMode
                                    ? 'Bringing Shopkeeper / Dealer Live Photo'
                                    : 'Customer Live Photo / ID Proof'}
                                </span>
                              </label>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {isDealerMode
                                  ? 'Capture bringing shopkeeper/dealer photo (auto-stamps date & time).'
                                  : 'Capture real-time counter photo (stamps date & time automatically).'}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setIsLiveCameraOpen(true)}
                              disabled={photoProcessing}
                              className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Camera size={14} />
                              <span>Capture Live Photo (Camera)</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => uploadInputRef.current?.click()}
                              disabled={photoProcessing}
                              className="min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-[#090D16] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Upload size={13} />
                              <span>Upload Photo</span>
                            </button>
                          </div>

                          {photoProcessing && (
                            <div className="text-[11px] font-mono text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 px-3 py-2 rounded-xl">
                              Compressing &amp; stamping photo...
                            </div>
                          )}

                          {photoError && (
                            <div className="text-[11px] font-mono text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 px-3 py-2 rounded-xl">
                              {photoError}
                            </div>
                          )}

                          {formData.customerPhotoUrl ? (
                            <div className="flex items-center gap-3 bg-slate-50 dark:bg-[#090D16] border border-teal-200 dark:border-teal-500/40 p-2.5 rounded-xl">
                              <img
                                src={getDriveDisplayImageUrl(formData.customerPhotoUrl)}
                                onError={(e) => {
                                  const fallback = getDriveFallbackImageUrl(formData.customerPhotoUrl);
                                  if (fallback && e.currentTarget.src !== fallback) {
                                    e.currentTarget.src = fallback;
                                  }
                                }}
                                alt="Captured Counter Photo"
                                className="w-24 h-28 object-cover rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-950 shrink-0"
                              />
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 size={13} />
                                    Photo Captured
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    {isRemoteHttpUrl(formData.customerPhotoUrl)
                                      ? 'Drive Archive'
                                      : `${getEstimatedKb(formData.customerPhotoUrl)} KB JPEG`}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Embedded directly on Legal Undertaking Slip &amp; saved to Google Drive (never bloats Firestore).
                                </p>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setIsLiveCameraOpen(true)}
                                    className="text-[10.5px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                                  >
                                    Retake
                                  </button>
                                  <span className="text-slate-400">•</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (docPhotoDataUrl === formData.customerPhotoUrl) {
                                        setDocPhotoDataUrl('');
                                      }
                                      setFormData((prev) => ({ ...prev, customerPhotoUrl: '' }));
                                    }}
                                    className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>
                                {docPhotoDataUrl && docPhotoDataUrl !== formData.customerPhotoUrl && (
                                  <div className="flex items-center justify-between gap-2 pt-1 mt-1 border-t border-slate-200 dark:border-slate-800 text-[10px] font-mono text-teal-700 dark:text-teal-300">
                                    <span>
                                      ID / Box Doc attached (
                                      {isRemoteHttpUrl(docPhotoDataUrl)
                                        ? 'Drive'
                                        : `${getEstimatedKb(docPhotoDataUrl)} KB JPEG`}
                                      )
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setDocPhotoDataUrl('')}
                                      className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                    >
                                      Remove Doc
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                              {isDealerMode
                                ? 'Tap "Capture Live Photo (Camera)" to take bringing Dealer / Shopkeeper photo with live timestamp.'
                                : 'Tap "Capture Live Photo (Camera)" to capture customer photo at counter with date & time stamp.'}
                            </div>
                          )}
                        </div>

                        {/* Right: Smooth HTML5 Canvas Touch Signature Pad */}
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                          <TouchSignaturePad
                            value={signatureDataUrl}
                            onChange={setSignatureDataUrl}
                            label={
                              isDealerMode
                                ? 'Dealer / Shopkeeper Touch Signature'
                                : 'Customer Touch Signature'
                            }
                            height={154}
                          />
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-2">
                            {isDealerMode
                              ? 'Bringing dealer signs on screen accepting 100% ownership & police responsibility.'
                              : 'Customer signs directly on screen before generating the Legal Undertaking Slip.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 5: DYNAMIC DUAL HINDI LEGAL UNDERTAKING (DIRECT CUSTOMER vs. DEALER INDEMNITY) */}
                    {(() => {
                      const legal = getHindiLegalUndertaking(formData.customerType);
                      return (
                        <div
                          className={`p-4 rounded-2xl space-y-3 border shadow-sm ${
                            isDealerMode
                              ? 'bg-purple-50/70 dark:bg-purple-950/20 border-purple-200 dark:border-purple-500/40'
                              : 'bg-amber-50/60 dark:bg-slate-900/80 border-amber-200 dark:border-teal-500/40'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                              <AlertTriangle size={16} className="shrink-0" />
                              <span className="text-xs font-bold font-mono uppercase">
                                {legal.headingHindi} ({isDealerMode ? 'DEALER INDEMNITY' : 'DIRECT CUSTOMER'})
                              </span>
                            </div>
                            <span className="text-[10px] font-mono font-bold text-slate-600 dark:text-slate-400">
                              {isDealerMode ? '100% Dealer Legal Responsibility' : 'Owner Self-Declaration'}
                            </span>
                          </div>

                          <p className="text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 leading-relaxed">
                            &ldquo;{legal.bodyHindi}&rdquo;
                          </p>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                            <label className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={formData.declarationAccepted}
                                onChange={(e) => setFormData(prev => ({ ...prev, declarationAccepted: e.target.checked }))}
                                className="rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                              />
                              <span>{legal.checkboxLabel}</span>
                            </label>

                            <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
                              <span className="whitespace-nowrap">Verified By:</span>
                              <input
                                type="text"
                                value={formData.verifiedBy}
                                onChange={(e) => setFormData(prev => ({ ...prev, verifiedBy: e.target.value }))}
                                className="bg-white dark:bg-[#090D16] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white w-40 focus:outline-none focus:border-teal-500"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

              </form>
            </div>

            {/* Bottom Modal Actions */}
            <div className="flex-shrink-0 bg-slate-50 dark:bg-[#111827] border-t border-slate-200 dark:border-slate-800 px-5 sm:px-7 py-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xl">
              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 text-xs font-mono">
                <span className="text-slate-500 dark:text-slate-400">Charge:</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-bold text-base">₹{formData.charge || 0}</span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    formData.paymentMode === 'Pending'
                      ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/60'
                      : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60'
                  }`}
                >
                  {formData.paymentMode === 'Pending' ? 'Udhaar (Pending)' : `Paid • ${formData.paymentMode}`}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    formData.status === 'Completed'
                      ? 'bg-teal-100 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-700/60'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {formData.status === 'Completed' ? 'Done' : formData.status}
                </span>
                {formData.mobileBrand && (
                  <span className="text-amber-700 dark:text-amber-300 font-bold border-l border-slate-300 dark:border-slate-700 pl-2.5 truncate max-w-[180px]">
                    {formData.mobileBrand} {formData.modelName}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsNewEntryOpen(false)}
                  className="px-4 py-2.5 bg-white dark:bg-[#090D16] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-mono cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="frp-entry-form"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 bg-gradient-to-r from-teal-600 to-blue-600 hover:from-teal-700 hover:to-blue-700 text-white font-extrabold rounded-xl text-xs font-mono shadow-lg shadow-[#2DD4BF]/25 hover:opacity-95 active:scale-95 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2 whitespace-nowrap"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  <span>
                    {isSubmitting
                      ? 'Saving...'
                      : editingRecordId
                      ? 'Update & Complete Entry'
                      : 'Save & Complete Entry'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: INSTANT POST-SAVE RECEIPT TEMPLATE & WHATSAPP CONFIRMATION POPUP */}
      {/* ========================================================================= */}
      {savedConfirmation && (() => {
        const liveRec =
          frpRecords.find((r) => r.id === savedConfirmation.record.id) || savedConfirmation.record;
        const isDealerRec = liveRec.customerType === 'other_shop';
        const dealerBalance = getDealerPendingLedgerBalance(liveRec);
        const showLegalSlipAction = !isDealerRec || savedConfirmation.hasLegalSlip;
        const docProofLabel = liveRec.documentProofType || inferDocProofFromRecord(liveRec);
        const driveDocUrls = getRecordDriveDocUrls(liveRec);
        const localDocAttachments = getRecordLocalAttachments(liveRec);
        const uploadedDocCount = Math.max(driveDocUrls.length, localDocAttachments.length);
        const hasUploadedDocs = uploadedDocCount > 0;
        const dedicatedCustomerPhoto = resolveCustomerLivePhoto(liveRec);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl max-w-xl w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              {/* Green Confirmation Header */}
              <div className="flex-shrink-0 bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-3.5 text-white flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 size={20} className="text-white" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold leading-snug">
                      Entry Saved &amp; Synced to Google Sheet
                    </h3>
                    <p className="text-[11px] text-emerald-50/90 font-mono mt-0.5">
                      Job ID: {liveRec.tokenNo} • {isDealerRec ? 'Other Shop / Dealer' : 'Direct Customer'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSavedConfirmation(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
                  title="Close"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Visual Receipt Template Preview */}
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5">
                <div
                  ref={confirmedReceiptContainerRef}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F7F5F0] p-1.5 sm:p-2 flex justify-center overflow-hidden"
                >
                  <div
                    style={{
                      width: `${Math.round(720 * confirmedReceiptScale)}px`,
                      height: `${confirmedReceiptHeight}px`,
                      position: 'relative',
                      overflow: 'hidden',
                      flexShrink: 0
                    }}
                  >
                    <div
                      ref={confirmedReceiptWrapRef}
                      style={{
                        width: '720px',
                        transform: `scale(${confirmedReceiptScale})`,
                        transformOrigin: 'top left'
                      }}
                    >
                      <FrpServiceReceiptCard
                        id="shivaji-frp-confirmed-receipt-preview"
                        record={liveRec}
                        livePhotoUrl={dedicatedCustomerPhoto}
                        documentProofLabel={docProofLabel}
                        technicalNotes={getRecordTechnicalNotes(liveRec)}
                        dealerLedgerBalance={dealerBalance}
                        shopProfile={shopProfile}
                        brandingSettings={brandingSettings}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Action Bar */}
              <div className="flex-shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={whatsAppSharingId !== null}
                    onClick={() => handleSendConfirmedBillWhatsApp(liveRec)}
                    className="flex-1 py-3 px-4 bg-[#25D366] hover:bg-[#1ebe5d] active:scale-[0.99] text-white font-extrabold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {whatsAppSharingId === liveRec.id ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <MessageCircle size={18} />
                    )}
                    <span>Send WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    disabled={downloadingPngId !== null}
                    onClick={() => handleDownloadConfirmedReceiptPng(liveRec, 'shivaji-frp-confirmed-receipt-export')}
                    title="Download Receipt PNG"
                    aria-label="Download Receipt PNG"
                    className="py-3 px-3.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {downloadingPngId === liveRec.id ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <Download size={18} />
                    )}
                    <span className="hidden sm:inline">Download PNG</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {showLegalSlipAction && (
                    <button
                      type="button"
                      onClick={() => {
                        setSavedConfirmation(null);
                        setPrintSlipMode('full_audit');
                        setPrintTemplateKind(isDealerRec ? 'receipt' : 'legal_slip');
                        setSelectedRecordForPrint(liveRec);
                      }}
                      className="py-2 px-3 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 border border-teal-200 dark:border-teal-800/70 text-teal-800 dark:text-teal-300 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Printer size={14} />
                      <span>{isDealerRec ? 'View / Print Slip' : 'View / Print Legal Slip'}</span>
                    </button>
                  )}

                  {hasUploadedDocs && (
                    <button
                      type="button"
                      onClick={() => handleOpenUploadedDocs(liveRec)}
                      className="py-2 px-3 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-300 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <ExternalLink size={14} />
                      <span>View Uploaded Doc</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSavedConfirmation(null)}
                    className={`py-2 px-3 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-all cursor-pointer ${
                      !showLegalSlipAction && !hasUploadedDocs ? 'sm:col-span-3' : ''
                    }`}
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>

            {/* Off-screen Full-Resolution 720px Receipt Card for crisp PNG WhatsApp Share */}
            <FrpServiceReceiptCard
              id="shivaji-frp-confirmed-receipt-export"
              record={liveRec}
              livePhotoUrl={dedicatedCustomerPhoto}
              documentProofLabel={docProofLabel}
              technicalNotes={getRecordTechnicalNotes(liveRec)}
              dealerLedgerBalance={dealerBalance}
              shopProfile={shopProfile}
              brandingSettings={brandingSettings}
              offscreen
            />
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL: VIEW DOSSIER (Full Details with Role-Aware Reveal) */}
      {/* ========================================================================= */}
      {selectedRecordForView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex-shrink-0 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4 bg-white dark:bg-[#111827]">
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={20} className="text-teal-700 dark:text-teal-300" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">
                  Verification Dossier: {selectedRecordForView.tokenNo}
                </h3>
              </div>
              <button
                onClick={() => setSelectedRecordForView(null)}
                className="p-1.5 bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 font-mono text-[10px] uppercase block">Customer / Brought By</span>
                  <span className="font-bold text-slate-900 dark:text-white text-sm">{selectedRecordForView.customerName}</span>
                  <p className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    Mob: {isMasterRevealed ? selectedRecordForView.customerMobile : maskMobile(selectedRecordForView.customerMobile)}
                  </p>
                  {selectedRecordForView.customerAadhar && (
                    <p className="text-slate-500 dark:text-slate-400 font-mono">
                      Aadhaar: {isMasterRevealed ? selectedRecordForView.customerAadhar : maskAadhaar(selectedRecordForView.customerAadhar)}
                    </p>
                  )}
                  {selectedRecordForView.customerAddress && (
                    <p className="text-slate-500 dark:text-slate-400 mt-1">Address: {selectedRecordForView.customerAddress}</p>
                  )}
                </div>

                <div>
                  <span className="text-slate-500 dark:text-slate-400 font-mono text-[10px] uppercase block">Device Information</span>
                  <span className="font-bold text-teal-700 dark:text-teal-300 text-sm">
                    {selectedRecordForView.mobileBrand} {selectedRecordForView.modelName}
                  </span>
                  <p className="text-slate-700 dark:text-slate-300 font-mono mt-0.5 font-semibold">
                    IMEI 1: {isMasterRevealed ? selectedRecordForView.imei1 : maskImei(selectedRecordForView.imei1)}
                  </p>
                  {selectedRecordForView.imei2 && (
                    <p className="text-slate-700 dark:text-slate-300 font-mono">
                      IMEI 2: {isMasterRevealed ? selectedRecordForView.imei2 : maskImei(selectedRecordForView.imei2)}
                    </p>
                  )}
                  {selectedRecordForView.basebandVersion && (
                    <p className="text-amber-700 dark:text-amber-400 font-mono">Baseband: {selectedRecordForView.basebandVersion}</p>
                  )}
                </div>
              </div>

              {selectedRecordForView.customerType === 'other_shop' && (
                <div className="bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-500/35 p-3 rounded-2xl text-purple-200">
                  <span className="text-[10px] font-mono uppercase font-bold text-purple-700 dark:text-purple-300 block">Dealer / Shop Details</span>
                  <p className="font-bold text-slate-900 dark:text-white">{selectedRecordForView.shopName || 'Shop Dealer'}</p>
                  <p className="text-xs">
                    Shopkeeper / Tech: {selectedRecordForView.shopkeeperName || 'N/A'}
                    {selectedRecordForView.shopkeeperMobile ? ` • Mob: ${isMasterRevealed ? selectedRecordForView.shopkeeperMobile : maskMobile(selectedRecordForView.shopkeeperMobile)}` : ''}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-center">
                <div className="bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block uppercase">Work Done</span>
                  <span className="font-bold text-slate-900 dark:text-white text-xs">{selectedRecordForView.workType}</span>
                </div>
                <div className="bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block uppercase">Service Charge</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono text-sm">{formatCurrency(selectedRecordForView.charge)}</span>
                  <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono block">({selectedRecordForView.paymentMode})</span>
                </div>
                <div className="bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block uppercase">Ownership Proof</span>
                  <span className={`font-bold font-mono text-[11px] px-2 py-0.5 rounded inline-block mt-0.5 border ${getProofSummary(selectedRecordForView).ownershipBadgeColor}`}>
                    {getProofSummary(selectedRecordForView).ownershipProofName} — {getProofSummary(selectedRecordForView).ownershipStatus}
                  </span>
                </div>
                <div className="bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block uppercase">ID Proof Status</span>
                  <span className={`font-bold font-mono text-[11px] px-2 py-0.5 rounded inline-block mt-0.5 border ${getProofSummary(selectedRecordForView).idBadgeColor}`}>
                    {getProofSummary(selectedRecordForView).isIdProvided 
                      ? `${getProofSummary(selectedRecordForView).idProofName} — Verified` 
                      : getProofSummary(selectedRecordForView).isDealerNoId
                      ? 'No ID (Shop Dealer)'
                      : 'Not Provided (Declaration Only)'}
                  </span>
                </div>
              </div>

              {selectedRecordForView.technicianNotes && (
                <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono uppercase block">Technician Notes & Phone Condition</span>
                  <p className="text-slate-700 dark:text-slate-300 mt-0.5">{selectedRecordForView.technicianNotes}</p>
                </div>
              )}

              {/* ATTACHED DOCUMENT / ID PROOF FILES (Google Drive / Local Queue Preview, Privacy-Gated) */}
              {(() => {
                const resolvedPhoto = resolveRecordDocPreview(selectedRecordForView);
                const driveDocUrls = getRecordDriveDocUrls(selectedRecordForView);
                const localAtts = getRecordLocalAttachments(selectedRecordForView);
                if (!resolvedPhoto && driveDocUrls.length === 0 && localAtts.length === 0) return null;
                const photoRevealKey = `docphoto_${selectedRecordForView.id}`;
                const canSeePhoto = ROLE_PERMISSIONS[currentUserRole].canViewFullAadhaar;
                const isPhotoVisible = canSeePhoto && isFieldRevealed(photoRevealKey);
                const photoSecLeft = getFieldRemainingSec(photoRevealKey);
                const isDriveHosted = isRemoteHttpUrl(resolvedPhoto);

                return (
                  <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-2xl border border-teal-200 dark:border-teal-500/40 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-teal-700 dark:text-teal-300 font-mono uppercase font-bold flex items-center gap-1.5">
                        <ImageIcon size={13} />
                        {driveDocUrls.length > 0 || isDriveHosted
                          ? 'Google Drive Document Proof (Lightweight Firestore Link)'
                          : `Attached Document Proof (${Math.max(1, localAtts.length)} file${localAtts.length > 1 ? 's' : ''} · Queued for Drive)`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canSeePhoto && (
                          <>
                            {resolvedPhoto && (
                              <button
                                type="button"
                                onClick={() => toggleFieldReveal(photoRevealKey, 'aadhaar')}
                                className="px-2.5 py-1 bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-mono text-slate-800 dark:text-slate-100 flex items-center gap-1 cursor-pointer"
                              >
                                {isPhotoVisible ? <EyeOff size={11} /> : <Eye size={11} />}
                                <span>{isPhotoVisible ? `Hide (${photoSecLeft}s)` : 'Reveal Doc (10s)'}</span>
                              </button>
                            )}
                            {selectedRecordForView.slipDriveUrl && (
                              <button
                                type="button"
                                onClick={() => openSafeUrl(selectedRecordForView.slipDriveUrl!)}
                                className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/40 rounded-lg text-[10px] font-mono text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink size={11} />
                                <span>Open Signed Slip</span>
                              </button>
                            )}
                            {driveDocUrls.length > 0 || localAtts.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleOpenUploadedDocs(selectedRecordForView)}
                                className="px-2.5 py-1 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 rounded-lg text-[10px] font-mono text-teal-700 dark:text-teal-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink size={11} />
                                <span>
                                  {driveDocUrls.length > 1
                                    ? `View Uploaded Docs (${driveDocUrls.length})`
                                    : driveDocUrls.length === 1
                                    ? 'Open ID Doc'
                                    : `View Uploaded Doc${localAtts.length > 1 ? 's' : ''}`}
                                </span>
                              </button>
                            ) : resolvedPhoto ? (
                              <button
                                type="button"
                                onClick={() => handleDownloadDocumentPhoto(selectedRecordForView)}
                                className="px-2.5 py-1 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 rounded-lg text-[10px] font-mono text-teal-700 dark:text-teal-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                {isDriveHosted ? <ExternalLink size={11} /> : <Download size={11} />}
                                <span>{isDriveHosted ? 'Open in Drive' : 'Save JPEG'}</span>
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>

                    {resolvedPhoto && (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black flex items-center justify-center min-h-[160px]">
                        <img
                          src={getDriveDisplayImageUrl(resolvedPhoto)}
                          onError={(e) => {
                            const fallback = getDriveFallbackImageUrl(resolvedPhoto);
                            if (fallback && e.currentTarget.src !== fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                          alt="Customer Document Proof"
                          className={`max-h-72 w-auto object-contain transition-all duration-200 ${
                            isPhotoVisible ? 'blur-0' : 'blur-md opacity-40 scale-105 select-none pointer-events-none'
                          }`}
                        />
                        {!isPhotoVisible && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 p-4 text-center">
                            <Lock size={20} className="text-amber-700 dark:text-amber-400" />
                            <p className="text-xs font-mono text-slate-800 dark:text-slate-100 font-semibold">
                              {canSeePhoto
                                ? 'Document Photo Masked for Privacy'
                                : 'Restricted to Owner / Manager Role'}
                            </p>
                            {canSeePhoto && (
                              <button
                                type="button"
                                onClick={() => toggleFieldReveal(photoRevealKey, 'aadhaar')}
                                className="px-3 py-1 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300 rounded-lg text-[11px] font-mono font-bold cursor-pointer"
                              >
                                Click to Reveal (10s Auto-Hide)
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex-shrink-0 flex items-center justify-between gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#12151E]">
              <div>
                <button
                  onClick={toggleMasterReveal}
                  className="px-3 py-1.5 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono text-slate-700 dark:text-slate-300 cursor-pointer flex items-center gap-1.5"
                >
                  {isMasterRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{isMasterRevealed ? 'Re-Mask Details' : 'Reveal Full Details (10s)'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => copyPoliceText(selectedRecordForView)}
                  className="px-3 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-mono text-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Copy size={13} /> <span>Copy Text</span>
                </button>
                <button
                  onClick={() => {
                    const r = selectedRecordForView;
                    setSelectedRecordForView(null);
                    openRecordPrintOrReceiptModal(r);
                  }}
                  className="px-4 py-2 bg-teal-600 text-white font-bold rounded-xl font-mono text-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Printer size={13} />{' '}
                  <span>{selectedRecordForView.customerType === 'other_shop' ? 'View Receipt / Slip' : 'Print Undertaking Slip'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: BRANDED LEGAL UNDERTAKING & SERVICE SLIP (HD PNG / WHATSAPP / DRIVE) */}
      {/* ========================================================================= */}
      {selectedRecordForPrint && (() => {
        const slipRecord = selectedRecordForPrint;
        const slipPhoto = resolveCustomerLivePhoto(slipRecord);
        const slipSignature = resolveRecordSignature(slipRecord);
        const proofSummary = getProofSummary(slipRecord, printSlipMode === 'safe_masked');
        const ownershipLabel = `${proofSummary.ownershipProofName} — ${proofSummary.ownershipStatus}`;
        const docProofLabel = slipRecord.documentProofType || inferDocProofFromRecord(slipRecord);
        const dealerBalance = getDealerPendingLedgerBalance(slipRecord);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
            <div className="bg-white dark:bg-[#111827] text-slate-900 dark:text-white max-w-4xl w-full max-h-[95dvh] flex flex-col rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
              {/* Top Toolbar (Do not print) */}
              <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] print:hidden">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 truncate">
                    {printTemplateKind === 'receipt' ? 'Service Receipt:' : 'Legal Undertaking Slip:'}{' '}
                    {slipRecord.tokenNo}
                  </span>

                  {/* Template Switch: Clean Receipt vs Legal Undertaking Slip */}
                  <div className="flex bg-slate-200 dark:bg-slate-800 p-0.5 rounded-lg text-[10.5px] font-mono">
                    <button
                      type="button"
                      onClick={() => setPrintTemplateKind('receipt')}
                      className={`px-2 sm:px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        printTemplateKind === 'receipt'
                          ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-white font-bold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Receipt Template
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintTemplateKind('legal_slip')}
                      className={`px-2 sm:px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        printTemplateKind === 'legal_slip'
                          ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-white font-bold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Legal Slip
                    </button>
                  </div>

                  {/* Masked vs Full Audit Copy Switch (only shown on Legal Slip) */}
                  {printTemplateKind === 'legal_slip' && (
                    <div className="flex bg-slate-200 dark:bg-slate-800 p-0.5 rounded-lg text-[10.5px] font-mono">
                      <button
                        type="button"
                        onClick={() => setPrintSlipMode('safe_masked')}
                        className={`px-2 sm:px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                          printSlipMode === 'safe_masked'
                            ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-white font-bold shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Masked (Customer)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintSlipMode('full_audit')}
                        className={`px-2 sm:px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                          printSlipMode === 'full_audit'
                            ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-white font-bold shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Full (Police / Audit)
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedRecordForPrint(null)}
                  className="p-1.5 bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer shrink-0"
                  aria-label="Close slip modal"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Branded Preview Canvas (Responsive auto-fit for 360px phones & desktops) */}
              <div
                id="printable-service-slip"
                ref={slipPreviewContainerRef}
                className="flex-1 overflow-y-auto overflow-x-hidden bg-[#F7F5F0] p-2 sm:p-5 flex justify-center items-start"
              >
                <div
                  style={{
                    width: `${Math.round(720 * slipPreviewScale)}px`,
                    height: `${slipPreviewHeight}px`,
                    position: 'relative',
                    overflow: 'hidden',
                    flexShrink: 0
                  }}
                >
                  <div
                    ref={slipPreviewCardWrapRef}
                    style={{
                      width: '720px',
                      transform: `scale(${slipPreviewScale})`,
                      transformOrigin: 'top left'
                    }}
                  >
                    {printTemplateKind === 'receipt' ? (
                      <FrpServiceReceiptCard
                        id="shivaji-legal-slip-preview"
                        record={slipRecord}
                        livePhotoUrl={slipPhoto}
                        documentProofLabel={docProofLabel}
                        technicalNotes={getRecordTechnicalNotes(slipRecord)}
                        dealerLedgerBalance={dealerBalance}
                        shopProfile={shopProfile}
                        brandingSettings={brandingSettings}
                      />
                    ) : (
                      <LegalUndertakingSlipCard
                        id="shivaji-legal-slip-preview"
                        record={slipRecord}
                        livePhotoUrl={slipPhoto}
                        signatureDataUrl={slipSignature}
                        masked={printSlipMode === 'safe_masked'}
                        brandingSettings={brandingSettings}
                        ownershipProofLabel={ownershipLabel}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Bottom 1-Tap Action Bar (WhatsApp Share, Download HD PNG, Sync to Drive, Print) */}
              <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090D16] print:hidden">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <button
                    type="button"
                    disabled={slipActionBusy !== null}
                    onClick={() => handleShareSlipWhatsApp(slipRecord)}
                    className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-sm"
                  >
                    {slipActionBusy === 'whatsapp' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <MessageCircle size={15} />
                    )}
                    <span>{slipActionBusy === 'whatsapp' ? 'Opening...' : 'Send WhatsApp'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={slipActionBusy !== null}
                    onClick={() => handleSystemShareSlip(slipRecord)}
                    title="Share File via System Share Sheet"
                    aria-label="Share File"
                    className="min-h-[42px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {slipActionBusy === 'system-share' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Share2 size={14} />
                    )}
                    <span className="hidden sm:inline">Share File</span>
                  </button>

                  <button
                    type="button"
                    disabled={slipActionBusy !== null}
                    onClick={() => handleDownloadSlipPng(slipRecord)}
                    className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {slipActionBusy === 'download' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Download size={15} />
                    )}
                    <span>{slipActionBusy === 'download' ? 'Saving...' : 'Download PNG'}</span>
                  </button>

                  {uploadFrpSlipToDrive && (
                    <button
                      type="button"
                      disabled={slipActionBusy !== null}
                      onClick={() => handleManualUploadSlipToDrive(slipRecord)}
                      className="min-h-[42px] px-3.5 py-2 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/40 text-teal-700 dark:text-teal-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      title="Upload this branded slip/receipt to Google Drive & log in FRP Sheet"
                    >
                      {slipActionBusy === 'drive' ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Cloud size={14} />
                      )}
                      <span>{slipActionBusy === 'drive' ? 'Uploading...' : 'Sync Slip to Drive'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Printer size={14} />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* Off-screen Full-Resolution 720px Template for crisp PNG Export & WhatsApp Share */}
            {printTemplateKind === 'receipt' ? (
              <FrpServiceReceiptCard
                id="shivaji-legal-slip-export"
                record={slipRecord}
                livePhotoUrl={slipPhoto}
                documentProofLabel={docProofLabel}
                technicalNotes={getRecordTechnicalNotes(slipRecord)}
                dealerLedgerBalance={dealerBalance}
                shopProfile={shopProfile}
                brandingSettings={brandingSettings}
                offscreen
              />
            ) : (
              <LegalUndertakingSlipCard
                id="shivaji-legal-slip-export"
                record={slipRecord}
                livePhotoUrl={slipPhoto}
                signatureDataUrl={slipSignature}
                masked={printSlipMode === 'safe_masked'}
                brandingSettings={brandingSettings}
                ownershipProofLabel={ownershipLabel}
                offscreen
              />
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL: CSV EXPORT OPTIONS (Masked vs Master) */}
      {/* ========================================================================= */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/85 backdrop-blur-md">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Download size={18} className="text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white font-mono">Export Register to CSV / Excel</h3>
              </div>
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="p-1 bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300">
              Select the privacy level for this export. Masked CSV hides sensitive Aadhaar and IMEI numbers to prevent data leakage.
            </p>

            <div className="space-y-2.5">
              <button
                onClick={() => handleExportCSV(true)}
                className="w-full p-3 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-emerald-200 dark:border-emerald-500/35 rounded-xl text-left transition-all cursor-pointer flex items-center justify-between group"
              >
                <div>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 text-xs block">🛡️ Masked CSV (Safe Copy)</span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">Aadhaar (XXXX XXXX 1234), IMEI masked. Suitable for staff & accounting.</span>
                </div>
                <Download size={16} className="text-emerald-700 dark:text-emerald-400 group-hover:translate-y-0.5 transition-transform" />
              </button>

              <button
                onClick={() => handleExportCSV(false)}
                disabled={!ROLE_PERMISSIONS[currentUserRole].canExportFullCsv}
                className={`w-full p-3 border rounded-xl text-left transition-all flex items-center justify-between group ${
                  ROLE_PERMISSIONS[currentUserRole].canExportFullCsv
                    ? 'bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border-amber-200 dark:border-amber-500/35 cursor-pointer'
                    : 'bg-slate-50/95 dark:bg-[#090D16]/90 border-gray-700/50 opacity-50 cursor-not-allowed'
                }`}
              >
                <div>
                  <span className="font-bold text-amber-700 dark:text-amber-400 text-xs block">👑 Master Full CSV (Admin Only)</span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">Includes raw 12-digit Aadhaar and full 15-digit IMEI for legal / police audits.</span>
                </div>
                <Key size={16} className="text-amber-700 dark:text-amber-400" />
              </button>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="px-4 py-1.5 bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PRINT ALL / POLICE REGISTER BOOK */}
      {/* ========================================================================= */}
      {isPrintAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-white text-black max-w-4xl w-full max-h-[94vh] flex flex-col rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex-shrink-0 flex items-center justify-between px-5 py-3 border-b border-gray-300 bg-gray-50 print:hidden">
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-bold text-gray-700">
                  📄 Police Register Book (कुल {frpRecords.length} रिकॉर्ड्स)
                </span>
                <label className="flex items-center gap-1.5 text-xs text-gray-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printAllMasked}
                    onChange={(e) => setPrintAllMasked(e.target.checked)}
                    className="rounded border-gray-400"
                  />
                  <span>Mask Sensitive Aadhaar & IMEI on print</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-1.5 bg-slate-100/80 dark:bg-[#090D16] text-white hover:bg-black rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} /> <span>PRINT REGISTER</span>
                </button>
                <button
                  onClick={() => setIsPrintAllOpen(false)}
                  className="px-3 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg text-xs font-mono cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              <div className="text-center border-b-2 border-black pb-2">
                <h1 className="text-lg font-black uppercase">{resolvedShop.shopName} - FRP & SOFTWARE UNLOCKING POLICE REGISTER</h1>
                <p className="text-[10px] text-gray-600">Complete Register Dossier for Official Verification • Generated on {new Date().toLocaleDateString('en-IN')}</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[10px] border-collapse border border-black">
                  <thead>
                    <tr className="bg-gray-100 border-b border-black text-left">
                      <th className="p-1.5 border border-black font-bold">Token</th>
                      <th className="p-1.5 border border-black font-bold">Date</th>
                      <th className="p-1.5 border border-black font-bold">Customer Name & Phone</th>
                      <th className="p-1.5 border border-black font-bold">Device Model</th>
                      <th className="p-1.5 border border-black font-bold">IMEI 1</th>
                      <th className="p-1.5 border border-black font-bold">Ownership Proof</th>
                      <th className="p-1.5 border border-black font-bold">ID Proof (Verified)</th>
                      <th className="p-1.5 border border-black font-bold">Work</th>
                      <th className="p-1.5 border border-black font-bold">Charge ₹</th>
                    </tr>
                  </thead>
                  <tbody>
                    {frpRecords.map((r) => {
                      const p = getProofSummary(r, printAllMasked);
                      const mob = printAllMasked ? maskMobile(r.customerMobile) : r.customerMobile;
                      const imei1 = printAllMasked ? maskImei(r.imei1) : r.imei1;

                      return (
                        <tr key={r.id} className="border-b border-gray-300 hover:bg-gray-50">
                          <td className="p-1.5 border border-black font-mono font-bold">{r.tokenNo}</td>
                          <td className="p-1.5 border border-black font-mono">{new Date(r.date).toLocaleDateString('en-IN')}</td>
                          <td className="p-1.5 border border-black">
                            <strong>{r.customerName}</strong>
                            <br />
                            {mob}
                          </td>
                          <td className="p-1.5 border border-black font-bold">{r.mobileBrand} {r.modelName}</td>
                          <td className="p-1.5 border border-black font-mono font-semibold">{imei1}</td>
                          <td className="p-1.5 border border-black font-mono">{p.ownershipProofName} — {p.ownershipStatus}</td>
                          <td className="p-1.5 border border-black font-mono">
                            {p.isIdProvided
                              ? `${p.idProofName} (Verified)`
                              : p.isDealerNoId
                              ? 'No ID (Shop Dealer)'
                              : 'Not Provided'}
                          </td>
                          <td className="p-1.5 border border-black">{r.workType}</td>
                          <td className="p-1.5 border border-black font-mono font-bold">₹{r.charge}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: POLICE GUIDELINES & LEGAL DEFENSE RULES */}
      {/* ========================================================================= */}
      {isLegalHelpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl max-w-xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex-shrink-0 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4 bg-white dark:bg-[#111827]">
              <div className="flex items-center gap-2">
                <ShieldCheck size={20} className="text-teal-700 dark:text-teal-300" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">
                  दुकानदार कानूनी सुरक्षा एवं पुलिस दिशानिर्देश
                </h3>
              </div>
              <button
                onClick={() => setIsLegalHelpOpen(false)}
                className="p-1.5 bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <div className="p-3.5 bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold text-teal-700 dark:text-teal-300 uppercase font-mono">
                  1. अनलॉकिंग करते समय इन 4 बातों का हमेशा ध्यान रखें:
                </h4>
                <ul className="list-disc list-inside space-y-1 text-slate-500 dark:text-slate-400">
                  <li><strong>ग्राहक का 12-अंकों का आधार कार्ड</strong> और चालू मोबाइल नंबर हमेशा दर्ज करें।</li>
                  <li><strong>फोन का 15-अंकों का IMEI 1 और IMEI 2</strong> सही-सही भरें।</li>
                  <li>ग्राहक से शपथ-पत्र (Self-Declaration) पर हस्ताक्षर लें।</li>
                  <li>अगर कोई अज्ञात या संदिग्ध व्यक्ति बिना सिम, बिना बिल वाला फोन लेकर आए तो विशेष सावधानी बरतें।</li>
                </ul>
              </div>

              <div className="p-3.5 bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold text-amber-700 dark:text-amber-400 uppercase font-mono">
                  2. अगर कभी पुलिस जांच के लिए दुकान पर आए तो क्या करें?
                </h4>
                <p className="text-slate-500 dark:text-slate-400">
                  आप बेफिक्र रहें! ऐप के सर्च बार में पुलिस द्वारा दिया गया <strong>IMEI नंबर</strong> डालें। 1 सेकंड में उस फोन को लाने वाले ग्राहक का नाम, आधार, मोबाइल नंबर और तारीख सामने आ जाएगी। आप तुरंत उसका प्रिंट निकाल कर पुलिस को दे सकते हैं। इससे आप (दुकानदार) पूरी तरह सुरक्षित रहेंगे।
                </p>
              </div>

              <div className="p-3.5 bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold text-emerald-700 dark:text-emerald-400 uppercase font-mono">
                  3. 3-लेयर डेटा प्राइवेसी एवं सुरक्षा:
                </h4>
                <p className="text-slate-500 dark:text-slate-400">
                  स्क्रीन पर आधार नंबर (`XXXX XXXX 1234`) और IMEI नंबर (`XXXXXXXXXXXX1234`) हमेशा मास्क रहता है। किसी भी ग्राहक का निजी डेटा सामने खुली स्क्रीन पर नहीं दिखेगा। आवश्यकता पड़ने पर ऑथराइज्ड ऑपरेटर 👁 बटन दबाकर 10 सेकंड के लिए देख सकते हैं।
                </p>
              </div>
            </div>

            <div className="flex-shrink-0 flex justify-end px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#12151E]">
              <button
                onClick={() => setIsLegalHelpOpen(false)}
                className="px-4 py-2 bg-teal-600 text-white font-bold rounded-xl text-xs font-mono cursor-pointer"
              >
                समझ गया (OK)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: IN-APP DELETE CONFIRMATION */}
      {/* ========================================================================= */}
      {recordToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#111827] border border-rose-200 dark:border-rose-500/35 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-700 dark:text-rose-400">
              <div className="p-3 bg-rose-50 dark:bg-rose-500/15 rounded-xl border border-rose-200 dark:border-rose-500/35">
                <Trash2 size={24} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">Delete Software Record?</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">यह रिकॉर्ड हमेशा के लिए हटा दिया जाएगा।</p>
              </div>
            </div>

            <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl text-xs font-mono space-y-1.5">
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Token No:</span>
                <span className="text-teal-700 dark:text-teal-300 font-bold">{recordToDelete.tokenNo}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Customer:</span>
                <span className="text-slate-900 dark:text-white font-semibold">{recordToDelete.customerName}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Device Model:</span>
                <span className="text-slate-700 dark:text-slate-300">{recordToDelete.mobileBrand} {recordToDelete.modelName}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Work Type:</span>
                <span className="text-purple-700 dark:text-purple-400">{recordToDelete.workType}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setRecordToDelete(null)}
                className="px-4 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-mono transition-all cursor-pointer"
              >
                Cancel (रद्द करें)
              </button>
              <button
                onClick={() => {
                  const target = recordToDelete;
                  setRecordToDelete(null);
                  deleteFrpRecord(target.id);
                  setStatusMessage(`🗑️ Deleting record for ${target.customerName} (${target.modelName}) — click Undo within 5s to restore.`);
                  setTimeout(() => setStatusMessage(null), 5000);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs font-mono shadow-lg shadow-rose-600/30 transition-all cursor-pointer"
              >
                Yes, Delete (हटाएं)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: LIVE CAMERA DOCUMENT CAPTURE */}
      {/* ========================================================================= */}
      {isCameraOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
          <div className="bg-white dark:bg-[#111827] border border-teal-200 dark:border-teal-500/40 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-teal-700 dark:text-teal-300">
                <Camera size={18} />
                <h4 className="text-sm font-bold font-mono uppercase">Capture Document Photo</h4>
              </div>
              <button
                type="button"
                onClick={handleCloseCamera}
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-200 dark:border-slate-800 aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-teal-200 dark:border-teal-500/40 rounded-xl" />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Align the Aadhaar Card / ID Proof / Purchase Bill clearly inside the frame and click Capture.
              </p>

              {cameraError && (
                <div className="text-xs font-mono text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 p-2.5 rounded-xl text-center">
                  {cameraError}
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCloseCamera}
                  className="flex-1 py-2.5 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-mono cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  disabled={photoProcessing}
                  className="flex-1 py-2.5 bg-gradient-to-r from-teal-600 to-blue-600 hover:from-teal-700 hover:to-blue-700 text-white font-bold rounded-xl text-xs font-mono flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Camera size={14} />
                  <span>{photoProcessing ? 'Saving...' : 'Capture Photo'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <LiveCounterCameraModal
        isOpen={isLiveCameraOpen}
        onClose={() => setIsLiveCameraOpen(false)}
        onCapture={(stampedJpeg) => {
          setPhotoError(null);
          setFormData((prev) => ({ ...prev, customerPhotoUrl: stampedJpeg }));
        }}
        title={
          isDealerMode
            ? 'Capture Dealer / Shopkeeper Live Photo'
            : 'Capture Customer Live Photo (Counter)'
        }
        stampLabel={isDealerMode ? 'SHIVAJI MOBILE • DEALER LIVE' : 'SHIVAJI MOBILE • LIVE PHOTO'}
        initialFacingMode="user"
      />

      {/* Off-screen Full-Resolution Branded Legal Undertaking Slip for Automatic Google Drive & Sheet Upload */}
      {pendingSlipAutoUpload && (
        <LegalUndertakingSlipCard
          id="shivaji-legal-slip-auto-upload"
          record={pendingSlipAutoUpload.record}
          livePhotoUrl={pendingSlipAutoUpload.livePhotoUrl}
          signatureDataUrl={pendingSlipAutoUpload.signatureDataUrl}
          masked={false}
          brandingSettings={brandingSettings}
          ownershipProofLabel={`${getProofSummary(pendingSlipAutoUpload.record, false).ownershipProofName} — ${getProofSummary(pendingSlipAutoUpload.record, false).ownershipStatus}`}
          offscreen
        />
      )}

      {/* Off-screen Full-Resolution Receipt Template when sharing 1-click from FRP Ledger/History */}
      {ledgerShareRecord && (
        <FrpServiceReceiptCard
          id="shivaji-frp-ledger-receipt-export"
          record={ledgerShareRecord}
          livePhotoUrl={resolveCustomerLivePhoto(ledgerShareRecord)}
          documentProofLabel={ledgerShareRecord.documentProofType || inferDocProofFromRecord(ledgerShareRecord)}
          technicalNotes={getRecordTechnicalNotes(ledgerShareRecord)}
          dealerLedgerBalance={getDealerPendingLedgerBalance(ledgerShareRecord)}
          shopProfile={shopProfile}
          brandingSettings={brandingSettings}
          offscreen
        />
      )}

      <BarcodeScannerModal
        isOpen={isImeiScannerOpen}
        onClose={() => setIsImeiScannerOpen(false)}
        onScanSuccess={(code) =>
          setFormData((prev) => ({
            ...prev,
            imei1: code.replace(/\D/g, '').slice(0, 15)
          }))
        }
        title="Scan Device IMEI Barcode"
        helperText="Scan IMEI 1 barcode from phone box or sticker."
      />

      {viewingDocsModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16]">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {viewingDocsModal.title}
                </h3>
                {viewingDocsModal.subtitle && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {viewingDocsModal.subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewingDocsModal(null)}
                className="p-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {viewingDocsModal.driveUrls.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-mono uppercase font-bold text-emerald-700 dark:text-emerald-400 block">
                    Google Drive Document Links
                  </span>
                  <div className="space-y-2">
                    {viewingDocsModal.driveUrls.map((url, idx) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => openSafeUrl(url)}
                        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-700/50 text-emerald-800 dark:text-emerald-300 text-xs font-mono font-bold cursor-pointer"
                      >
                        <span>Open Document {idx + 1} in Google Drive</span>
                        <ExternalLink size={14} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {viewingDocsModal.attachments.length > 0 && (
                <div className="space-y-2.5">
                  <span className="text-[10px] font-mono uppercase font-bold text-slate-500 dark:text-slate-400 block">
                    Uploaded Document Files ({viewingDocsModal.attachments.length})
                  </span>
                  {viewingDocsModal.attachments.map((att) => {
                    const isPdf = isBase64PdfUrl(att.dataUrl) || att.mimeType === 'application/pdf';
                    return (
                      <div
                        key={att.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {att.fileName}
                            </p>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {att.docType} • {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                            </p>
                          </div>
                          <a
                            href={att.dataUrl}
                            download={att.fileName}
                            className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-mono font-bold flex items-center gap-1 shrink-0"
                          >
                            <Download size={12} />
                            <span>Save</span>
                          </a>
                        </div>
                        {isPdf ? (
                          <div className="p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                            <FileText size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
                            <span>PDF document ready — tap Save or open Drive link above.</span>
                          </div>
                        ) : (
                          <img
                            src={att.dataUrl}
                            alt={att.fileName}
                            className="max-h-64 w-full object-contain rounded-lg bg-black border border-slate-200 dark:border-slate-800"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] flex justify-end">
              <button
                type="button"
                onClick={() => setViewingDocsModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-mono font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
