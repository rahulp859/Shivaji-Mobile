import React, { useState, useMemo, useRef } from 'react';
import {
  RepairJob,
  RepairJobPart,
  RepairJobStatus,
  Transaction,
  ShopProfile,
  ShopBrandingSettings,
  Product,
  Category,
  FrpRecord,
  CustomerType,
  FrpWorkType,
  BillStatus,
  IdProofType,
  DEFAULT_SHOP_PROFILE,
  MOBILE_BRANDS,
  REPAIR_COMMON_FAULTS,
  REPAIR_ACCESSORIES_LIST,
  formatWarrantyRange
} from '../types';
import { logSaleToGoogleSheet } from '../services/sheetBackupSync';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import {
  Wrench,
  Plus,
  Minus,
  Search,
  Download,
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
  Tag,
  Package,
  ShieldCheck,
  Camera,
  Upload,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  compressFrpDocumentToJpeg,
  getDriveDisplayImageUrl,
  getDriveFallbackImageUrl,
  isRemoteHttpUrl
} from '../services/frpDriveSync';
import {
  WORK_TYPES,
  BILL_STATUS_OPTIONS,
  DIRECT_ID_PROOF_TYPES,
  DEALER_ID_PROOF_TYPES
} from './FrpRegisterView';
import {
  SaleReceiptTextPayload,
  SaleReceiptTextItem,
  ReceiptLanguage,
  buildSaleWhatsAppReceipt,
  buildRepairStatusWhatsAppMessage
} from '../utils/whatsappReceipt';
import { extractTenDigitPhone } from './DigitalReceiptModal';
import { BrandedReceiptCard, BrandedReceiptCardData } from './BrandedReceiptCard';
import {
  buildWhatsAppTextUrl,
  downloadElementAsPng,
  isValidWhatsAppPhone,
  shareElementAsWhatsAppImage,
  shareElementViaSystemSheet
} from '../utils/shareReceiptImage';
import { openSafeUrl, useAppDialog } from './AppDialogProvider';
import { Image as ImageIcon, Share2 } from 'lucide-react';

interface RepairJobsViewProps {
  isAdmin: boolean;
  activeUserName: string;
  repairJobs: RepairJob[];
  products?: Product[];
  categories?: Category[];
  frpRecords?: FrpRecord[];
  shopUpiId: string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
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
  onAddFrpRecord?: (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string },
    addToLedger?: boolean
  ) => FrpRecord;
  onUpdateFrpRecord?: (id: string, updates: Partial<FrpRecord>) => void;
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
  products = [],
  categories = [],
  frpRecords = [],
  shopUpiId,
  shopProfile,
  brandingSettings,
  onAddRepairJob,
  onUpdateRepairJob,
  onDeleteRepairJob,
  onAddTransaction,
  onRecordCreditSaleToKhata,
  onAddFrpRecord,
  onUpdateFrpRecord
}) => {
  const { notify, promptPhoneNumber } = useAppDialog();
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

  // Spare Parts (Live Inventory Connection) State
  const [selectedParts, setSelectedParts] = useState<RepairJobPart[]>([]);
  const [isPartsPickerOpen, setIsPartsPickerOpen] = useState(false);
  const [partsCategoryFilter, setPartsCategoryFilter] = useState<string>('all');
  const [partsSearchQuery, setPartsSearchQuery] = useState('');

  // Software / FRP Police KYC & Bill Photo State (matches FrpRegisterView)
  const [softwareKycEnabled, setSoftwareKycEnabled] = useState(false);
  const [swCustomerType, setSwCustomerType] = useState<CustomerType>('direct_customer');
  const [swWorkType, setSwWorkType] = useState<FrpWorkType>('Flashing / Bootloop Repair');
  const [swBillStatus, setSwBillStatus] = useState<BillStatus>('bill_available');
  const [swIdProofType, setSwIdProofType] = useState<IdProofType>('Aadhaar Card');
  const [swIdNumber, setSwIdNumber] = useState('');
  const [swShopName, setSwShopName] = useState('');
  const [swShopkeeperMobile, setSwShopkeeperMobile] = useState('');
  const [swImei2, setSwImei2] = useState('');
  const [swBasebandVersion, setSwBasebandVersion] = useState('');
  const [swPhotoUrl, setSwPhotoUrl] = useState('');
  const [swPhotoProcessing, setSwPhotoProcessing] = useState(false);
  const [swPhotoError, setSwPhotoError] = useState<string | null>(null);
  const [swDeclarationAccepted, setSwDeclarationAccepted] = useState(true);
  const swCameraInputRef = useRef<HTMLInputElement | null>(null);
  const swGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const partsSectionRef = useRef<HTMLDivElement | null>(null);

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
  const [deliverReceipt, setDeliverReceipt] = useState<SaleReceiptTextPayload | null>(null);
  const [inlineCardData, setInlineCardData] = useState<BrandedReceiptCardData | null>(null);
  const [inlinePhone, setInlinePhone] = useState<string>('');
  const [inlinePhoneError, setInlinePhoneError] = useState<string>('');
  const inlinePhoneInputRef = useRef<HTMLInputElement | null>(null);
  const [isDownloadingPngId, setIsDownloadingPngId] = useState<string | null>(null);
  const [pngExportData, setPngExportData] = useState<BrandedReceiptCardData | null>(null);

  // WhatsApp Ready Alert Modal State
  const [waJob, setWaJob] = useState<RepairJob | null>(null);
  const [waMessage, setWaMessage] = useState('');
  const [waCopied, setWaCopied] = useState(false);
  const [isSendingWaImg, setIsSendingWaImg] = useState(false);
  const [waImgStatus, setWaImgStatus] = useState('');
  const [waLang, setWaLang] = useState<ReceiptLanguage>(() => {
    try {
      return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  useModalBackHandler(isFormOpen, () => setIsFormOpen(false), 'repair-job-form');
  useModalBackHandler(Boolean(deliverJob), () => setDeliverJob(null), 'repair-deliver-bill');
  useModalBackHandler(Boolean(waJob), () => setWaJob(null), 'repair-wa-alert');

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

  const resetSoftwareKycFields = () => {
    setSoftwareKycEnabled(false);
    setSwCustomerType('direct_customer');
    setSwWorkType('Flashing / Bootloop Repair');
    setSwBillStatus('bill_available');
    setSwIdProofType('Aadhaar Card');
    setSwIdNumber('');
    setSwShopName('');
    setSwShopkeeperMobile('');
    setSwImei2('');
    setSwBasebandVersion('');
    setSwPhotoUrl('');
    setSwPhotoError(null);
    setSwDeclarationAccepted(true);
  };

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
    setSelectedParts([]);
    setIsPartsPickerOpen(false);
    setPartsCategoryFilter('all');
    setPartsSearchQuery('');
    resetSoftwareKycFields();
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

  const openEditModal = (job: RepairJob, focusParts: boolean = false) => {
    setEditingJob(job);
    setCustomerName(job.customerName);
    setCustomerPhone(job.customerPhone || '');
    setDeviceBrand(job.deviceBrand || 'Samsung');
    setDeviceModel(job.deviceModel || '');
    setImeiOrSerial(job.imeiOrSerial || '');
    setPasscodeNote(job.passcodeNote || '');
    setProblemDescription(job.problemDescription || '');
    setAccessoriesReceived(job.accessoriesReceived || []);
    setSelectedParts(Array.isArray(job.partsUsed) ? job.partsUsed.map((p) => ({ ...p })) : []);
    setIsPartsPickerOpen(focusParts);
    setPartsCategoryFilter('all');
    setPartsSearchQuery('');
    setEstimatedCost(String(job.estimatedCost || ''));
    setAdvancePaid(String(job.advancePaid || ''));
    setAdvanceMode(job.advanceMode || 'Cash');
    setExpectedDeliveryDate(job.expectedDeliveryDate || getTodayDateInputValue());
    setTechnicianName(job.technicianName || '');
    setTechnicianNotes(job.technicianNotes || '');
    setJobStatus(job.status);
    setFormError('');

    // Hydrate linked FRP / Software KYC record if present
    const linkedFrp = job.linkedFrpRecordId
      ? frpRecords.find((f) => f.id === job.linkedFrpRecordId)
      : undefined;
    if (linkedFrp) {
      setSoftwareKycEnabled(true);
      setSwCustomerType(linkedFrp.customerType || 'direct_customer');
      setSwWorkType((linkedFrp.workType as FrpWorkType) || 'FRP Unlock');
      setSwBillStatus(linkedFrp.billStatus || 'bill_available');
      setSwIdProofType(linkedFrp.idProofType || 'Aadhaar Card');
      setSwIdNumber(linkedFrp.customerAadhar || linkedFrp.idProofNumber || '');
      setSwShopName(linkedFrp.shopName || '');
      setSwShopkeeperMobile(linkedFrp.shopkeeperMobile || '');
      setSwImei2(linkedFrp.imei2 || '');
      setSwBasebandVersion(linkedFrp.basebandVersion || '');
      setSwPhotoUrl(linkedFrp.fileUrl || linkedFrp.customerPhotoUrl || '');
      setSwPhotoError(null);
      setSwDeclarationAccepted(Boolean(linkedFrp.declarationAccepted));
    } else {
      resetSoftwareKycFields();
    }

    setIsFormOpen(true);
    if (focusParts) {
      window.setTimeout(() => {
        partsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
  };

  // --- SPARE PARTS HELPERS (Live Inventory Sync) ---
  const folderCategoryKey = useMemo(() => {
    const match = categories.find(
      (c) => c.key === 'folder' || c.name.toLowerCase().includes('folder') || c.name.toLowerCase().includes('display')
    );
    return match ? match.key : 'folder';
  }, [categories]);

  const getAvailableStockForProduct = (product: Product): number => {
    const alreadyHeldByEditing =
      editingJob && editingJob.status !== 'Cancelled'
        ? (editingJob.partsUsed || [])
            .filter((p) => p.productId === product.id)
            .reduce((sum, p) => sum + (Number(p.quantity) || 0), 0)
        : 0;
    const currentlySelected = selectedParts
      .filter((p) => p.productId === product.id)
      .reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
    return Math.max(0, (Number(product.quantity) || 0) + alreadyHeldByEditing - currentlySelected);
  };

  const partsSubtotal = useMemo(
    () =>
      selectedParts.reduce(
        (sum, p) => sum + (Math.max(1, Number(p.quantity) || 1) * Math.max(0, Number(p.unitPrice) || 0)),
        0
      ),
    [selectedParts]
  );

  // Filter & rank inventory products by category, search query, and smart deviceModel/compatibleModels match
  const pickerProducts = useMemo(() => {
    const q = partsSearchQuery.trim().toLowerCase();
    const modelTokens = `${deviceBrand} ${deviceModel}`
      .toLowerCase()
      .split(/[\s,/+-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && t !== 'mobile' && t !== 'phone');
    const cleanModelLower = deviceModel.trim().toLowerCase();

    const scored = products
      .filter((p) => p.categoryKey !== 'repairing')
      .filter((p) => {
        if (partsCategoryFilter !== 'all' && p.categoryKey !== partsCategoryFilter) return false;
        if (!q) return true;
        const compatJoined = [...(p.compatibility || []), p.compatibleModels || ''].join(' ');
        const hay = `${p.name} ${p.brand || ''} ${p.primaryModel || ''} ${compatJoined} ${p.boxCode || ''} ${p.glassType || ''} ${p.sku || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .map((p) => {
        const compatJoined = [...(p.compatibility || []), p.compatibleModels || ''].join(',');
        const hay = `${p.name} ${p.brand || ''} ${p.primaryModel || ''} ${compatJoined} ${p.boxCode || ''}`.toLowerCase();
        const compatList = compatJoined
          .split(/[,/|\n]+/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

        let matchScore = 0;
        if (cleanModelLower.length >= 2) {
          if (compatList.some((c) => c === cleanModelLower || c.includes(cleanModelLower) || cleanModelLower.includes(c))) {
            matchScore += 100;
          } else if (hay.includes(cleanModelLower)) {
            matchScore += 80;
          }
        }
        modelTokens.forEach((tok) => {
          if (hay.includes(tok)) matchScore += 15;
        });

        return { product: p, matchScore, isModelMatch: matchScore >= 60 };
      })
      .sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        const aInStock = getAvailableStockForProduct(a.product) > 0 ? 1 : 0;
        const bInStock = getAvailableStockForProduct(b.product) > 0 ? 1 : 0;
        if (bInStock !== aInStock) return bInStock - aInStock;
        return a.product.name.localeCompare(b.product.name);
      });

    return scored.slice(0, 40);
  }, [products, partsCategoryFilter, partsSearchQuery, deviceBrand, deviceModel, selectedParts, editingJob]);

  const handleAddPartToJob = (product: Product) => {
    const avail = getAvailableStockForProduct(product);
    if (avail <= 0) {
      setFormError(`"${product.name}" is out of stock (0 available).`);
      return;
    }
    setFormError('');
    const unitPrice = Math.max(0, Number(product.recommendedSellPrice) || 0);
    setSelectedParts((prev) => {
      const idx = prev.findIndex((p) => p.productId === product.id);
      if (idx >= 0) {
        return prev.map((p, i) => (i === idx ? { ...p, quantity: p.quantity + 1 } : p));
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          categoryKey: product.categoryKey,
          quantity: 1,
          unitPrice,
          costPrice: Math.max(0, Number(product.purchaseCost) || 0)
        }
      ];
    });
    // Auto-add part rate into Estimated Cost so shopkeeper never forgets
    if (unitPrice > 0) {
      setEstimatedCost((prev) => {
        const curr = Math.max(0, Number(prev) || 0);
        return String(Math.round(curr + unitPrice));
      });
    }
  };

  const handleChangePartQty = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    const existing = selectedParts.find((p) => p.productId === productId);
    if (!existing) return;

    if (delta > 0 && prod && getAvailableStockForProduct(prod) <= 0) {
      setFormError(`No more stock left for "${existing.productName}".`);
      return;
    }
    setFormError('');

    const nextQty = existing.quantity + delta;
    if (nextQty <= 0) {
      handleRemovePartFromJob(productId);
      return;
    }

    setSelectedParts((prev) =>
      prev.map((p) => (p.productId === productId ? { ...p, quantity: nextQty } : p))
    );
    if (existing.unitPrice > 0) {
      setEstimatedCost((prev) => {
        const curr = Math.max(0, Number(prev) || 0);
        return String(Math.max(0, Math.round(curr + delta * existing.unitPrice)));
      });
    }
  };

  const handleChangePartRate = (productId: string, nextRateStr: string) => {
    const nextRate = Math.max(0, Number(nextRateStr) || 0);
    const existing = selectedParts.find((p) => p.productId === productId);
    if (!existing) return;
    const diff = (nextRate - existing.unitPrice) * existing.quantity;
    setSelectedParts((prev) =>
      prev.map((p) => (p.productId === productId ? { ...p, unitPrice: nextRate } : p))
    );
    if (diff !== 0) {
      setEstimatedCost((prev) => {
        const curr = Math.max(0, Number(prev) || 0);
        return String(Math.max(0, Math.round(curr + diff)));
      });
    }
  };

  const handleRemovePartFromJob = (productId: string) => {
    const existing = selectedParts.find((p) => p.productId === productId);
    if (!existing) return;
    const refund = existing.quantity * existing.unitPrice;
    setSelectedParts((prev) => prev.filter((p) => p.productId !== productId));
    if (refund > 0) {
      setEstimatedCost((prev) => {
        const curr = Math.max(0, Number(prev) || 0);
        return String(Math.max(0, Math.round(curr - refund)));
      });
    }
  };

  // --- SOFTWARE / FRP BILL & ID PHOTO COMPRESSOR (1024px, quality 0.75 for Google Drive) ---
  const compressPhotoToJpeg = (img: HTMLImageElement): string => {
    return compressFrpDocumentToJpeg(img, img.naturalWidth, img.naturalHeight, 1024, 0.75);
  };

  const handleSoftwarePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSwPhotoError(null);
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setSwPhotoError('Only JPEG, PNG, or WebP photos are supported.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setSwPhotoError('Image is too large (max 15 MB).');
      return;
    }
    setSwPhotoProcessing(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          setSwPhotoUrl(compressPhotoToJpeg(img));
        } catch {
          setSwPhotoError('Could not process photo. Please retake or pick another JPEG.');
        } finally {
          setSwPhotoProcessing(false);
        }
      };
      img.onerror = () => {
        setSwPhotoError('Invalid image file.');
        setSwPhotoProcessing(false);
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setSwPhotoError('Failed to read selected photo.');
      setSwPhotoProcessing(false);
    };
    reader.readAsDataURL(file);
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

    const fLower = fault.toLowerCase();
    // Smart trigger: Folder / Display opens Folder inventory picker automatically
    if (fLower.includes('folder') || fLower.includes('display')) {
      setPartsCategoryFilter(folderCategoryKey);
      setPartsSearchQuery('');
      setIsPartsPickerOpen(true);
      window.setTimeout(() => {
        partsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
    } else if (fLower.includes('battery') || fLower.includes('charging') || fLower.includes('back glass')) {
      setPartsCategoryFilter('all');
      setPartsSearchQuery(
        fLower.includes('battery') ? 'battery' : fLower.includes('charging') ? 'charg' : 'panel'
      );
      setIsPartsPickerOpen(true);
    } else if (fLower.includes('software') || fLower.includes('hang on logo')) {
      // Smart trigger: Software / Hang on Logo opens full FRP / Software KYC & Bill Photo section
      setSoftwareKycEnabled(true);
    }
  };

  const handleSaveJob = () => {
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
    if (softwareKycEnabled && !swDeclarationAccepted) {
      setFormError('Please confirm the Software / FRP customer verification undertaking checkbox.');
      return;
    }

    const estNum = Math.max(0, Number(estimatedCost) || 0);
    const advNum = Math.max(0, Number(advancePaid) || 0);

    // Sync / Create linked FRP & Software KYC record (addToLedger = false to prevent double billing!)
    let linkedFrpRecordId = editingJob?.linkedFrpRecordId || '';
    let linkedFrpTokenNo = editingJob?.linkedFrpTokenNo || '';

    if (softwareKycEnabled && onAddFrpRecord) {
      const isAadhaar = swIdProofType === 'Aadhaar Card';
      const frpPayload: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> = {
        customerType: swCustomerType,
        customerName: customerName.trim(),
        customerMobile: customerPhone.trim(),
        customerAadhar: isAadhaar ? swIdNumber.trim() : '',
        idProofType: swIdProofType,
        idProofNumber: !isAadhaar && swIdProofType !== 'No ID (Shop Dealer)' ? swIdNumber.trim() : '',
        customerPhotoUrl: swPhotoUrl || undefined,
        shopName: swCustomerType === 'other_shop' ? swShopName.trim() : '',
        shopkeeperName: swCustomerType === 'other_shop' ? customerName.trim() : '',
        shopkeeperMobile: swCustomerType === 'other_shop' ? swShopkeeperMobile.trim() : '',
        mobileBrand: deviceBrand.trim(),
        modelName: deviceModel.trim(),
        basebandVersion: swBasebandVersion.trim(),
        imei1: imeiOrSerial.trim() || 'Not Provided',
        imei2: swImei2.trim(),
        billStatus: swBillStatus,
        workType: swWorkType,
        charge: estNum,
        paymentMode: 'Pending',
        status: jobStatus === 'Delivered' ? 'Completed' : 'In-Progress',
        technicianNotes: `${editingJob ? `Linked Job ${editingJob.jobToken}` : 'Linked from Repair Job Card'}${technicianNotes.trim() ? ` • ${technicianNotes.trim()}` : ''}`,
        declarationAccepted: swDeclarationAccepted,
        verifiedBy: technicianName.trim() || activeUserName || 'Counter'
      };

      if (linkedFrpRecordId && onUpdateFrpRecord) {
        onUpdateFrpRecord(linkedFrpRecordId, frpPayload);
      } else {
        const createdFrp = onAddFrpRecord(frpPayload, false);
        linkedFrpRecordId = createdFrp.id;
        linkedFrpTokenNo = createdFrp.tokenNo;
      }
    }

    if (editingJob) {
      const nextFinal =
        editingJob.finalCost > 0 && editingJob.finalCost !== editingJob.estimatedCost
          ? editingJob.finalCost
          : estNum;
      onUpdateRepairJob(editingJob.id, {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deviceBrand: deviceBrand.trim(),
        deviceModel: deviceModel.trim(),
        imeiOrSerial: imeiOrSerial.trim(),
        passcodeNote: passcodeNote.trim(),
        problemDescription: problemDescription.trim(),
        accessoriesReceived,
        partsUsed: selectedParts,
        linkedFrpRecordId,
        linkedFrpTokenNo,
        estimatedCost: estNum,
        advancePaid: advNum,
        advanceMode,
        finalCost: nextFinal,
        status: jobStatus,
        technicianName: technicianName.trim(),
        technicianNotes: technicianNotes.trim(),
        expectedDeliveryDate
      });
      setIsFormOpen(false);
      showBanner(
        'success',
        `Job ${editingJob.jobToken} updated${selectedParts.length > 0 ? ` (${selectedParts.length} stock part${selectedParts.length > 1 ? 's' : ''} synced)` : ''}${linkedFrpTokenNo ? ` · ${linkedFrpTokenNo} synced` : ''}.`
      );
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
        partsUsed: selectedParts,
        linkedFrpRecordId,
        linkedFrpTokenNo,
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
      showBanner(
        'success',
        `Job Card ${created.jobToken} created${selectedParts.length > 0 ? ` & ${selectedParts.length} part${selectedParts.length > 1 ? 's' : ''} deducted from stock` : ''}${linkedFrpTokenNo ? ` · KYC saved (${linkedFrpTokenNo})` : ''}.`
      );
    }
  };

  const resolvedShop: ShopProfile = useMemo(
    () => ({
      ...DEFAULT_SHOP_PROFILE,
      ...(shopProfile || {}),
      address: (shopProfile?.address || '').trim() || DEFAULT_SHOP_PROFILE.address,
      phone: ((shopProfile?.phone || '').trim() || DEFAULT_SHOP_PROFILE.phone).replace(
        /8602574148/g,
        '8602574418'
      ),
      instagramHandle: (shopProfile?.instagramHandle || '').trim() || DEFAULT_SHOP_PROFILE.instagramHandle,
      instagramUrl: (shopProfile?.instagramUrl || '').trim() || DEFAULT_SHOP_PROFILE.instagramUrl,
      upiId: (shopProfile?.upiId || shopUpiId || '').trim()
    }),
    [shopProfile, shopUpiId]
  );

  const cleanIndianTenDigits = (raw?: string): string => {
    let digits = (raw || '').replace(/\D/g, '');
    if (digits.startsWith('0091') && digits.length === 14) {
      digits = digits.slice(4);
    } else if (digits.startsWith('91') && digits.length === 12) {
      digits = digits.slice(2);
    } else if (digits.startsWith('0') && digits.length === 11) {
      digits = digits.slice(1);
    }
    return digits.length === 10 ? digits : '';
  };

  const buildRepairBillBundle = (
    job: RepairJob,
    overrides?: {
      finalAmount?: number;
      paidAmount?: number;
      balanceDue?: number;
      paymentMode?: string;
      paidMode?: string;
      customerPhone?: string;
      date?: string;
      notes?: string;
    }
  ): { payload: SaleReceiptTextPayload; cardData: BrandedReceiptCardData } => {
    const totalAmt =
      overrides?.finalAmount !== undefined
        ? Math.max(0, Number(overrides.finalAmount) || 0)
        : Math.max(0, Number(job.finalCost > 0 ? job.finalCost : job.estimatedCost) || 0);
    const paidAmt =
      overrides?.paidAmount !== undefined
        ? Math.max(0, Number(overrides.paidAmount) || 0)
        : job.status === 'Delivered'
          ? totalAmt
          : Math.max(0, Number(job.advancePaid) || 0);
    const balDue =
      overrides?.balanceDue !== undefined
        ? Math.max(0, Number(overrides.balanceDue) || 0)
        : Math.max(0, totalAmt - paidAmt);
    const billDate =
      overrides?.date ||
      new Date(job.deliveredAt || job.updatedAt || job.createdAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    const deviceLabel = `${job.deviceBrand} ${job.deviceModel}`.trim();
    const parts = job.partsUsed || [];
    const partsTotal = parts.reduce(
      (sum, p) => sum + (Number(p.quantity) || 1) * (Number(p.unitPrice) || 0),
      0
    );
    const laborAmt = Math.max(0, totalAmt - partsTotal);

    const textItems: SaleReceiptTextItem[] =
      parts.length > 0
        ? [
            ...parts.map((p) => {
              const matchedProd = products.find((prod) => prod.id === p.productId);
              const wMonths =
                matchedProd?.warrantyMonths && matchedProd.warrantyMonths > 0
                  ? matchedProd.warrantyMonths
                  : undefined;
              const qty = Number(p.quantity) || 1;
              const rate = Number(p.unitPrice) || 0;
              return {
                productName: p.productName,
                quantity: qty,
                unitPrice: rate,
                totalPrice: qty * rate,
                warrantyMonths: wMonths
              };
            }),
            ...(laborAmt > 0
              ? [
                  {
                    productName: `Repair / Service (${job.problemDescription})`,
                    quantity: 1,
                    unitPrice: laborAmt,
                    totalPrice: laborAmt
                  }
                ]
              : [])
          ]
        : [
            {
              productName: `${deviceLabel} — ${job.problemDescription || 'Mobile Repair Service'}`,
              quantity: 1,
              unitPrice: totalAmt,
              totalPrice: totalAmt
            }
          ];

    const cardItems = textItems.map((it) => {
      const warrantyText = formatWarrantyRange(it.warrantyMonths, billDate, it.warrantyExpiry);
      return {
        description: it.productName,
        quantity: it.quantity,
        rate: it.unitPrice,
        warrantyText: warrantyText || undefined,
        subtext:
          textItems.length === 1 && job.imeiOrSerial ? `IMEI/SN: ${job.imeiOrSerial}` : undefined,
        amount: Math.round(it.totalPrice * 100) / 100
      };
    });

    const hasAnyWarranty = cardItems.some((it) => Boolean(it.warrantyText));
    const phoneDisplay = (overrides?.customerPhone ?? job.customerPhone ?? '').trim();
    const paymentLabel = overrides?.paymentMode || job.advanceMode || 'Cash';

    const payload: SaleReceiptTextPayload = {
      id: job.jobToken,
      productName: `${deviceLabel} — ${job.problemDescription || 'Repair Service'}`,
      quantity: 1,
      unitPrice: totalAmt,
      totalPrice: totalAmt,
      paymentMode: paymentLabel,
      paidAmount: paidAmt,
      paidMode: overrides?.paidMode || job.advanceMode || 'Cash',
      balanceDue: balDue,
      customerName: job.customerName || 'Valued Customer',
      customerPhone: phoneDisplay,
      date: billDate,
      notes: overrides?.notes ?? (job.imeiOrSerial ? `IMEI/SN: ${job.imeiOrSerial}` : undefined),
      items: textItems
    };

    const cardData: BrandedReceiptCardData = {
      documentType: 'REPAIR SLIP',
      referenceId: job.jobToken,
      date: billDate,
      customerName: job.customerName || 'Valued Customer',
      customerPhone: phoneDisplay,
      deviceModel: deviceLabel,
      statusLabel: balDue <= 0 ? 'PAID' : paidAmt > 0 ? 'PARTIAL DUE' : 'DUE',
      statusTone: balDue <= 0 ? 'paid' : 'due',
      paymentMode: paymentLabel,
      items: cardItems,
      subtotal: cardItems.reduce((sum, i) => sum + i.amount, 0) || totalAmt,
      totalPayable: totalAmt,
      paidAmount: paidAmt,
      balanceDue: balDue,
      hasWarranty: hasAnyWarranty
    };

    return { payload, cardData };
  };

  const handleOpenDirectWhatsApp = (payload: SaleReceiptTextPayload, rawPhone: string): boolean => {
    const clean10 = cleanIndianTenDigits(rawPhone);
    if (!clean10) {
      return false;
    }
    const activeLang: ReceiptLanguage = (() => {
      try {
        return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
      } catch {
        return 'en';
      }
    })();
    const fullText = buildSaleWhatsAppReceipt(payload, resolvedShop, activeLang);
    const waUrl = `https://wa.me/91${clean10}?text=${encodeURIComponent(fullText)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    return true;
  };

  const handleDownloadJobCardPng = async (cardData: BrandedReceiptCardData, busyId: string) => {
    setIsDownloadingPngId(busyId);
    setPngExportData(cardData);
    try {
      await new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 120)));
      const safeId = cardData.referenceId.replace(/[^a-zA-Z0-9_-]/g, '_');
      await downloadElementAsPng({
        elementId: 'shivaji-repair-export-card',
        fileName: `Shivaji_Mobile_${safeId}.png`,
        pixelRatio: 3,
        backgroundColor: '#F7F5F0'
      });
      showBanner('success', `Bill PNG downloaded for ${cardData.referenceId}.`);
    } catch (err: any) {
      showBanner('error', err?.message || 'Could not download repair bill PNG.');
    } finally {
      setIsDownloadingPngId(null);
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

    const attachedParts = deliverJob.partsUsed || [];
    const partsSummaryStr =
      attachedParts.length > 0
        ? `Parts: ${attachedParts.map((p) => `${p.productName} x${p.quantity}`).join(', ')}`
        : '';

    const noteParts = [
      `Job ${deliverJob.jobToken}`,
      deliverJob.problemDescription.slice(0, 60),
      partsSummaryStr,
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

    // Silent background Google Sheets Daily Sales & Net Profit auto-log
    const repairPartsPurchaseCost = attachedParts.reduce(
      (sum, pt) => sum + (Number(pt.costPrice) || 0) * (Number(pt.quantity) || 1),
      0
    );
    logSaleToGoogleSheet({
      billNo: deliverJob.jobToken,
      dateTime: nowIso,
      customerName: deliverJob.customerName,
      mobileNumber: finalPhone,
      itemsSummary: `${deliverJob.deviceBrand} ${deliverJob.deviceModel} Repair — ${deliverJob.problemDescription}${partsSummaryStr ? ` (${partsSummaryStr})` : ''}`,
      purchaseCost: repairPartsPurchaseCost,
      sellingTotal: finalAmount,
      paymentMode: displayPaymentLabel,
      paidAmount: totalPaidOverall,
      dueAmount: udhaarBaaki
    });

    onUpdateRepairJob(deliverJob.id, {
      status: 'Delivered',
      finalCost: finalAmount,
      customerPhone: finalPhone,
      technicianNotes: deliverNotes.trim(),
      deliveredAt: nowIso,
      billedTransactionId: tx.id
    });

    // Sync linked FRP / Software KYC record status & payment mode on delivery
    if (deliverJob.linkedFrpRecordId && onUpdateFrpRecord) {
      const frpPayMode: FrpRecord['paymentMode'] =
        udhaarBaaki > 0
          ? 'Pending'
          : effectiveTxMode === 'Card'
            ? 'Card'
            : effectiveTxMode === 'UPI' || effectiveTxMode === 'Bank Transfer'
              ? 'UPI'
              : 'Cash';
      onUpdateFrpRecord(deliverJob.linkedFrpRecordId, {
        status: 'Completed',
        charge: finalAmount,
        paymentMode: frpPayMode
      });
    }

    const receiptNoteParts = [
      partsSummaryStr,
      advPaid > 0 ? `Advance Paid: ₹${advPaid.toLocaleString('en-IN')} (${deliverJob.advanceMode || 'Cash'})` : '',
      deliverNotes.trim()
    ].filter(Boolean);
    const receiptNote = receiptNoteParts.join(' • ') || undefined;

    const doneToken = deliverJob.jobToken;
    const { payload: receiptPayload, cardData: receiptCardData } = buildRepairBillBundle(
      {
        ...deliverJob,
        status: 'Delivered',
        finalCost: finalAmount,
        deliveredAt: nowIso
      },
      {
        finalAmount,
        paidAmount: totalPaidOverall,
        balanceDue: udhaarBaaki,
        paymentMode: displayPaymentLabel,
        paidMode: isPartialMode ? deliverPartialMode : effectiveTxMode,
        customerPhone: finalPhone,
        date: formattedDate,
        notes: receiptNote
      }
    );

    setDeliverJob(null);
    setDeliverReceipt(receiptPayload);
    setInlineCardData(receiptCardData);
    setInlinePhone(extractTenDigitPhone(finalPhone) || finalPhone);
    setInlinePhoneError('');
    setPngExportData(receiptCardData);

    showBanner(
      'success',
      udhaarBaaki > 0 && paidNowAtDelivery > 0
        ? `${doneToken} delivered! ₹${paidNowAtDelivery.toLocaleString('en-IN')} Jama (${deliverPartialMode}) & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata Book me add hua.`
        : udhaarBaaki > 0
        ? `${doneToken} delivered & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata Book me add hua.`
        : `${doneToken} marked Delivered & billed ₹${finalAmount.toLocaleString('en-IN')} to POS Ledger.`
    );
    window.setTimeout(() => {
      document.getElementById('repair-inline-receipt-bar')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }, 100);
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

      {/* COMPACT INLINE POST-DELIVERY ACTION BAR (NO MODAL / NO THERMAL POPUP) */}
      {deliverReceipt && inlineCardData && (() => {
        const isDue = (inlineCardData.balanceDue || 0) > 0;
        const isDownloading = isDownloadingPngId === `inline_${deliverReceipt.id}`;
        return (
          <div
            id="repair-inline-receipt-bar"
            className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-emerald-200 dark:border-emerald-500/35 rounded-2xl p-3.5 space-y-2.5 animate-fadeIn"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                  Bill #{deliverReceipt.id} · ₹{Math.round(deliverReceipt.totalPrice).toLocaleString('en-IN')}
                </span>
                <span
                  className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isDue
                      ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400'
                      : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {isDue ? `DUE ₹${Math.round(inlineCardData.balanceDue || 0).toLocaleString('en-IN')}` : 'PAID'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeliverReceipt(null);
                  setInlineCardData(null);
                  setInlinePhone('');
                  setInlinePhoneError('');
                }}
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer shrink-0 whitespace-nowrap"
              >
                Done
              </button>
            </div>

            <div className="space-y-1">
              <div
                className={`flex rounded-xl transition-all ${
                  inlinePhoneError ? 'ring-2 ring-rose-500/40' : ''
                }`}
              >
                <span
                  className={`bg-white dark:bg-[#111827] border border-r-0 rounded-l-xl px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center ${
                    inlinePhoneError
                      ? 'border-rose-500 dark:border-rose-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  +91
                </span>
                <input
                  ref={inlinePhoneInputRef}
                  type="tel"
                  inputMode="numeric"
                  placeholder="Enter 10-digit WhatsApp number"
                  value={inlinePhone}
                  aria-invalid={Boolean(inlinePhoneError)}
                  onChange={(e) => {
                    setInlinePhone(e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 16));
                    if (inlinePhoneError) setInlinePhoneError('');
                  }}
                  className={`w-full bg-white dark:bg-[#111827] border rounded-r-xl px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none font-mono ${
                    inlinePhoneError
                      ? 'border-rose-500 focus:border-rose-500'
                      : 'border-slate-200 dark:border-slate-800 focus:border-emerald-500'
                  }`}
                />
              </div>
              {inlinePhoneError && (
                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 pl-1">
                  {inlinePhoneError}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const ok = handleOpenDirectWhatsApp(deliverReceipt, inlinePhone);
                  if (!ok) {
                    setInlinePhoneError('Enter a 10-digit WhatsApp number to send directly.');
                    inlinePhoneInputRef.current?.focus();
                    showBanner('error', 'Please enter a valid 10-digit WhatsApp number first.');
                  } else {
                    setInlinePhoneError('');
                  }
                }}
                className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all shadow-md shadow-emerald-500/15 cursor-pointer"
              >
                <MessageCircle size={15} className="shrink-0" />
                <span>Send WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDownloadJobCardPng(
                    { ...inlineCardData, customerPhone: inlinePhone || inlineCardData.customerPhone },
                    `inline_${deliverReceipt.id}`
                  )
                }
                disabled={isDownloading}
                title="Download Bill PNG"
                aria-label="Download Bill PNG"
                className="w-10 h-10 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl flex items-center justify-center active:scale-95 transition-all disabled:opacity-50 cursor-pointer shrink-0"
              >
                {isDownloading ? (
                  <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Download size={16} />
                )}
              </button>
            </div>
          </div>
        );
      })()}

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
              ? 'Create your first repair job card to generate a JOB-1001 token, send WhatsApp bills, and download PNG receipts.'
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

                    {/* Attached Stock Parts & Linked FRP KYC Badges */}
                    {((job.partsUsed && job.partsUsed.length > 0) || job.linkedFrpTokenNo) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {job.partsUsed?.map((part) => (
                          <span
                            key={part.productId}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 tabular-nums"
                          >
                            <Package size={10} />
                            <span className="truncate max-w-[160px]">{part.productName}</span>
                            <span className="font-mono font-bold">×{part.quantity}</span>
                            {part.unitPrice > 0 && (
                              <span className="font-mono opacity-80">· ₹{(part.unitPrice * part.quantity).toLocaleString('en-IN')}</span>
                            )}
                          </span>
                        ))}
                        {job.linkedFrpTokenNo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                            <ShieldCheck size={10} />
                            <span>KYC {job.linkedFrpTokenNo}</span>
                          </span>
                        )}
                      </div>
                    )}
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
                        onClick={() => openEditModal(job, true)}
                        title="Add or edit Spare Parts (Folder, Battery, Glass...) from Inventory Stock"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/20 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        <Package size={12} />
                        <span>+ Parts</span>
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

                    {job.status === 'Delivered' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const bundle = buildRepairBillBundle(job);
                            const sent = handleOpenDirectWhatsApp(bundle.payload, job.customerPhone);
                            if (!sent) {
                              setDeliverReceipt(bundle.payload);
                              setInlineCardData(bundle.cardData);
                              setInlinePhone(extractTenDigitPhone(job.customerPhone) || '');
                              setInlinePhoneError('Enter a 10-digit WhatsApp number to send directly.');
                              window.setTimeout(() => {
                                document.getElementById('repair-inline-receipt-bar')?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center'
                                });
                                inlinePhoneInputRef.current?.focus();
                              }, 80);
                            }
                          }}
                          title="Send WhatsApp Repair Bill"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] text-[11px] font-extrabold transition-colors cursor-pointer"
                        >
                          <MessageCircle size={13} className="shrink-0" />
                          <span>Send WhatsApp</span>
                        </button>
                        <button
                          type="button"
                          disabled={isDownloadingPngId === job.id}
                          onClick={() => {
                            const bundle = buildRepairBillBundle(job);
                            handleDownloadJobCardPng(bundle.cardData, job.id);
                          }}
                          title="Download Bill PNG"
                          aria-label="Download Bill PNG"
                          className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isDownloadingPngId === job.id ? (
                            <div className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <Download size={14} />
                          )}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openWhatsAppModal(job)}
                        title="WhatsApp Ready / Status Alert"
                        className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/35 text-emerald-700 dark:text-emerald-400 transition-colors cursor-pointer"
                      >
                        <MessageCircle size={14} />
                      </button>
                    )}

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
                  Auto-generates sequential JOB token with WhatsApp &amp; PNG receipt support.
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
                  {REPAIR_COMMON_FAULTS.map((fault) => {
                    const isFolderChip = fault === 'Folder / Display Change';
                    const isSoftwareChip = fault === 'Software / Hang on Logo';
                    const isActive = problemDescription.toLowerCase().includes(fault.toLowerCase());
                    return (
                      <button
                        key={fault}
                        type="button"
                        onClick={() => appendFaultChip(fault)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                          isActive
                            ? 'theme-accent-btn border-transparent font-bold shadow-xs'
                            : isFolderChip || isSoftwareChip
                              ? 'bg-blue-50/70 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-100/80 dark:bg-[#090D16] hover:bg-blue-100 dark:hover:bg-blue-500/25 border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF]/40 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        + {fault}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  value={problemDescription}
                  onChange={(e) => setProblemDescription(e.target.value)}
                  placeholder="Describe exact customer complaint (e.g. Display broken, touch not working, charging IC issue)..."
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none resize-none"
                />
              </div>

              {/* ================================================================= */}
              {/* SPARE PARTS FROM INVENTORY STOCK (Folder, Battery, Glass, etc.)   */}
              {/* ================================================================= */}
              <div
                ref={partsSectionRef}
                className="rounded-2xl border p-3.5 space-y-3"
                style={{ backgroundColor: 'var(--theme-canvas)', borderColor: 'var(--theme-border)' }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-xl flex items-center justify-center bg-blue-500/15 text-blue-400 border border-blue-500/25">
                      <Package size={14} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>Spare Parts Used (Stock Sync)</span>
                        {selectedParts.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold theme-accent-btn tabular-nums">
                            {selectedParts.reduce((s, p) => s + p.quantity, 0)} pcs · ₹{partsSubtotal.toLocaleString('en-IN')}
                          </span>
                        )}
                      </h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Folder, Battery, Jack ya koi bhi part add karein — Inventory stock se auto-minus hoga (Cancel/Remove par wapas add).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPartsPickerOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer border ${
                      isPartsPickerOpen
                        ? 'theme-accent-btn border-transparent shadow-xs'
                        : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)]'
                    }`}
                  >
                    <Plus size={13} />
                    <span>{isPartsPickerOpen ? 'Hide Stock Picker' : 'Add Part from Stock'}</span>
                    {isPartsPickerOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>

                {/* Selected Parts Attached to This Job */}
                {selectedParts.length > 0 && (
                  <div className="space-y-1.5">
                    {selectedParts.map((part) => (
                      <div
                        key={part.productId}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-xl px-3 py-2 border"
                        style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {part.productName}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            Stock synced · Line total ₹{(part.unitPrice * part.quantity).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-500 font-mono">₹</span>
                            <input
                              type="number"
                              min="0"
                              value={part.unitPrice}
                              onChange={(e) => handleChangePartRate(part.productId, e.target.value)}
                              className="w-16 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono text-slate-900 dark:text-white tabular-nums outline-none"
                              title="Selling rate charged for this part"
                            />
                          </div>
                          <div className="flex items-center gap-1 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-full px-1 py-0.5">
                            <button
                              type="button"
                              onClick={() => handleChangePartQty(part.productId, -1)}
                              className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <Minus size={11} />
                            </button>
                            <span className="text-xs font-mono font-bold px-1.5 tabular-nums text-slate-900 dark:text-white">
                              {part.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleChangePartQty(part.productId, 1)}
                              className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <Plus size={11} />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemovePartFromJob(part.productId)}
                            title="Remove part & restore stock"
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 cursor-pointer transition-colors"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Expandable Live Inventory Picker */}
                {isPartsPickerOpen && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                    {/* Category Filter Pills + Search */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={() => setPartsCategoryFilter('all')}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border cursor-pointer transition-all ${
                          partsCategoryFilter === 'all'
                            ? 'theme-accent-btn border-transparent font-bold'
                            : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
                        }`}
                      >
                        All Stock
                      </button>
                      {categories
                        .filter((c) => c.key !== 'repairing')
                        .map((cat) => (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => setPartsCategoryFilter(cat.key)}
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border cursor-pointer transition-all ${
                              partsCategoryFilter === cat.key
                                ? 'theme-accent-btn border-transparent font-bold'
                                : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
                            }`}
                          >
                            {cat.name}
                          </button>
                        ))}
                    </div>

                    <div className="relative">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={partsSearchQuery}
                        onChange={(e) => setPartsSearchQuery(e.target.value)}
                        placeholder={
                          deviceModel
                            ? `Search Folder / Battery / Universal model (auto-matching ${deviceModel})...`
                            : 'Search Folder, Battery, Jack, Box Code or Compatible Model...'
                        }
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 rounded-full pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
                      />
                      {partsSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setPartsSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    {pickerProducts.length === 0 ? (
                      <p className="text-[11px] text-center py-4 text-slate-500 dark:text-slate-400">
                        No matching products found in Inventory. Add items in Inventory first or clear the search filter.
                      </p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                        {pickerProducts.map(({ product, isModelMatch }) => {
                          const avail = getAvailableStockForProduct(product);
                          const inJob = selectedParts.find((p) => p.productId === product.id);
                          return (
                            <div
                              key={product.id}
                              className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 border transition-colors"
                              style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {product.name}
                                  </span>
                                  {isModelMatch && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                      Matches {deviceModel}
                                    </span>
                                  )}
                                  {product.boxCode && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                      {product.boxCode}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                                  <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                    ₹{(Number(product.recommendedSellPrice) || 0).toLocaleString('en-IN')}
                                  </span>
                                  <span>•</span>
                                  <span className={`font-semibold tabular-nums ${avail <= 0 ? 'text-rose-400' : avail <= 3 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                    Stock: {avail}
                                  </span>
                                  {(product.compatibleModels || (product.compatibility && product.compatibility.length > 0)) && (
                                    <>
                                      <span>•</span>
                                      <span className="truncate max-w-[200px]">
                                        {product.compatibleModels || product.compatibility?.join(', ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={avail <= 0}
                                onClick={() => handleAddPartToJob(product)}
                                className={`px-3 py-1 rounded-full text-[11px] font-bold shrink-0 transition-all cursor-pointer ${
                                  avail <= 0
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                    : 'theme-accent-btn shadow-xs active:scale-95'
                                }`}
                              >
                                {inJob ? `+ Add (${inJob.quantity})` : '+ Add'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ================================================================= */}
              {/* SOFTWARE / FRP POLICE KYC & BILL PHOTO SECTION (Same as FRP Tab)  */}
              {/* ================================================================= */}
              <div
                className="rounded-2xl border p-3.5 space-y-3"
                style={{ backgroundColor: 'var(--theme-canvas)', borderColor: 'var(--theme-border)' }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                      <ShieldCheck size={14} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>Software / FRP Police KYC &amp; Bill Photo</span>
                        {editingJob?.linkedFrpTokenNo && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            Linked: {editingJob.linkedFrpTokenNo}
                          </span>
                        )}
                      </h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        FRP / Lock / Flashing ke liye Bill/ID photo, Aadhaar aur ownership proof yahi save karein — FRP Register me auto-sync hoga.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSoftwareKycEnabled((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer border ${
                      softwareKycEnabled
                        ? 'theme-accent-btn border-transparent shadow-xs'
                        : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]'
                    }`}
                  >
                    <ShieldCheck size={13} />
                    <span>{softwareKycEnabled ? 'KYC Enabled ✓' : 'Enable Software KYC'}</span>
                  </button>
                </div>

                {softwareKycEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    {/* Customer Type + Software Work Type */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Customer Source
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { key: 'direct_customer', label: 'Direct Customer' },
                              { key: 'other_shop', label: 'Shop / Dealer' }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => {
                                setSwCustomerType(opt.key);
                                if (opt.key === 'other_shop') {
                                  setSwBillStatus('shop_dealer_no_id');
                                  setSwIdProofType('No ID (Shop Dealer)');
                                } else if (swIdProofType === 'No ID (Shop Dealer)') {
                                  setSwBillStatus('bill_available');
                                  setSwIdProofType('Aadhaar Card');
                                }
                              }}
                              className={`py-1.5 px-2.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-all ${
                                swCustomerType === opt.key
                                  ? 'theme-accent-btn border-transparent font-bold'
                                  : 'bg-transparent border-[var(--theme-border)] text-[var(--theme-text-muted)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Software / Unlock Work Type
                        </label>
                        <select
                          value={swWorkType}
                          onChange={(e) => setSwWorkType(e.target.value as FrpWorkType)}
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                        >
                          {WORK_TYPES.map((wt) => (
                            <option key={wt} value={wt}>
                              {wt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {swCustomerType === 'other_shop' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Dealer / Shop Name
                          </label>
                          <input
                            type="text"
                            value={swShopName}
                            onChange={(e) => setSwShopName(e.target.value)}
                            placeholder="e.g. Balaji Mobile Care"
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Shopkeeper Mobile
                          </label>
                          <input
                            type="tel"
                            value={swShopkeeperMobile}
                            onChange={(e) => setSwShopkeeperMobile(e.target.value)}
                            placeholder="10-digit mobile"
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {/* Ownership / Bill Proof Status */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Ownership / Bill Proof Status
                      </label>
                      <select
                        value={swBillStatus}
                        onChange={(e) => setSwBillStatus(e.target.value as BillStatus)}
                        className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                      >
                        {BILL_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* ID Proof Type, Number, IMEI 2 & Baseband */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          ID Proof Type
                        </label>
                        <select
                          value={swIdProofType}
                          onChange={(e) => setSwIdProofType(e.target.value as IdProofType)}
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                        >
                          {(swCustomerType === 'other_shop' ? DEALER_ID_PROOF_TYPES : DIRECT_ID_PROOF_TYPES).map((idType) => (
                            <option key={idType} value={idType}>
                              {idType}
                            </option>
                          ))}
                        </select>
                      </div>

                      {swIdProofType !== 'No ID (Shop Dealer)' && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {swIdProofType} No.
                          </label>
                          <input
                            type="text"
                            value={swIdNumber}
                            onChange={(e) => setSwIdNumber(e.target.value)}
                            placeholder={swIdProofType === 'Aadhaar Card' ? '12-digit Aadhaar' : 'ID Number'}
                            className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          IMEI 2 (Optional)
                        </label>
                        <input
                          type="text"
                          value={swImei2}
                          onChange={(e) => setSwImei2(e.target.value)}
                          placeholder="Second IMEI"
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Baseband / Version
                        </label>
                        <input
                          type="text"
                          value={swBasebandVersion}
                          onChange={(e) => setSwBasebandVersion(e.target.value)}
                          placeholder="e.g. Android 14"
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                    </div>

                    {/* Bill / Aadhaar / ID Photo Capture (Same as FRP Register) */}
                    <div
                      className="rounded-xl border p-3 space-y-2.5"
                      style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold text-slate-900 dark:text-white">
                            Bill / Aadhaar / Customer Photo Proof
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            Capture GST Bill, Mobile Box, ya Aadhaar ID directly with camera or upload JPEG (auto-compressed).
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={swCameraInputRef}
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={handleSoftwarePhotoFile}
                            className="hidden"
                          />
                          <input
                            ref={swGalleryInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={handleSoftwarePhotoFile}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={swPhotoProcessing}
                            onClick={() => swCameraInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full theme-accent-btn text-[11px] font-bold cursor-pointer"
                          >
                            <Camera size={13} />
                            <span>{swPhotoProcessing ? 'Processing...' : 'Take Bill / ID Pic'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={swPhotoProcessing}
                            onClick={() => swGalleryInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--theme-border)] text-[11px] font-semibold text-[var(--theme-text)] hover:bg-[var(--theme-card-hover)] cursor-pointer"
                          >
                            <Upload size={13} />
                            <span>Upload</span>
                          </button>
                        </div>
                      </div>

                      {swPhotoError && (
                        <p className="text-[11px] text-rose-400 font-medium">{swPhotoError}</p>
                      )}

                      {swPhotoUrl && (
                        <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800">
                          <img
                            src={getDriveDisplayImageUrl(swPhotoUrl)}
                            onError={(e) => {
                              const fallback = getDriveFallbackImageUrl(swPhotoUrl);
                              if (fallback && e.currentTarget.src !== fallback) {
                                e.currentTarget.src = fallback;
                              }
                            }}
                            alt="Bill or ID Proof"
                            className="w-16 h-16 rounded-lg object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-emerald-500">
                              ✓ Bill / Document Photo Attached
                            </p>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {isRemoteHttpUrl(swPhotoUrl)
                                ? 'Stored in Google Drive · Synced with FRP Google Sheet'
                                : `~${Math.max(1, Math.round((swPhotoUrl.length * 3) / 4 / 1024))} KB JPEG · Uploads to Google Drive & FRP Sheet`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSwPhotoUrl('')}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                            title="Remove photo"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Undertaking Checkbox */}
                    <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={swDeclarationAccepted}
                        onChange={(e) => setSwDeclarationAccepted(e.target.checked)}
                        className="mt-0.5 rounded accent-emerald-500 cursor-pointer"
                      />
                      <span>
                        Customer ownership verified &amp; legal Police KYC undertaking accepted (auto-logged to FRP / Software Register without double billing).
                      </span>
                    </label>
                  </div>
                )}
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
                onClick={() => handleSaveJob()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {editingJob ? 'Update Job Card' : 'Save Job Card'}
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
                {deliverJob.partsUsed && deliverJob.partsUsed.length > 0 && (
                  <div className="pb-1.5 mb-1.5 border-b border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-blue-500">
                      Stock Parts Included (Already Deducted)
                    </div>
                    {deliverJob.partsUsed.map((part) => (
                      <div key={part.productId} className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="truncate pr-2">
                          {part.productName} × {part.quantity}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          ₹{(part.unitPrice * part.quantity).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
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
                        ? 'Job Card se mobile number auto-fill ho gaya hai. Save ke baad inline WhatsApp + PNG row dikhega.'
                        : '10-digit number dalne par inline WhatsApp + PNG bill action bar milega.'}
                    </p>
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
                Confirm Delivery &amp; Post Bill
              </button>
            </div>
          </form>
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

              <div className="space-y-2.5 pt-1">
                <div className="space-y-2">
                  <div className="flex items-stretch gap-2">
                    <button
                      type="button"
                      disabled={isSendingWaImg}
                      onClick={async () => {
                        let targetPhone = waJob.customerPhone;
                        if (!isValidWhatsAppPhone(targetPhone)) {
                          const entered = await promptPhoneNumber({
                            title: 'Enter Customer WhatsApp Number',
                            message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
                            initialValue: targetPhone,
                            confirmLabel: 'Copy Slip & Open WhatsApp'
                          });
                          if (!entered) return;
                          targetPhone = entered;
                        }
                        setIsSendingWaImg(true);
                        setWaImgStatus('');
                        try {
                          const res = await shareElementAsWhatsAppImage({
                            elementId: 'shivaji-receipt-card',
                            fileName: `Repair_Slip_${waJob.jobToken.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`,
                            phone: targetPhone,
                            text: waMessage,
                            title: `Repair Slip — ${waJob.jobToken}`
                          });
                          if (res.method !== 'cancelled') {
                            notify(res.message, 'success');
                            setWaImgStatus(res.message);
                          }
                        } catch (err: any) {
                          showBanner('error', err?.message || 'Could not generate repair slip image.');
                        } finally {
                          setIsSendingWaImg(false);
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20BD5A] text-[#0F1117] font-extrabold text-xs transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <ImageIcon size={14} />
                      <span>{isSendingWaImg ? 'Preparing...' : 'Send on WhatsApp'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSendingWaImg}
                      onClick={async () => {
                        setIsSendingWaImg(true);
                        try {
                          const res = await shareElementViaSystemSheet({
                            elementId: 'shivaji-receipt-card',
                            fileName: `Repair_Slip_${waJob.jobToken.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`,
                            text: waMessage,
                            title: `Repair Slip — ${waJob.jobToken}`
                          });
                          if (res.method !== 'cancelled') {
                            notify(res.message, 'success');
                            setWaImgStatus(res.message);
                          }
                        } catch (err: any) {
                          showBanner('error', err?.message || 'Could not share repair slip file.');
                        } finally {
                          setIsSendingWaImg(false);
                        }
                      }}
                      title="Share File via System Share Sheet"
                      aria-label="Share File"
                      className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Share2 size={14} />
                      <span className="hidden sm:inline">Share File</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      let targetPhone = waJob.customerPhone;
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
                      const url = buildWhatsAppTextUrl(targetPhone, waMessage);
                      openSafeUrl(url);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    <MessageCircle size={14} className="text-[#25D366]" />
                    <span>Send as Text Only</span>
                  </button>
                </div>

                {waImgStatus && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300 text-[11px]">
                    {waImgStatus}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleCopyWaMessage}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    {waCopied ? <Check size={13} className="text-emerald-700 dark:text-emerald-400" /> : <Copy size={13} />}
                    <span>{waCopied ? 'Copied' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWaJob(null);
                      setWaImgStatus('');
                    }}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
          {(() => {
            const totalAmt = Math.max(0, Number(waJob.finalCost || waJob.estimatedCost) || 0);
            const advAmt = Math.max(0, Number(waJob.advancePaid) || 0);
            const balAmt = Math.max(0, totalAmt - advAmt);
            const partsItems = (waJob.partsUsed || []).map((p) => ({
              description: p.productName,
              subtext: p.quantity > 1 ? `${p.quantity} × ₹${p.unitPrice.toLocaleString('en-IN')}` : 'Spare Part',
              amount: Math.round(p.quantity * p.unitPrice * 100) / 100
            }));
            const partsSum = partsItems.reduce((s, p) => s + p.amount, 0);
            const laborAmt = Math.max(0, totalAmt - partsSum);
            const slipItems =
              partsItems.length > 0
                ? [
                    ...partsItems,
                    ...(laborAmt > 0
                      ? [{ description: `Repair / Service (${waJob.problemDescription})`, amount: laborAmt }]
                      : [])
                  ]
                : [
                    {
                      description: waJob.problemDescription || 'Mobile Repair Service',
                      subtext: waJob.imeiOrSerial ? `IMEI/SN: ${waJob.imeiOrSerial}` : undefined,
                      amount: totalAmt
                    }
                  ];

            const slipCardData: BrandedReceiptCardData = {
              documentType: 'REPAIR SLIP',
              referenceId: waJob.jobToken,
              date: waJob.updatedAt || waJob.createdAt,
              customerName: waJob.customerName,
              customerPhone: waJob.customerPhone,
              deviceModel: `${waJob.deviceBrand} ${waJob.deviceModel}`.trim(),
              statusLabel: waJob.status.toUpperCase(),
              statusTone:
                waJob.status === 'Delivered' || waJob.status === 'Ready'
                  ? 'paid'
                  : waJob.status === 'Cancelled'
                    ? 'due'
                    : 'progress',
              paymentMode: waJob.advanceMode || 'Cash',
              items: slipItems,
              subtotal: totalAmt,
              totalPayable: totalAmt,
              paidAmount: waJob.status === 'Delivered' ? totalAmt : advAmt,
              balanceDue: waJob.status === 'Delivered' ? 0 : balAmt,
              warrantyNote: waJob.technicianNotes || (waJob.expectedDeliveryDate ? `Expected Delivery: ${waJob.expectedDeliveryDate}` : undefined)
            };

            return (
              <BrandedReceiptCard
                id="shivaji-receipt-card"
                data={slipCardData}
                shopProfile={shopProfile}
                brandingSettings={brandingSettings}
                offscreen
              />
            );
          })()}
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

      {/* Offscreen BrandedReceiptCard for high-res PNG download on delivered/inline repair bills */}
      {pngExportData && (
        <BrandedReceiptCard
          id="shivaji-repair-export-card"
          data={pngExportData}
          shopProfile={resolvedShop}
          brandingSettings={brandingSettings}
          offscreen
        />
      )}
    </div>
  );
};
