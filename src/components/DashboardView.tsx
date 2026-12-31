import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Product,
  Transaction,
  Category,
  RepairJob,
  RepairJobStatus,
  FrpRecord,
  KhataParty,
  KhataEntry,
  ShopProfile,
  ShopBrandingSettings,
  DEFAULT_SHOP_PROFILE,
  DEFAULT_QUICK_REPAIR_ITEMS,
  MOBILE_BRANDS,
  formatWarrantyDuration,
  formatWarrantyBadge,
  formatWarrantyRange,
  computeWarrantyExpiry,
  extractSerialNumber,
  getWarrantyStatus
} from '../types';
import { CategoryIcon } from './CategoryIcon';
import { CategoryManagerModal } from './CategoryManagerModal';
import { SubTagManagerModal } from './SubTagManagerModal';
import { User } from 'firebase/auth';
import { LocalSnapshot } from '../lib/localDb';
import { escapeHtml } from '../utils/security';
import { printThermalReceipt, printHtmlViaHiddenIframe, ThermalPaperWidth } from '../utils/thermalPrint';
import { generateUpiQrDataUrl } from '../utils/offlineQr';
import { buildSaleWhatsAppReceipt, ReceiptLanguage } from '../utils/whatsappReceipt';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { OcrLensButton } from './OcrLensButton';
import { CategorySalesBreakdown } from './dashboard/CategorySalesBreakdown';
import { ActiveRepairJobsStrip } from './dashboard/ActiveRepairJobsStrip';
import { extractTenDigitPhone } from './DigitalReceiptModal';
import { BrandedReceiptCard } from './BrandedReceiptCard';
import {
  buildWhatsAppTextUrl,
  downloadElementAsPng,
  isValidWhatsAppPhone,
  shareElementAsWhatsAppImage,
  shareElementViaSystemSheet
} from '../utils/shareReceiptImage';
import { useAppDialog, openSafeUrl } from './AppDialogProvider';
import { findMatchingUniversalModel } from '../utils/boxOcr';
import { logSaleToGoogleSheet } from '../services/sheetBackupSync';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { 
  TrendingUp, 
  TrendingDown, 
  AlertTriangle, 
  Search,
  Package, 
  ShoppingBag, 
  IndianRupee, 
  PlusCircle, 
  CheckCircle2, 
  X, 
  ChevronRight, 
  Info,
  Wrench,
  RotateCcw,
  ShieldAlert,
  Printer,
  Copy,
  Share2,
  Download,
  Upload,
  Smartphone,
  Database,
  Save,
  Trash2,
  ChevronLeft,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  HardDrive,
  History,
  ShieldCheck,
  Clock,
  ScanBarcode,
  MessageCircle,
  Image as ImageIcon,
  Layers,
  Tag,
  ExternalLink,
  Settings2,
  Plus
} from 'lucide-react';

interface DashboardViewProps {
  isAdmin?: boolean;
  products: Product[];
  transactions: Transaction[];
  categories: Category[];
  addTransaction: (
    tx: Omit<Transaction, 'id' | 'date'> & {
      date?: string;
      skipProductQuantityUpdate?: boolean;
      folderVariantIndex?: number;
      folderBrandName?: string;
    }
  ) => Transaction | void;
  updateProduct: (id: string, updatedFields: Partial<Product>) => void;
  setActiveTab: (tab: string) => void;
  setSelectedProductForEdit?: (product: Product) => void;
  restoreDatabase: (
    newCategories: Category[] | null,
    newProducts: Product[] | null,
    newTransactions: Transaction[] | null,
    newFrpRecords?: any[] | null,
    newKhataParties?: any[] | null,
    newKhataEntries?: any[] | null,
    newShopExpenses?: any[] | null,
    newGallaClosings?: any[] | null,
    newRepairJobs?: any[] | null,
    newShopProfile?: ShopProfile | null
  ) => void;
  markAsSynced?: () => void;
  // Local Desktop DB Props
  snapshots?: LocalSnapshot[];
  createManualSnapshot?: (label?: string) => Promise<any>;
  restoreFromSnapshot?: (id: string) => Promise<boolean>;
  removeSnapshot?: (id: string) => Promise<boolean>;
  exportLocalBackup?: (storeName?: string) => void;
  exportEncryptedBackup?: (password: string) => Promise<any>;
  restoreEncryptedBackup?: (encryptedData: string, password: string) => Promise<boolean>;
  checkDbIntegrity?: () => Promise<boolean>;
  dbStats?: {
    storageType: string;
    usageEstimateKb?: number;
    productsCount: number;
    transactionsCount: number;
    categoriesCount: number;
    snapshotsCount?: number;
    dbPath?: string;
    databaseSizeKb?: number;
    isIntegrityOk?: boolean;
  };
  // Firebase Props
  user: User | null;
  fbLoading: boolean;
  fbCategories: Category[];
  fbProducts: Product[];
  fbTransactions: Transaction[];
  fbLogin: () => Promise<void>;
  fbLogout: () => Promise<void>;
  pushLocalToCloud: (categories: Category[], products: Product[], transactions: Transaction[]) => Promise<any>;
  selectedMonth?: number;
  setSelectedMonth?: React.Dispatch<React.SetStateAction<number>>;
  selectedYear?: number;
  setSelectedYear?: React.Dispatch<React.SetStateAction<number>>;
  filterMode?: 'monthly' | 'all';
  setFilterMode?: React.Dispatch<React.SetStateAction<'monthly' | 'all'>>;
  activeUserName?: string;
  recordCreditSaleToKhata?: (params: {
    customerName: string;
    customerPhone?: string;
    amount: number;
    description: string;
    referenceTxId?: string;
    recordedBy?: string;
    paidNow?: number;
    paidNowMode?: 'Cash' | 'UPI' | 'Bank Transfer' | 'Card' | 'Adjustment';
  }) => void;
  shopUpiId?: string;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  onUpdateQuickRepairItems?: (items: string[]) => Promise<{ cloudSynced: boolean; errorMessage?: string }>;
  onExportFullBackup?: () => void;
  onImportFullBackup?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  repairJobs?: RepairJob[];
  updateRepairJob?: (id: string, updates: Partial<RepairJob>) => void;
  addFrpRecord?: (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string },
    addToLedger?: boolean
  ) => FrpRecord;
  updateFrpRecord?: (id: string, updates: Partial<FrpRecord>) => void;
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  onAddKhataEntry?: (entry: Omit<KhataEntry, 'id' | 'date'> & { date?: string }) => KhataEntry | null;
  addNewCategory?: (
    name: string,
    icon: string,
    gradientFrom: string,
    gradientTo: string,
    onCloudError?: (errorMessage: string) => void,
    options?: { subTags?: string[]; isServiceOnly?: boolean }
  ) => Promise<{ category: Category; cloudSynced: boolean; queuedOffline: boolean; cloudError?: string } | null>;
  updateCategory?: (
    key: string,
    updatedFields: Partial<Category>,
    onCloudError?: (errorMessage: string) => void
  ) => Promise<{ cloudSynced: boolean; queuedOffline: boolean; cloudError?: string }>;
  deleteCategory?: (key: string, moveTargetKey?: string) => void;
  addCategorySubTag?: (categoryKey: string, tag: string) => Promise<boolean>;
  renameCategorySubTag?: (categoryKey: string, oldTag: string, newTag: string) => Promise<number>;
  deleteCategorySubTag?: (categoryKey: string, tag: string) => Promise<number>;
  onOpenFrpRegister?: (openNewEntryForm?: boolean) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  isAdmin = false,
  products,
  transactions,
  categories,
  addTransaction,
  updateProduct,
  setActiveTab,
  setSelectedProductForEdit,
  restoreDatabase,
  markAsSynced,
  snapshots = [],
  createManualSnapshot,
  restoreFromSnapshot,
  removeSnapshot,
  exportLocalBackup,
  exportEncryptedBackup,
  restoreEncryptedBackup,
  checkDbIntegrity,
  dbStats,
  user,
  fbLoading,
  fbCategories,
  fbProducts,
  fbTransactions,
  fbLogin,
  fbLogout,
  pushLocalToCloud,
  selectedMonth: propSelectedMonth,
  setSelectedMonth: propSetSelectedMonth,
  selectedYear: propSelectedYear,
  setSelectedYear: propSetSelectedYear,
  filterMode: propFilterMode,
  setFilterMode: propSetFilterMode,
  activeUserName,
  recordCreditSaleToKhata,
  shopUpiId,
  shopProfile,
  brandingSettings,
  onUpdateQuickRepairItems,
  onExportFullBackup,
  onImportFullBackup,
  repairJobs = [],
  updateRepairJob,
  addFrpRecord,
  updateFrpRecord,
  khataParties = [],
  khataEntries = [],
  onAddKhataEntry,
  addNewCategory,
  updateCategory,
  deleteCategory,
  addCategorySubTag,
  renameCategorySubTag,
  deleteCategorySubTag,
  onOpenFrpRegister
}) => {
  const { notify, confirmAction, promptPhoneNumber } = useAppDialog();
  const resolvedShop: ShopProfile = useMemo(
    () => ({
      ...DEFAULT_SHOP_PROFILE,
      ...(shopProfile || {}),
      address: (shopProfile?.address || '').trim() || DEFAULT_SHOP_PROFILE.address,
      phone: ((shopProfile?.phone || '').trim() || DEFAULT_SHOP_PROFILE.phone).replace(/8602574148/g, '8602574418'),
      instagramHandle: (shopProfile?.instagramHandle || '').trim() || DEFAULT_SHOP_PROFILE.instagramHandle,
      instagramUrl: (shopProfile?.instagramUrl || '').trim() || DEFAULT_SHOP_PROFILE.instagramUrl,
      upiId: (shopProfile?.upiId || shopUpiId || '').trim()
    }),
    [shopProfile, shopUpiId]
  );
  const canSell = true;
  const [showPosBarcodeScanner, setShowPosBarcodeScanner] = useState<boolean>(false);
  const [kpiPeriod, setKpiPeriod] = useState<'today' | 'monthly' | 'all'>('today');
  const [selectedChartDayIdx, setSelectedChartDayIdx] = useState<number>(6);
  const [receiptLang, setReceiptLang] = useState<ReceiptLanguage>(() => {
    try {
      return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const [isDownloadingReceiptPng, setIsDownloadingReceiptPng] = useState<boolean>(false);

  // Active Repair Jobs Summary for Home (Pending, In Progress, Waiting Parts, Ready)
  const [isRepairStripExpanded, setIsRepairStripExpanded] = useState<boolean>(false);
  const repairStripRef = useRef<HTMLDivElement | null>(null);

  const activeRepairSummary = useMemo(() => {
    const active = repairJobs.filter((j) => j.status !== 'Delivered' && j.status !== 'Cancelled');
    let pending = 0;
    let inProgress = 0;
    let waitingParts = 0;
    let ready = 0;
    for (const j of active) {
      if (j.status === 'Pending') pending++;
      else if (j.status === 'In Progress') inProgress++;
      else if (j.status === 'Waiting Parts') waitingParts++;
      else if (j.status === 'Ready') ready++;
    }
    return { total: active.length, pending, inProgress, waitingParts, ready };
  }, [repairJobs]);

  const handleQuickRepairStatusChange = (id: string, nextStatus: RepairJobStatus) => {
    if (!updateRepairJob) return;
    updateRepairJob(id, { status: nextStatus });
    notify(`Repair job status updated to ${nextStatus}.`, 'success');
  };

  const handleJumpToRepairStrip = () => {
    setIsRepairStripExpanded(true);
    setTimeout(() => {
      repairStripRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };
  const [homeDeliverJob, setHomeDeliverJob] = useState<RepairJob | null>(null);
  const [homeDeliverFinalCost, setHomeDeliverFinalCost] = useState('');
  const [homeDeliverMode, setHomeDeliverMode] = useState<
    'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Partial + Udhaar' | 'Store Credit'
  >('Cash');
  const [homeDeliverPartialPaid, setHomeDeliverPartialPaid] = useState('');
  const [homeDeliverPartialMode, setHomeDeliverPartialMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('Cash');
  const [homeDeliverNotes, setHomeDeliverNotes] = useState('');
  const [homeDeliverSendWhatsApp, setHomeDeliverSendWhatsApp] = useState<boolean>(false);
  const [homeDeliverPhone, setHomeDeliverPhone] = useState<string>('');
  const [homeDeliverPrint, setHomeDeliverPrint] = useState(false);
  const [homeDeliverPaperWidth, setHomeDeliverPaperWidth] = useState<ThermalPaperWidth>('58mm');

  const openHomeDeliverModal = (job: RepairJob) => {
    setHomeDeliverJob(job);
    const defaultBill = job.finalCost > 0 ? job.finalCost : job.estimatedCost;
    setHomeDeliverFinalCost(String(defaultBill || ''));
    setHomeDeliverMode('Cash');
    setHomeDeliverPartialPaid('');
    setHomeDeliverPartialMode('Cash');
    setHomeDeliverNotes(job.technicianNotes || '');
    const savedPhone = extractTenDigitPhone(job.customerPhone);
    setHomeDeliverPhone(savedPhone);
    setHomeDeliverSendWhatsApp(Boolean(savedPhone));
    setHomeDeliverPrint(!savedPhone);
    setHomeDeliverPaperWidth('58mm');
  };

  const handleConfirmHomeRepairBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!homeDeliverJob) return;

    const cleanPhone = homeDeliverPhone.replace(/\D/g, '').slice(0, 12);
    if (homeDeliverSendWhatsApp && cleanPhone.length < 10) {
      notify('WhatsApp receipt ke liye 10-digit customer mobile number dalein.', 'warning');
      return;
    }

    const finalPhone = cleanPhone || homeDeliverJob.customerPhone || '';
    const finalAmount = Math.max(0, Number(homeDeliverFinalCost) || 0);
    const advPaid = Math.max(0, Number(homeDeliverJob.advancePaid) || 0);
    const netDueAtDelivery = Math.max(0, finalAmount - advPaid);
    const now = new Date();
    const nowIso = now.toISOString();
    const formattedDate = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    const isPartialMode = homeDeliverMode === 'Partial + Udhaar';
    const isFullCreditMode = homeDeliverMode === 'Store Credit';
    const paidNowAtDelivery = isPartialMode
      ? Math.min(netDueAtDelivery, Math.max(0, Number(homeDeliverPartialPaid) || 0))
      : isFullCreditMode
      ? 0
      : netDueAtDelivery;
    const udhaarBaaki = Math.max(0, Math.round((netDueAtDelivery - paidNowAtDelivery) * 100) / 100);
    const totalPaidOverall = Math.min(finalAmount, advPaid + paidNowAtDelivery);

    const effectiveTxMode =
      udhaarBaaki > 0
        ? 'Store Credit'
        : isPartialMode
        ? homeDeliverPartialMode
        : homeDeliverMode;

    const displayPaymentLabel =
      udhaarBaaki > 0 && totalPaidOverall > 0
        ? `Partial (${isPartialMode ? homeDeliverPartialMode : homeDeliverJob.advanceMode || 'Cash'} + Udhaar)`
        : effectiveTxMode;

    const noteParts = [
      `Job ${homeDeliverJob.jobToken}`,
      homeDeliverJob.problemDescription.slice(0, 60),
      advPaid > 0 ? `Advance ₹${advPaid} (${homeDeliverJob.advanceMode || 'Cash'})` : '',
      udhaarBaaki > 0 && paidNowAtDelivery > 0
        ? `Jama ₹${paidNowAtDelivery} (${homeDeliverPartialMode}) | Udhaar Baaki ₹${udhaarBaaki}`
        : udhaarBaaki > 0
        ? `Udhaar Baaki ₹${udhaarBaaki}`
        : '',
      homeDeliverNotes.trim()
    ].filter(Boolean);

    const createdTx = addTransaction({
      type: 'sale',
      productId: 'repair_service',
      productName: `${homeDeliverJob.jobToken} · ${homeDeliverJob.deviceBrand} ${homeDeliverJob.deviceModel} Repair`,
      categoryKey: 'repairing',
      quantity: 1,
      unitPrice: finalAmount,
      date: nowIso,
      paymentMode: effectiveTxMode,
      customerName: homeDeliverJob.customerName,
      customerPhone: finalPhone,
      notes: noteParts.join(' | ').slice(0, 480),
      skipProductQuantityUpdate: true
    });

    if (udhaarBaaki > 0 && netDueAtDelivery > 0 && recordCreditSaleToKhata) {
      recordCreditSaleToKhata({
        customerName: homeDeliverJob.customerName,
        customerPhone: finalPhone,
        amount: netDueAtDelivery,
        paidNow: paidNowAtDelivery,
        paidNowMode: homeDeliverPartialMode,
        description: `Repair ${homeDeliverJob.jobToken}: ${homeDeliverJob.deviceBrand} ${homeDeliverJob.deviceModel}`,
        referenceTxId: createdTx ? createdTx.id : homeDeliverJob.jobToken,
        recordedBy: activeUserName || 'Counter'
      });
    }

    // Silent background Google Sheets Daily Sales & Net Profit auto-log
    const homeRepairPartsCost = (homeDeliverJob.partsUsed || []).reduce(
      (sum, pt) => sum + (Number(pt.costPrice) || 0) * (Number(pt.quantity) || 1),
      0
    );
    logSaleToGoogleSheet({
      billNo: homeDeliverJob.jobToken,
      dateTime: nowIso,
      customerName: homeDeliverJob.customerName,
      mobileNumber: finalPhone,
      itemsSummary: `${homeDeliverJob.deviceBrand} ${homeDeliverJob.deviceModel} Repair — ${homeDeliverJob.problemDescription}`,
      purchaseCost: homeRepairPartsCost,
      sellingTotal: finalAmount,
      paymentMode: displayPaymentLabel,
      paidAmount: totalPaidOverall,
      dueAmount: udhaarBaaki
    });

    if (updateRepairJob) {
      updateRepairJob(homeDeliverJob.id, {
        status: 'Delivered',
        finalCost: finalAmount,
        customerPhone: finalPhone,
        technicianNotes: homeDeliverNotes.trim(),
        deliveredAt: nowIso,
        billedTransactionId: createdTx ? createdTx.id : ''
      });
    }

    const serviceTitle = `${homeDeliverJob.deviceBrand} ${homeDeliverJob.deviceModel} — ${homeDeliverJob.problemDescription}`;
    const receiptNoteParts = [
      advPaid > 0 ? `Advance Paid: ₹${advPaid.toLocaleString('en-IN')} (${homeDeliverJob.advanceMode || 'Cash'})` : '',
      homeDeliverNotes.trim()
    ].filter(Boolean);
    const receiptNote = receiptNoteParts.join(' • ') || undefined;

    if (homeDeliverPrint) {
      printThermalReceipt(
        {
          invoiceId: homeDeliverJob.jobToken,
          date: nowIso,
          customerName: homeDeliverJob.customerName,
          customerPhone: finalPhone,
          paymentMode: displayPaymentLabel,
          notes: receiptNote,
          totalAmount: finalAmount,
          paidAmount: totalPaidOverall,
          paidMode: isPartialMode ? homeDeliverPartialMode : effectiveTxMode,
          balanceDue: udhaarBaaki,
          items: [
            {
              name: serviceTitle,
              quantity: 1,
              unitPrice: finalAmount
            }
          ]
        },
        homeDeliverPaperWidth,
        resolvedShop.upiId || shopUpiId,
        resolvedShop
      );
    }

    const doneToken = homeDeliverJob.jobToken;
    const repairReceipt = {
      id: homeDeliverJob.jobToken,
      productName: serviceTitle,
      quantity: 1,
      unitPrice: finalAmount,
      totalPrice: finalAmount,
      paymentMode: displayPaymentLabel,
      paidAmount: totalPaidOverall,
      paidMode: isPartialMode ? homeDeliverPartialMode : effectiveTxMode,
      balanceDue: udhaarBaaki,
      customerName: homeDeliverJob.customerName || 'Valued Customer',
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

    setHomeDeliverJob(null);

    setReceiptDetails(repairReceipt);
    setModalPhone(finalPhone.replace(/\D/g, '').slice(-10));
    setCustomReceiptText(buildSaleWhatsAppReceipt(repairReceipt, resolvedShop, receiptLang));
    setSaleSuccessMessage(
      udhaarBaaki > 0 && paidNowAtDelivery > 0
        ? `${doneToken} billed! ₹${paidNowAtDelivery.toLocaleString('en-IN')} Jama (${homeDeliverPartialMode}) & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata me add ho gaya.`
        : udhaarBaaki > 0
        ? `${doneToken} delivered & ₹${udhaarBaaki.toLocaleString('en-IN')} Udhaar Khata Book me add ho gaya.`
        : `${doneToken} delivered & ₹${finalAmount.toLocaleString('en-IN')} bill POS Ledger me post ho gaya!`
    );
    window.setTimeout(() => setSaleSuccessMessage(''), 4500);
    if (homeDeliverSendWhatsApp) {
      window.setTimeout(() => {
        document.getElementById('pos-inline-receipt-bar')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
  };

  // --- STATE FOR QUICK SALES TERMINAL ---
  const [activeCategoryKey, setActiveCategoryKey] = useState<string>(categories[0]?.key || '');
  const [selectedPosSubTag, setSelectedPosSubTag] = useState<string>('all');
  const [repairPosMode, setRepairPosMode] = useState<'service' | 'parts'>('service');
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState<boolean>(false);
  const [subTagManagerCatKey, setSubTagManagerCatKey] = useState<string | null>(null);

  // Sync activeCategoryKey when categories list loads or changes asynchronously
  useEffect(() => {
    if (categories && categories.length > 0) {
      const isCurrentKeyValid = categories.some(cat => cat.key === activeCategoryKey);
      if (!activeCategoryKey || !isCurrentKeyValid) {
        setActiveCategoryKey(categories[0].key);
      }
    }
  }, [categories, activeCategoryKey]);

  useEffect(() => {
    setSelectedPosSubTag('all');
  }, [activeCategoryKey]);

  const [selectedBrand, setSelectedBrand] = useState<string>('');
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [saleQty, setSaleQty] = useState<number>(1);
  const [salePriceInput, setSalePriceInput] = useState<string>('');
  const [saleNotes, setSaleNotes] = useState<string>('');
  const [saleSerialNumber, setSaleSerialNumber] = useState<string>('');
  const [saleSuccessMessage, setSaleSuccessMessage] = useState<string>('');
  
  // --- CLOUD SYNC LOGIC ---
  const isCloudDifferent = user && !fbLoading && (
    (fbProducts.length > 0 && fbProducts.length !== products.length) || 
    (fbCategories.length > 0 && fbCategories.length !== categories.length)
  );
  
  const cloudCount = fbProducts.length;
  const localCount = products.length;
  // --- STATE FOR CART / BASKET SYSTEM ---
  const [cart, setCart] = useState<{
    id: string;
    productId: string;
    productName: string;
    categoryKey: string;
    quantity: number;
    unitPrice: number;
    purchaseCost: number;
    warrantyMonths?: number;
    serialNumber?: string;
    isRepair: boolean;
    frpRecordId?: string;
    frpTokenNo?: string;
    folderVariantIndex?: number;
    folderBrandName?: string;
    dealerPartyId?: string;
    dealerPartyName?: string;
    isStockItem: boolean;
  }[]>([]);

  const [paymentMode, setPaymentMode] = useState<string>('Cash');
  const [partialPaidInput, setPartialPaidInput] = useState<string>('');
  const [partialPaidMode, setPartialPaidMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('Cash');
  const [sendWhatsApp, setSendWhatsApp] = useState<boolean>(false);
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [receiptDetails, setReceiptDetails] = useState<{
    id: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    paymentMode: string;
    paidAmount?: number;
    paidMode?: string;
    balanceDue?: number;
    customerName: string;
    customerPhone: string;
    date: string;
    notes?: string;
    items?: {
      productName: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      warrantyMonths?: number;
      warrantyExpiry?: string;
      serialNumber?: string;
    }[];
    warrantyExpiry?: string;
    warrantyMonths?: number;
  } | null>(null);
  const [receiptQrDataUrl, setReceiptQrDataUrl] = useState<string>('');
  const [customReceiptText, setCustomReceiptText] = useState<string>('');
  const [repairWork, setRepairWork] = useState<string>('');
  const [isManagingQuickItems, setIsManagingQuickItems] = useState<boolean>(false);
  const [newQuickItemName, setNewQuickItemName] = useState<string>('');
  const [savingQuickItems, setSavingQuickItems] = useState<boolean>(false);
  const [fallbackQuickItems, setFallbackQuickItems] = useState<string[] | undefined>(() => {
    try {
      const raw = window.localStorage?.getItem('shivaji_quick_repair_items');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        }
      }
    } catch {}
    return undefined;
  });

  const activeQuickRepairItems = useMemo<string[]>(() => {
    if (Array.isArray(brandingSettings?.quickRepairItems)) {
      return brandingSettings.quickRepairItems;
    }
    if (fallbackQuickItems !== undefined) return fallbackQuickItems;
    return DEFAULT_QUICK_REPAIR_ITEMS;
  }, [brandingSettings?.quickRepairItems, fallbackQuickItems]);

  const isDefaultQuickList = useMemo(() => {
    if (activeQuickRepairItems.length !== DEFAULT_QUICK_REPAIR_ITEMS.length) return false;
    return activeQuickRepairItems.every((item, idx) => item === DEFAULT_QUICK_REPAIR_ITEMS[idx]);
  }, [activeQuickRepairItems]);

  const persistQuickRepairItems = async (nextItems: string[], successMsg: string) => {
    setSavingQuickItems(true);
    try {
      if (onUpdateQuickRepairItems) {
        const res = await onUpdateQuickRepairItems(nextItems);
        if (res.errorMessage) {
          notify(res.errorMessage, 'warning');
        } else {
          notify(
            res.cloudSynced ? `${successMsg} (Synced)` : successMsg,
            'success'
          );
        }
      } else {
        setFallbackQuickItems(nextItems);
        try {
          window.localStorage?.setItem('shivaji_quick_repair_items', JSON.stringify(nextItems));
        } catch {}
        notify(successMsg, 'success');
      }
    } finally {
      setSavingQuickItems(false);
    }
  };

  const handleAddQuickRepairItem = async () => {
    const trimmed = newQuickItemName.trim().slice(0, 60);
    if (!trimmed) {
      notify('Enter a quick repair item name first.', 'warning');
      return;
    }
    if (activeQuickRepairItems.length >= 40) {
      notify('Maximum 40 quick repair items allowed.', 'warning');
      return;
    }
    if (activeQuickRepairItems.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      notify(`"${trimmed}" is already in Quick Items.`, 'warning');
      return;
    }
    setNewQuickItemName('');
    await persistQuickRepairItems([...activeQuickRepairItems, trimmed], `Added "${trimmed}"`);
  };

  const handleDeleteQuickRepairItem = async (itemToRemove: string) => {
    const next = activeQuickRepairItems.filter((item) => item !== itemToRemove);
    await persistQuickRepairItems(next, `Removed "${itemToRemove}"`);
  };

  const handleResetQuickRepairItems = async () => {
    await persistQuickRepairItems([...DEFAULT_QUICK_REPAIR_ITEMS], 'Restored default Quick Items');
  };
  const [oneOffCostInput, setOneOffCostInput] = useState<string>('');
  const [oneOffDealerId, setOneOffDealerId] = useState<string>('');
  const [folderOneOffMode, setFolderOneOffMode] = useState<boolean>(false);
  const [folderOneOffName, setFolderOneOffName] = useState<string>('');

  const denaHaiDealers = useMemo(
    () => khataParties.filter((p) => p.partyType === 'dealer' || p.partyType === 'shopkeeper'),
    [khataParties]
  );

  // Generate UPI QR code 100% offline whenever digital receipt opens
  useEffect(() => {
    let active = true;
    const activeUpi = (resolvedShop.upiId || shopUpiId || '').trim();
    if (!receiptDetails || !activeUpi) {
      setReceiptQrDataUrl('');
      return;
    }
    const payableAmount =
      typeof receiptDetails.balanceDue === 'number' && receiptDetails.balanceDue > 0
        ? receiptDetails.balanceDue
        : receiptDetails.totalPrice;
    generateUpiQrDataUrl(activeUpi, resolvedShop.shopName, payableAmount, 150).then((url) => {
      if (active) setReceiptQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [receiptDetails, resolvedShop.upiId, resolvedShop.shopName, shopUpiId]);

  const addToCart = () => {
    const salePrice = parseFloat(salePriceInput) || 0;
    if (isRepairingCategory && repairPosMode === 'service') {
      if (!repairWork.trim()) {
        notify("Please enter an Item Name (e.g. Charging PCB, Middle, Labour Charge).", 'warning');
        return;
      }
      if (salePrice <= 0) {
        notify("Please enter a valid Sale Price (₹).", 'warning');
        return;
      }

      const parsedCost = Math.max(0, parseFloat(oneOffCostInput) || 0);
      const matchedDealer = oneOffDealerId
        ? denaHaiDealers.find((d) => d.id === oneOffDealerId)
        : undefined;

      const cartItemId = `repair_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setCart((prev) => [
        ...prev,
        {
          id: cartItemId,
          productId: 'repair_service',
          productName: repairWork.trim(),
          categoryKey: activeCategoryKey,
          quantity: 1,
          unitPrice: salePrice,
          purchaseCost: parsedCost,
          isRepair: true,
          isStockItem: false,
          dealerPartyId: matchedDealer && parsedCost > 0 ? matchedDealer.id : undefined,
          dealerPartyName: matchedDealer && parsedCost > 0 ? matchedDealer.name : undefined
        }
      ]);

      // Clear manual item inputs so user can immediately add the next item into the same cart
      setRepairWork('');
      setSalePriceInput('');
      setOneOffCostInput('');
      setOneOffDealerId('');
      notify(`Added "${repairWork.trim()}" (₹${salePrice.toLocaleString('en-IN')}) to bill.`, 'success');
    } else {
      if (!selectedProduct) {
        notify("Please select a product first.", 'warning');
        return;
      }
      if (isBelowFloor) {
        notify(`Price cannot be below secure floor of ₹${priceFloor}`, 'warning');
        return;
      }
      if (isOutOfStock) {
        notify(`Stock deficit: Only ${selectedProduct.quantity} units are in stock`, 'warning');
        return;
      }
      if (isInvalidQty) {
        notify("Quantity must be greater than 0", 'warning');
        return;
      }

      const cleanSerial =
        selectedProduct.warrantyMonths && selectedProduct.warrantyMonths > 0
          ? saleSerialNumber.trim()
          : '';
      const existingIdx = cart.findIndex(
        (item) =>
          item.productId === selectedProduct.id &&
          item.unitPrice === salePrice &&
          (item.serialNumber || '') === cleanSerial
      );
      if (existingIdx !== -1 && !cleanSerial) {
        const newCart = [...cart];
        const newQty = newCart[existingIdx].quantity + saleQty;
        if (newQty > selectedProduct.quantity) {
          notify(`Stock deficit: Cannot add more than ${selectedProduct.quantity} units to cart.`, 'warning');
          return;
        }
        newCart[existingIdx].quantity = newQty;
        setCart(newCart);
      } else {
        const cartItemId = `prod_${Date.now()}`;
        setCart((prev) => [
          ...prev,
          {
            id: cartItemId,
            productId: selectedProduct.id,
            productName: selectedProduct.name,
            categoryKey: activeCategoryKey,
            quantity: saleQty,
            unitPrice: salePrice,
            purchaseCost: selectedProduct.purchaseCost,
            warrantyMonths: selectedProduct.warrantyMonths,
            serialNumber: cleanSerial || undefined,
            isRepair: false,
            isStockItem: true
          }
        ]);
      }

      // Reset product-specific selection inputs
      setSelectedProductId('');
      setSalePriceInput('');
      setSaleQty(1);
      setSaleSerialNumber('');
    }
  };

  const addOneOffFolderToCart = () => {
    const cleanName = folderOneOffName.trim();
    const salePrice = parseFloat(salePriceInput) || 0;
    if (!cleanName) {
      notify('Please enter folder / model name (e.g. Vivo Y20 Folder).', 'warning');
      return;
    }
    if (salePrice <= 0) {
      notify('Please enter a valid selling price (₹).', 'warning');
      return;
    }
    const parsedCost = Math.max(0, parseFloat(oneOffCostInput) || 0);
    const matchedDealer = oneOffDealerId
      ? denaHaiDealers.find((d) => d.id === oneOffDealerId)
      : undefined;

    setCart((prev) => [
      ...prev,
      {
        id: `oneoff_folder_${Date.now()}`,
        productId: 'one_off_folder',
        productName: cleanName.toLowerCase().includes('folder') ? cleanName : `${cleanName} Folder`,
        categoryKey: activeCategoryKey || 'folder',
        quantity: 1,
        unitPrice: salePrice,
        purchaseCost: parsedCost,
        isRepair: true,
        isStockItem: false,
        dealerPartyId: matchedDealer && parsedCost > 0 ? matchedDealer.id : undefined,
        dealerPartyName: matchedDealer && parsedCost > 0 ? matchedDealer.name : undefined
      }
    ]);

    setFolderOneOffName('');
    setSalePriceInput('');
    setOneOffCostInput('');
    setOneOffDealerId('');
    window.setTimeout(() => {
      document.getElementById('pos-final-bill-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const getFolderModelLabel = (p: Product): string => {
    const primary = (p.primaryModel || '').trim();
    const brand = (p.brand || '').trim();
    if (primary) {
      if (brand && !primary.toLowerCase().includes(brand.toLowerCase())) {
        return `${brand} ${primary}`;
      }
      return primary;
    }
    return p.name.replace(/\s+(folder|combo)$/i, '').trim() || p.name;
  };

  const handleQuickAddFolderBrand = (product: Product, variantIdx: number) => {
    if (!canSell) {
      notify('Permission denied for billing.', 'warning');
      return;
    }
    const variant = product.variants?.[variantIdx];
    if (!variant) return;

    const brandName = (variant.quality || 'Standard').trim();
    const availableStock = Math.max(0, Number(variant.stock) || 0);
    const inCartQty = cart
      .filter((c) => c.productId === product.id && c.folderVariantIndex === variantIdx)
      .reduce((sum, c) => sum + c.quantity, 0);

    if (inCartQty + 1 > availableStock) {
      return;
    }

    const sellPrice = Math.max(0, Number(variant.sellingPrice) || 0);
    const costPrice = Math.max(0, Number(variant.costPrice) || 0);
    const displayName = `${getFolderModelLabel(product)} (${brandName} Folder)`;

    const cleanSerial =
      product.warrantyMonths && product.warrantyMonths > 0
        ? saleSerialNumber.trim()
        : '';

    setCart((prev) => {
      const existingIdx = !cleanSerial
        ? prev.findIndex(
            (item) =>
              item.productId === product.id &&
              item.folderVariantIndex === variantIdx &&
              item.unitPrice === sellPrice &&
              !item.serialNumber
          )
        : -1;
      if (existingIdx !== -1) {
        return prev.map((item, idx) =>
          idx === existingIdx ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prev,
        {
          id: `folder_${product.id}_${variantIdx}_${Date.now()}`,
          productId: product.id,
          productName: displayName,
          categoryKey: product.categoryKey || 'folder',
          quantity: 1,
          unitPrice: sellPrice,
          purchaseCost: costPrice,
          warrantyMonths: product.warrantyMonths,
          serialNumber: cleanSerial || undefined,
          isRepair: false,
          isStockItem: true,
          folderVariantIndex: variantIdx,
          folderBrandName: brandName
        }
      ];
    });
    if (cleanSerial) setSaleSerialNumber('');

    window.setTimeout(() => {
      document.getElementById('pos-final-bill-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const removeFromCart = (itemId: string) => {
    setCart((prev) => prev.filter(item => item.id !== itemId));
  };

  const clearCart = () => {
    setCart([]);
  };

  // --- WARRANTY CLAIM STATE ---
  const [isWarrantyTerminalOpen, setIsWarrantyTerminalOpen] = useState<boolean>(false);
  const [claimProductId, setClaimProductId] = useState<string>('');
  const [claimCustomerSearch, setClaimCustomerSearch] = useState<string>('');
  const [claimNotes, setClaimNotes] = useState<string>('Defective replacement');
  const [claimNewSerial, setClaimNewSerial] = useState<string>('');
  const [claimSuccessMessage, setClaimSuccessMessage] = useState<string>('');
  const [showClaimReceiptModal, setShowClaimReceiptModal] = useState<boolean>(false);
  const [claimReceiptText, setClaimReceiptText] = useState<string>('');
  const [claimReceiptDetails, setClaimReceiptDetails] = useState<{
    customerName: string;
    customerPhone: string;
    date: string;
    productName: string;
    reason: string;
    productId: string;
  } | null>(null);

  // --- MODAL SPECIFIC EDITABLE PHONE STATE & PRESETS ---
  const [modalPhone, setModalPhone] = useState<string>('');
  const [inlinePhoneError, setInlinePhoneError] = useState<string>('');
  const inlinePhoneInputRef = useRef<HTMLInputElement | null>(null);
  const [showAdvancedText, setShowAdvancedText] = useState<boolean>(false);

  useModalBackHandler(
    showClaimReceiptModal && Boolean(claimReceiptDetails),
    () => {
      setShowClaimReceiptModal(false);
      setClaimReceiptText('');
      setClaimReceiptDetails(null);
    },
    'warranty-claim-receipt'
  );
  useModalBackHandler(Boolean(homeDeliverJob), () => setHomeDeliverJob(null), 'home-deliver-repair');

  useEffect(() => {
    if (receiptDetails) {
      setModalPhone(receiptDetails.customerPhone || '');
      setInlinePhoneError('');
    }
  }, [receiptDetails]);

  useEffect(() => {
    if (claimReceiptDetails) {
      setModalPhone(claimReceiptDetails.customerPhone || '');
    }
  }, [claimReceiptDetails]);

  // --- MOBILE APK & BACKUP STATE & LOGIC ---
  const [isBackupPanelOpen, setIsBackupPanelOpen] = useState<boolean>(false);
  const [backupSuccessMessage, setBackupSuccessMessage] = useState<string>('');
  
  // --- MONTH/YEAR FILTER STATE FOR FINANCIALS ---
  const [internalMonth, setInternalMonth] = useState<number>(new Date().getMonth());
  const [internalYear, setInternalYear] = useState<number>(new Date().getFullYear());
  const [internalFilterMode, setInternalFilterMode] = useState<'monthly' | 'all'>('monthly');

  const selectedMonth = propSelectedMonth !== undefined ? propSelectedMonth : internalMonth;
  const setSelectedMonth = propSetSelectedMonth || setInternalMonth;
  const selectedYear = propSelectedYear !== undefined ? propSelectedYear : internalYear;
  const setSelectedYear = propSetSelectedYear || setInternalYear;
  const filterMode = propFilterMode !== undefined ? propFilterMode : internalFilterMode;
  const setFilterMode = propSetFilterMode || setInternalFilterMode;

  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear(prev => prev - 1);
    } else {
      setSelectedMonth(prev => prev - 1);
    }
    setFilterMode('monthly');
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear(prev => prev + 1);
    } else {
      setSelectedMonth(prev => prev + 1);
    }
    setFilterMode('monthly');
  };

  const handlePrevYear = () => {
    setSelectedYear(prev => prev - 1);
    setFilterMode('monthly');
  };

  const handleNextYear = () => {
    setSelectedYear(prev => prev + 1);
    setFilterMode('monthly');
  };

  const handleExportBackup = () => {
    if (onExportFullBackup) {
      onExportFullBackup();
      setBackupSuccessMessage("✅ Complete database JSON backup downloaded!");
      setTimeout(() => setBackupSuccessMessage(''), 4000);
      return;
    }
    try {
      const backupData = {
        app: "AccessoryPro",
        version: "2.8.0",
        timestamp: new Date().toISOString(),
        categories,
        products,
        transactions,
        repairJobs,
        shopProfile: resolvedShop
      };
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(backupData, null, 2)
      )}`;
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", jsonString);
      downloadAnchor.setAttribute("download", `Shivaji_Stock_Backup_${new Date().toISOString().slice(0,10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      
      setBackupSuccessMessage("✅ Database JSON backup downloaded!");
      setTimeout(() => setBackupSuccessMessage(''), 4000);
    } catch {
      notify("Backup export failed.", 'error');
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (onImportFullBackup) {
      onImportFullBackup(e);
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const fileContent = event.target?.result as string;
        const backup = JSON.parse(fileContent);
        
        if (backup && (backup.products || backup.transactions || backup.categories || backup.frpRecords || backup.khataParties || backup.repairJobs)) {
          restoreDatabase(
            backup.categories || [],
            backup.products || [],
            backup.transactions || [],
            backup.frpRecords || [],
            backup.khataParties || [],
            backup.khataEntries || [],
            backup.shopExpenses || [],
            backup.gallaClosings || [],
            backup.repairJobs || [],
            backup.shopProfile || null
          );
          setBackupSuccessMessage("🎉 Database restored successfully from JSON backup!");
          setTimeout(() => setBackupSuccessMessage(''), 5000);
        } else {
          notify("Invalid backup file format! (यह सही बैकअप फाइल नहीं है)", 'error');
        }
      } catch {
        notify("Failed to parse backup file! Check if the JSON is valid.", 'error');
      }
    };
    reader.readAsText(file);
  };

  // --- PREMIUM IMAGE COPY AND WHATSAPP REDIRECTS ---
  const [isCopyingImage, setIsCopyingImage] = useState<boolean>(false);
  const [copySuccessNotification, setCopySuccessNotification] = useState<string>('');

  const formatWhatsAppPhone = (phone: string): string => {
    const clean = phone.replace(/\D/g, '');
    if (!clean) return '';
    
    // If user typed 10 digits
    if (clean.length === 10) {
      return `91${clean}`;
    }
    // If user typed 11 digits starting with 0
    if (clean.length === 11 && clean.startsWith('0')) {
      return `91${clean.slice(1)}`;
    }
    // If user typed 12 digits starting with 91
    if (clean.length === 12 && clean.startsWith('91')) {
      return clean;
    }
    // If it is already longer than 10 digits and starts with 91, return as is
    if (clean.length > 10 && clean.startsWith('91')) {
      return clean;
    }
    // Fallback: if it's longer than 10 digits but doesn't start with 91 (e.g. international or typed without country prefix but with leading digits)
    return clean;
  };

  const handleCopyReceiptAndWhatsApp = async (
    elementId: string,
    phone: string,
    text: string = '',
    filePrefix: string = 'Shivaji_Mobile_Receipt'
  ) => {
    let targetPhone = phone;
    if (!isValidWhatsAppPhone(targetPhone)) {
      const entered = await promptPhoneNumber({
        title: 'Enter Customer WhatsApp Number',
        message: 'Enter a valid 10-digit customer mobile number to open their WhatsApp chat directly.',
        initialValue: phone,
        confirmLabel: 'Copy Bill & Open WhatsApp'
      });
      if (!entered) return;
      targetPhone = entered;
      setModalPhone(entered);
    }

    setIsCopyingImage(true);
    setCopySuccessNotification('');

    try {
      const result = await shareElementAsWhatsAppImage({
        elementId,
        fileName: `${filePrefix}_${Date.now()}.png`,
        phone: targetPhone,
        text,
        title: `${resolvedShop.shopName} — Digital Receipt`
      });
      if (result.method !== 'cancelled') {
        notify(result.message, 'success');
        setCopySuccessNotification(result.message);
      }
    } catch (err: any) {
      console.error('Receipt PNG rendering failed:', err);
      notify(err?.message || 'Image rendering failed. Try Send as Text or Print.', 'error');
    } finally {
      setIsCopyingImage(false);
    }
  };

  const handleSystemShareReceipt = async (
    elementId: string,
    text: string = '',
    filePrefix: string = 'Shivaji_Mobile_Receipt'
  ) => {
    setIsCopyingImage(true);
    try {
      const result = await shareElementViaSystemSheet({
        elementId,
        fileName: `${filePrefix}_${Date.now()}.png`,
        text,
        title: `${resolvedShop.shopName} — Digital Receipt`
      });
      if (result.method !== 'cancelled') {
        notify(result.message, 'success');
        setCopySuccessNotification(result.message);
      }
    } catch (err: any) {
      console.error('System file share failed:', err);
      notify(err?.message || 'Could not share PNG file.', 'error');
    } finally {
      setIsCopyingImage(false);
    }
  };

  // --- WARRANTY CLAIMS HELPER LOGIC ---
  const warrantyProducts = useMemo(() => {
    return products.filter(p => p.warrantyMonths && p.warrantyMonths > 0);
  }, [products]);

  const matchedSales = useMemo(() => {
    if (!claimProductId) return [];
    return transactions.filter(tx => {
      // Find sales of the selected product
      if (tx.type !== 'sale' || tx.productId !== claimProductId) return false;
      
      const searchLower = claimCustomerSearch.trim().toLowerCase();
      if (!searchLower) return true; // Show all recent orders if search is empty
      
      const nameMatch = tx.customerName?.toLowerCase().includes(searchLower);
      const phoneMatch = tx.customerPhone?.toLowerCase().includes(searchLower);
      const txIdMatch = tx.id?.toLowerCase().includes(searchLower);
      const serialMatch = tx.notes?.toLowerCase().includes(searchLower);
      
      return nameMatch || phoneMatch || txIdMatch || serialMatch;
    });
  }, [transactions, claimProductId, claimCustomerSearch]);

  const handleProcessWarrantyClaim = (selectedTx: Transaction | null, customerNameVal: string = '', customerPhoneVal: string = '') => {
    if (!claimProductId) {
      notify("Select product to replace first.", 'warning');
      return;
    }
    const targetProduct = products.find(p => p.id === claimProductId);
    if (!targetProduct) return;

    if (targetProduct.quantity <= 0) {
      notify(`Stock Deficit: Active stock is empty (0 units) for "${targetProduct.name}". Refill inventory first.`, 'warning');
      return;
    }

    const finalName = customerNameVal.trim() || selectedTx?.customerName || 'Valued Customer';
    const finalPhone = customerPhoneVal.trim() || selectedTx?.customerPhone || '';
    const oldSerial = extractSerialNumber(selectedTx?.notes);
    const newSerialClean = claimNewSerial.trim();
    const serialAuditParts: string[] = [];
    if (oldSerial) serialAuditParts.push(`Old SN: ${oldSerial} (Replaced)`);
    if (newSerialClean) serialAuditParts.push(`New SN: ${newSerialClean}`);
    const serialAuditText = serialAuditParts.length > 0 ? ` | ${serialAuditParts.join(' | ')}` : '';

    // Create the warranty claim transaction (serials safely stored inside notes)
    addTransaction({
      type: 'warranty_claim',
      productId: claimProductId,
      productName: targetProduct.name,
      categoryKey: targetProduct.categoryKey,
      quantity: 1,
      unitPrice: 0, // Free swap replacement
      notes: `🛡️ Warranty Replacement: Replaced defective piece. Reason: ${claimNotes.trim()}. ${selectedTx ? `Original Order ID: ${selectedTx.id}` : 'Direct swap (Direct change)'}${serialAuditText}`.slice(0, 480),
      customerName: finalName,
      customerPhone: finalPhone || undefined
    });

    const todayDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    // Generate custom WhatsApp Receipt text for claim replacement
    const replacementReceiptText = `*${resolvedShop.shopName.toUpperCase()}* 🛡️🔄
----------------------------------------
*Warranty Replacement Receipt*
----------------------------------------
👤 *Customer Name:* ${finalName}
📱 *Mobile Number:* ${finalPhone || 'N/A'}
📅 *Date of Swap:* ${todayDate}

*Product Swapped / Replaced:*
📦 *Product Name:* ${targetProduct.name}${oldSerial ? `\n🔁 *Old Serial:* ${oldSerial} (Replaced)` : ''}${newSerialClean ? `\n🆕 *New Serial:* ${newSerialClean}` : ''}
🔧 *Reason for Fault:* ${claimNotes.trim()}
💰 *Charges:* ₹0 (FREE UNDER WARRANTY)

----------------------------------------
*Status:* ✅ WARRANTY REPLACEMENT SUCCESSFUL
📢 *Note:* Your original purchase warranty remains valid!
----------------------------------------
Thank you for trusting ${resolvedShop.shopName}! 🙏
_Visit again soon!_`;

    setClaimReceiptDetails({
      customerName: finalName,
      customerPhone: finalPhone,
      date: todayDate,
      productName: targetProduct.name,
      reason: claimNotes.trim(),
      productId: claimProductId
    });
    setClaimReceiptText(replacementReceiptText);
    setClaimSuccessMessage(`Successfully swapped 1 defective "${targetProduct.name}"! Active inventory reduced.`);
    setShowClaimReceiptModal(true);

    // Reset claim terminal form state
    setClaimProductId('');
    setClaimCustomerSearch('');
    setClaimNotes('Defective replacement');
    setClaimNewSerial('');
    
    // Clear status message after 4 seconds
    setTimeout(() => {
      setClaimSuccessMessage('');
    }, 4000);
  };

  // --- PREMIUM INVOICE PRINT HANDLERS ---
  const handlePrintSaleReceipt = async (details: any) => {
    const upiId = (resolvedShop.upiId || shopUpiId || '').trim();
    const totalPrice = details.totalPrice;
    const hasGstin = Boolean(resolvedShop.gstin?.trim());
    const subtotal = Math.round(totalPrice / 1.18);
    const gstAmount = totalPrice - subtotal;
    const payableAmount =
      typeof details.balanceDue === 'number' && details.balanceDue > 0
        ? details.balanceDue
        : totalPrice;
    const qrCodeUrl = upiId
      ? await generateUpiQrDataUrl(upiId, resolvedShop.shopName, payableAmount, 160)
      : '';

    const itemsHtml = details.items && details.items.length > 0
      ? details.items.map((item: any) => `
        <tr>
          <td>
            <div style="font-weight: bold; color: #111827;">${escapeHtml(item.productName)}</div>
            ${item.warrantyExpiry ? `<div style="font-size: 10px; color: #059669; margin-top: 2px;">Warranty till: ${escapeHtml(item.warrantyExpiry)} (${escapeHtml(item.warrantyMonths)} Months)</div>` : ''}
          </td>
          <td style="text-align: center;">${escapeHtml(item.quantity)}</td>
          <td style="text-align: right;">₹${escapeHtml(item.unitPrice)}</td>
          <td style="text-align: right;">₹${escapeHtml(item.totalPrice)}</td>
        </tr>
      `).join('')
      : `
        <tr>
          <td>${escapeHtml(details.productName)}</td>
          <td style="text-align: center;">${escapeHtml(details.quantity)}</td>
          <td style="text-align: right;">₹${escapeHtml(details.unitPrice)}</td>
          <td style="text-align: right;">₹${escapeHtml(details.totalPrice)}</td>
        </tr>
      `;

    let warrantyBlock = '';
    if (details.items && details.items.length > 0) {
      const warrantedItems = details.items.filter((i: any) => i.warrantyExpiry);
      if (warrantedItems.length > 0) {
        warrantyBlock = `<strong>Warranty Coverage:</strong><br>` + warrantedItems.map((i: any) => 
          `• <strong>${escapeHtml(i.productName)}</strong> is covered under store warranty of <strong>${escapeHtml(i.warrantyMonths)} Months</strong>, valid till <strong>${escapeHtml(i.warrantyExpiry)}</strong>.`
        ).join('<br>');
      } else {
        warrantyBlock = 'No standard warranty is applicable for these products/services unless specified.';
      }
    } else {
      warrantyBlock = details.warrantyExpiry 
        ? `This product is covered under a valid store warranty of <strong>${escapeHtml(details.warrantyMonths)} Months</strong>, valid till <strong>${escapeHtml(details.warrantyExpiry)}</strong>.`
        : 'No standard warranty is applicable for this service/product unless specified.';
    }

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Invoice - ${escapeHtml(resolvedShop.shopName)}</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1F2937; padding: 25px; background: #fff; }
            .receipt-container { width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #E5E7EB; padding: 30px; border-radius: 8px; position: relative; }
            .receipt-container::before { content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 6px; background-color: #0B468C; border-top-left-radius: 8px; border-top-right-radius: 8px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #F3F4F6; padding-bottom: 15px; margin-bottom: 20px; }
            .brand-title { font-size: 18px; font-weight: 800; color: #0B468C; text-transform: uppercase; line-height: 1.2; margin-bottom: 3px; }
            .brand-desc { font-size: 10px; color: #4B5563; }
            .meta { text-align: right; font-size: 11px; color: #6B7280; }
            .badge { background-color: #EBF5FF; color: #0B468C; font-weight: 700; padding: 3px 8px; border-radius: 4px; font-size: 9px; display: inline-block; margin-bottom: 5px; }
            .customer { display: flex; justify-content: space-between; background-color: #F9FAFB; padding: 12px; border-radius: 6px; margin-bottom: 20px; border: 1px solid #E5E7EB; font-size: 11px; }
            .customer-title { font-size: 9px; text-transform: uppercase; color: #6B7280; font-weight: 700; margin-bottom: 3px; }
            .customer-name { font-weight: 700; color: #111827; }
            .table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            .table th { background-color: #0B468C; color: #FFFFFF; font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 8px 10px; text-align: left; }
            .table th:last-child { text-align: right; }
            .table td { padding: 10px; border-bottom: 1px solid #E5E7EB; }
            .table td:last-child { text-align: right; font-weight: 600; }
            .summary { display: flex; justify-content: flex-end; margin-bottom: 20px; font-size: 12px; }
            .summary-table { width: 220px; }
            .summary-row { display: flex; justify-content: space-between; padding: 4px 0; color: #4B5563; }
            .summary-row.total { border-top: 2px solid #E5E7EB; padding-top: 8px; font-weight: 800; color: #0B468C; font-size: 14px; }
            .policy { background-color: #F9FAFB; border-left: 3px solid #0B468C; padding: 10px; margin-bottom: 20px; font-size: 10.5px; color: #4B5563; border-radius: 0 4px 4px 0; }
            .upi { text-align: center; border-top: 1px dashed #E5E7EB; padding-top: 15px; margin-bottom: 15px; }
            .upi-title { font-size: 10px; font-weight: 700; color: #0B468C; margin-bottom: 8px; text-transform: uppercase; }
            .qr { width: 110px; height: 110px; margin: 0 auto 5px; display: block; }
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
                <span class="badge">${
                  details.balanceDue && details.balanceDue > 0
                    ? details.paidAmount && details.paidAmount > 0
                      ? 'PARTIAL PAID RECEIPT'
                      : 'UDHAAR / CREDIT BILL'
                    : 'PAID RECEIPT'
                }</span>
                <div>Order ID: <strong>${escapeHtml(details.id)}</strong></div>
                <div>Date: <strong>${escapeHtml(details.date)}</strong></div>
                <div>Payment: <strong>${escapeHtml(details.paymentMode)}</strong></div>
              </div>
            </div>

            <div class="customer">
              <div>
                <div class="customer-title">Customer / Client</div>
                <div class="customer-name">${escapeHtml(details.customerName)}</div>
                <div>Phone: ${escapeHtml(details.customerPhone || 'Walk-in')}</div>
              </div>
              <div style="text-align: right;">
                <div class="customer-title">Billed By</div>
                <div class="customer-name" style="color: #0B468C;">${escapeHtml(resolvedShop.shopName)}</div>
                ${hasGstin ? `<div>GSTIN: ${escapeHtml(resolvedShop.gstin)}</div>` : ''}
              </div>
            </div>

            <table class="table">
              <thead>
                <tr>
                  <th>Item / Service Description</th>
                  <th style="text-align: center; width: 50px;">Qty</th>
                  <th style="text-align: right; width: 90px;">Rate (Rs)</th>
                  <th style="text-align: right; width: 100px;">Amount (Rs)</th>
                </tr>
              </thead>
              <tbody>
                ${itemsHtml}
              </tbody>
            </table>

            <div class="summary">
              <div class="summary-table">
                ${
                  hasGstin
                    ? `<div class="summary-row">
                         <span>Subtotal</span>
                         <span>₹${escapeHtml(subtotal)}</span>
                       </div>
                       <div class="summary-row">
                         <span>GST (18% Included)</span>
                         <span>₹${escapeHtml(gstAmount)}</span>
                       </div>`
                    : ''
                }
                <div class="summary-row total">
                  <span>Grand Total</span>
                  <span>₹${escapeHtml(totalPrice)}</span>
                </div>
                ${
                  details.balanceDue && details.balanceDue > 0
                    ? `<div class="summary-row" style="color: #059669; font-weight: 700; padding-top: 6px;">
                         <span>Paid / Jama${details.paidMode ? ` (${escapeHtml(details.paidMode)})` : ''}</span>
                         <span>₹${escapeHtml(Math.round(details.paidAmount || 0))}</span>
                       </div>
                       <div class="summary-row" style="color: #DC2626; font-weight: 800;">
                         <span>Udhaar Baaki</span>
                         <span>₹${escapeHtml(Math.round(details.balanceDue))}</span>
                       </div>`
                    : ''
                }
              </div>
            </div>

            <div class="policy">
              ${warrantyBlock}
            </div>

            ${
              upiId && qrCodeUrl
                ? `<div class="upi">
                     <div class="upi-title">SCAN TO PAY (UPI Instant Transfer)</div>
                     <img class="qr" src="${qrCodeUrl}" alt="UPI QR">
                     <div style="font-size: 10px; color: #4B5563; margin-top: 4px;">
                       UPI ID: <strong style="font-family: monospace; color: #111827;">${escapeHtml(upiId)}</strong>
                     </div>
                   </div>`
                : ''
            }

            <div class="footer">
              <p style="font-weight: bold; color: #1F2937; margin-bottom: 5px;">${escapeHtml(resolvedShop.receiptFooter || `Thank you for visiting ${resolvedShop.shopName}!`)}</p>
              ${resolvedShop.address ? `<p>${escapeHtml(resolvedShop.address)}</p>` : ''}
              ${resolvedShop.phone ? `<p>Phone: ${escapeHtml(resolvedShop.phone)}</p>` : ''}
              ${resolvedShop.instagramHandle ? `<p style="color: #DB2777; font-weight: 600; margin-top: 4px;">Follow for New Offers & Updates on Instagram: ${escapeHtml(resolvedShop.instagramHandle)}</p>` : ''}
            </div>
          </div>
        </body>
      </html>
    `;
    printHtmlViaHiddenIframe(html);
  };

  const handlePrintClaimReceipt = (details: any) => {
    const hasGstin = Boolean(resolvedShop.gstin?.trim());
    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Warranty Replacement Receipt - ${escapeHtml(resolvedShop.shopName)}</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1F2937; padding: 25px; background: #fff; }
            .receipt-container { width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #E5E7EB; padding: 30px; border-radius: 8px; position: relative; }
            .receipt-container::before { content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 6px; background-color: #0B468C; border-top-left-radius: 8px; border-top-right-radius: 8px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #F3F4F6; padding-bottom: 15px; margin-bottom: 20px; }
            .brand-title { font-size: 18px; font-weight: 800; color: #0B468C; text-transform: uppercase; line-height: 1.2; margin-bottom: 3px; }
            .brand-desc { font-size: 10px; color: #4B5563; }
            .meta { text-align: right; font-size: 11px; color: #6B7280; }
            .badge { background-color: #FEF3C7; color: #D97706; font-weight: 700; padding: 3px 8px; border-radius: 4px; font-size: 9px; display: inline-block; margin-bottom: 5px; }
            .customer { display: flex; justify-content: space-between; background-color: #F9FAFB; padding: 12px; border-radius: 6px; margin-bottom: 20px; border: 1px solid #E5E7EB; font-size: 11px; }
            .customer-title { font-size: 9px; text-transform: uppercase; color: #6B7280; font-weight: 700; margin-bottom: 3px; }
            .customer-name { font-weight: 700; color: #111827; }
            .table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            .table th { background-color: #0B468C; color: #FFFFFF; font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 8px 10px; text-align: left; }
            .table th:last-child { text-align: right; }
            .table td { padding: 10px; border-bottom: 1px solid #E5E7EB; }
            .table td:last-child { text-align: right; font-weight: 600; color: #059669; }
            .policy { background-color: #ECFDF5; border-left: 3px solid #10B981; padding: 12px; margin-bottom: 20px; font-size: 11px; color: #065F46; border-radius: 0 4px 4px 0; }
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
                <span class="badge">WARRANTY EXCHANGE</span>
                <div>Date: <strong>${escapeHtml(details.date)}</strong></div>
              </div>
            </div>

            <div class="customer">
              <div>
                <div class="customer-title">Customer Details</div>
                <div class="customer-name">${escapeHtml(details.customerName)}</div>
                <div>Phone: ${escapeHtml(details.customerPhone || 'N/A')}</div>
              </div>
              <div style="text-align: right;">
                <div class="customer-title">Billed By</div>
                <div class="customer-name" style="color: #0B468C;">${escapeHtml(resolvedShop.shopName)}</div>
                ${hasGstin ? `<div>GSTIN: ${escapeHtml(resolvedShop.gstin)}</div>` : ''}
              </div>
            </div>

            <table class="table">
              <thead>
                <tr>
                  <th>Product Swapped / Replaced</th>
                  <th style="text-align: center; width: 50px;">Qty</th>
                  <th style="text-align: right; width: 120px;">Swap Fees</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div style="font-weight: bold; color: #111827;">${escapeHtml(details.productName)}</div>
                    <div style="font-size: 10px; color: #6B7280; margin-top: 2px;">Reason: ${escapeHtml(details.reason)}</div>
                  </td>
                  <td style="text-align: center;">1 unit</td>
                  <td style="text-align: right;">₹0 (FREE SWAP)</td>
                </tr>
              </tbody>
            </table>

            <div class="policy">
              <strong>Status: WARRANTY REPLACEMENT SUCCESSFUL</strong><br>
              This swap is processed completely free of charge under ${escapeHtml(resolvedShop.shopName)}'s active warranty coverage. Your original purchase warranty benefits remain fully applicable.
            </div>

            <div class="footer">
              <p style="font-weight: bold; color: #1F2937; margin-bottom: 5px;">${escapeHtml(resolvedShop.receiptFooter || `Thank you for visiting ${resolvedShop.shopName}!`)}</p>
              ${resolvedShop.address ? `<p>${escapeHtml(resolvedShop.address)}</p>` : ''}
              ${resolvedShop.phone ? `<p>Phone: ${escapeHtml(resolvedShop.phone)}</p>` : ''}
            </div>
          </div>
        </body>
      </html>
    `;
    printHtmlViaHiddenIframe(html);
  };

  const activeCategoryObj = useMemo(
    () => categories.find((c) => c.key === activeCategoryKey) || null,
    [categories, activeCategoryKey]
  );

  const subTagManagerCategory = useMemo(
    () => (subTagManagerCatKey ? categories.find((c) => c.key === subTagManagerCatKey) || null : null),
    [categories, subTagManagerCatKey]
  );

  // Check if current active category is a Software / FRP category
  const isSoftwareCategory = useMemo(() => {
    if (!activeCategoryKey) return false;
    const keyLower = activeCategoryKey.toLowerCase();
    if (keyLower.includes('software') || keyLower.includes('frp')) return true;
    const cat = categories.find(c => c.key === activeCategoryKey);
    if (cat?.isServiceOnly) return true;
    const nameLower = (cat?.name || '').toLowerCase();
    return nameLower.includes('software') || nameLower.includes('frp');
  }, [activeCategoryKey, categories]);

  // Check if current active category is a Repairing & Parts category
  const isRepairingCategory = useMemo(() => {
    if (!activeCategoryKey || isSoftwareCategory) return false;
    const cat = categories.find(c => c.key === activeCategoryKey);
    return cat ? cat.name.toLowerCase().includes('repair') : false;
  }, [activeCategoryKey, categories, isSoftwareCategory]);

  // Get products of active category or global search
  const terminalProducts = useMemo(() => {
    if (globalSearchQuery.trim()) {
      const query = globalSearchQuery.toLowerCase().trim();
      return products.map(p => {
        const isPrimaryMatch =
          p.name.toLowerCase().includes(query) ||
          (p.primaryModel || '').toLowerCase().includes(query) ||
          (p.sku || '').toLowerCase().includes(query) ||
          (p.subTag || '').toLowerCase().includes(query) ||
          (p.boxCode || '').toLowerCase().includes(query) ||
          (p.glassType || '').toLowerCase().includes(query) ||
          Boolean(p.variants?.some((v) => v.quality.toLowerCase().includes(query)));

        const compatibilityMatch = findMatchingUniversalModel(
          query,
          p.compatibleModels,
          p.compatibility
        );

        return {
          ...p,
          isPrimaryMatch,
          isCompatibilityMatch: !isPrimaryMatch && !!compatibilityMatch,
          matchedModel: compatibilityMatch
        };
      }).filter(p => p.isPrimaryMatch || p.isCompatibilityMatch);
    }

    let filtered = products.filter(p => p.categoryKey === activeCategoryKey);

    if (activeCategoryKey === 'folder' && selectedBrand) {
      filtered = filtered.filter(p => p.brand === selectedBrand);
    }

    if (selectedPosSubTag !== 'all') {
      const targetTag = selectedPosSubTag.trim().toLowerCase();
      filtered = filtered.filter((p) => (p.subTag || '').trim().toLowerCase() === targetTag);
    }

    return filtered.map(p => ({ ...p, isPrimaryMatch: true, isCompatibilityMatch: false, matchedModel: undefined as string | undefined }));
  }, [products, activeCategoryKey, globalSearchQuery, selectedBrand, selectedPosSubTag]);

  // Find currently selected product in terminal
  const selectedProduct = useMemo(() => {
    const p = products.find(p => p.id === selectedProductId);
    if (!p) return null;

    // Enrich with search context if needed
    const query = globalSearchQuery.toLowerCase().trim();
    if (query) {
      const isPrimaryMatch =
        p.name.toLowerCase().includes(query) ||
        (p.primaryModel || '').toLowerCase().includes(query) ||
        (p.sku || '').toLowerCase().includes(query) ||
        (p.boxCode || '').toLowerCase().includes(query) ||
        (p.glassType || '').toLowerCase().includes(query) ||
        Boolean(p.variants?.some((v) => v.quality.toLowerCase().includes(query)));
      const compatibilityMatch = findMatchingUniversalModel(
        query,
        p.compatibleModels,
        p.compatibility
      );
      return {
        ...p,
        isPrimaryMatch,
        isCompatibilityMatch: !isPrimaryMatch && !!compatibilityMatch,
        matchedModel: compatibilityMatch
      };
    }
    return { ...p, isPrimaryMatch: true, isCompatibilityMatch: false, matchedModel: undefined as string | undefined };
  }, [products, selectedProductId, globalSearchQuery]);

  // Autofill recommended price when product changes
  React.useEffect(() => {
    if (selectedProduct) {
      setSalePriceInput(selectedProduct.recommendedSellPrice.toString());
      setSaleQty(1);
    } else {
      setSalePriceInput('');
      setSaleQty(1);
    }
  }, [selectedProduct]);

  // --- FINANCIAL CALCULATIONS ---
  // Indian currency formatting helper
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(val);
  };

  // Compact INR formatter for mobile-friendly chart bar labels
  const formatCompactInr = (val: number) => {
    if (!val || val <= 0) return '₹0';
    if (val >= 100000) return `₹${(val / 100000).toFixed(1).replace(/\.0$/, '')}L`;
    if (val >= 1000) return `₹${(val / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return `₹${Math.round(val)}`;
  };

  // Filtered transactions based on Home Top KPI Period (Today / Selected Month / All Time)
  const filteredTransactionsForStats = useMemo(() => {
    if (kpiPeriod === 'all') return transactions;

    if (kpiPeriod === 'today') {
      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      return transactions.filter((t) => {
        const d = new Date(t.date);
        if (isNaN(d.getTime())) return false;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        return key === todayKey;
      });
    }

    return transactions.filter((t) => {
      const d = new Date(t.date);
      return d.getMonth() === selectedMonth && d.getFullYear() === selectedYear;
    });
  }, [transactions, selectedMonth, selectedYear, kpiPeriod]);

  // Live Market Udhaar summary across all Khata parties
  const marketUdhaarSummary = useMemo(() => {
    const balanceMap = new Map<string, number>();
    khataParties.forEach((p) => balanceMap.set(p.id, 0));
    khataEntries.forEach((e) => {
      const current = balanceMap.get(e.partyId) || 0;
      const amt = Number(e.amount) || 0;
      balanceMap.set(e.partyId, e.entryType === 'udhaar' ? current + amt : current - amt);
    });
    let totalReceivable = 0;
    let activeParties = 0;
    balanceMap.forEach((bal) => {
      if (bal > 0) {
        totalReceivable += bal;
        activeParties += 1;
      }
    });
    return { totalReceivable: Math.round(totalReceivable), activeParties };
  }, [khataParties, khataEntries]);

  // Split any sale transaction into Paid (Cash/UPI) vs Udhaar (Store Credit / Pending)
  const getSaleSettlementBreakdown = (t: Transaction) => {
    const gross = Math.max(0, (Number(t.quantity) || 0) * (Number(t.unitPrice) || 0));
    const mode = (t.paymentMode || 'Cash').toLowerCase();
    const isCredit =
      mode.includes('credit') ||
      mode.includes('udhaar') ||
      mode.includes('udhar') ||
      mode === 'pending';

    if (!isCredit) {
      const isDigital =
        mode.includes('upi') ||
        mode.includes('online') ||
        mode.includes('bank') ||
        mode.includes('card');
      return {
        gross,
        paidAmount: gross,
        creditAmount: 0,
        cashAmount: isDigital ? 0 : gross,
        upiAmount: isDigital ? gross : 0
      };
    }

    // For Partial + Udhaar bills, only count the immediately received Jama portion in Paid Sales
    const jamaMatch = (t.notes || '').match(/Jama:?\s*₹\s*([0-9]+(?:\.[0-9]+)?)\s*\(([^)]+)\)/i);
    if (jamaMatch) {
      const paidAmount = Math.min(gross, Math.max(0, parseFloat(jamaMatch[1]) || 0));
      const creditAmount = Math.max(0, gross - paidAmount);
      const jamaMode = (jamaMatch[2] || 'Cash').toLowerCase();
      const isDigital =
        jamaMode.includes('upi') ||
        jamaMode.includes('online') ||
        jamaMode.includes('bank') ||
        jamaMode.includes('card');
      return {
        gross,
        paidAmount,
        creditAmount,
        cashAmount: isDigital ? 0 : paidAmount,
        upiAmount: isDigital ? paidAmount : 0
      };
    }

    // Full Udhaar / Store Credit / Pending -> ₹0 in Paid Sales, 100% in Udhaar
    return {
      gross,
      paidAmount: 0,
      creditAmount: gross,
      cashAmount: 0,
      upiAmount: 0
    };
  };

  const stats = useMemo(() => {
    const periodSales = filteredTransactionsForStats.filter(t => t.type === 'sale');

    // 1. Paid Revenue ONLY (Excludes Full Udhaar / Store Credit / Pending so Udhaar only shows in Udhaar/Khata)
    let revenue = 0;
    let cashSales = 0;
    let upiSales = 0;
    let creditSales = 0;
    let paidBillCount = 0;

    periodSales.forEach((t) => {
      const split = getSaleSettlementBreakdown(t);
      revenue += split.paidAmount;
      cashSales += split.cashAmount;
      upiSales += split.upiAmount;
      creditSales += split.creditAmount;
      if (split.paidAmount > 0) {
        paidBillCount += 1;
      }
    });

    // 2. Net Profit on Paid Sales only (Udhaar profit excluded until collected; Shop Expenses NOT deducted)
    const netProfit = periodSales.reduce((sum, t) => {
      const split = getSaleSettlementBreakdown(t);
      if (split.paidAmount <= 0 || split.gross <= 0) return sum;
      const paidRatio = split.paidAmount / split.gross;

      const prod = products.find(p => p.id === t.productId);
      let purchaseCost = prod ? prod.purchaseCost : 0;
      if (!prod) {
        const isRepair = t.productId === 'repair_service' ||
                         t.productId === 'repairing_frp_service' ||
                         t.categoryKey?.toLowerCase().includes('repair') ||
                         t.categoryKey?.toLowerCase().includes('software') ||
                         categories.find(c => c.key === t.categoryKey)?.name.toLowerCase().includes('repair') ||
                         categories.find(c => c.key === t.categoryKey)?.name.toLowerCase().includes('software');
        if (isRepair) {
          const costMatch = (t.notes || '').match(/\|\s*Cost:\s*₹?([0-9]+(?:\.[0-9]+)?)/i);
          purchaseCost = costMatch ? Math.max(0, parseFloat(costMatch[1]) || 0) : 0;
        } else {
          const procs = transactions.filter(pt => pt.type === 'procurement' && pt.productId === t.productId);
          if (procs.length > 0) {
            purchaseCost = procs[0].unitPrice;
          } else {
            purchaseCost = t.unitPrice * 0.65;
          }
        }
      }
      return sum + ((t.unitPrice - purchaseCost) * t.quantity) * paidRatio;
    }, 0);

    // 3. Stock Valuation = Remaining Quantity * Unit Purchase Cost
    const valuation = products.reduce((sum, p) => sum + (p.quantity * p.purchaseCost), 0);

    // 4. Low stock count (threshold < 5)
    const lowStockItems = products.filter(p => p.quantity < 5);

    // Total products & Categories
    const totalInventoryCount = products.reduce((sum, p) => sum + p.quantity, 0);

    return {
      revenue: Math.round(revenue * 100) / 100,
      cashSales: Math.round(cashSales * 100) / 100,
      upiSales: Math.round(upiSales * 100) / 100,
      creditSales: Math.round(creditSales * 100) / 100,
      billCount: paidBillCount,
      netProfit: Math.round(netProfit * 100) / 100,
      valuation,
      lowStockCount: lowStockItems.length,
      lowStockItems,
      totalInventoryCount,
      profitMargin: revenue > 0 ? (netProfit / revenue) * 100 : 0
    };
  }, [products, filteredTransactionsForStats, categories, transactions]);

  // --- FLOORS SAFEGUARD CHECKS ---
  const priceFloor = useMemo(() => {
    if (!selectedProduct) return 0;
    // Floor Safeguard: If minSellPrice is set, use it. Else fallback to unit purchaseCost.
    return selectedProduct.minSellPrice !== null && selectedProduct.minSellPrice !== undefined
      ? selectedProduct.minSellPrice
      : selectedProduct.purchaseCost;
  }, [selectedProduct]);

  const salePrice = parseFloat(salePriceInput) || 0;
  const isBelowFloor = selectedProduct ? (salePrice < priceFloor) : false;
  const isOutOfStock = selectedProduct ? (selectedProduct.quantity < saleQty) : false;
  const isInvalidQty = saleQty <= 0;

  // Real-time terminal draft calculations
  const terminalDraft = useMemo(() => {
    if (!selectedProduct) return { revenue: 0, profit: 0, margin: 0 };
    const rev = saleQty * salePrice;
    const profit = (salePrice - selectedProduct.purchaseCost) * saleQty;
    const margin = rev > 0 ? (profit / rev) * 100 : 0;
    return { revenue: rev, profit, margin };
  }, [selectedProduct, saleQty, salePrice]);

  // Handle sales checkout (Multi-Item Cart version)
  const handleProcessSale = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (cart.length === 0) {
      notify("Your cart is empty. Please add items to the bill first!", 'warning');
      return;
    }

    const generatedId = `TX-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const todayDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    const receiptItems = cart.map((item) => {
      const warrantyMonthsClean =
        item.warrantyMonths && item.warrantyMonths > 0
          ? item.warrantyMonths
          : undefined;
      const warrantyExpiryDate = warrantyMonthsClean
        ? computeWarrantyExpiry(warrantyMonthsClean)
        : undefined;

      return {
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.quantity * item.unitPrice,
        warrantyMonths: warrantyMonthsClean,
        warrantyExpiry: warrantyExpiryDate,
        serialNumber: item.serialNumber
      };
    });

    const grandTotal = receiptItems.reduce((sum, item) => sum + item.totalPrice, 0);

    // Compute Partial / Udhaar Split Settlement
    const isPartialMode = paymentMode === 'Partial + Udhaar';
    const isFullCreditMode = paymentMode === 'Store Credit';
    const rawPaidNow = isPartialMode ? Math.max(0, parseFloat(partialPaidInput) || 0) : 0;
    const paidNowAmount = isPartialMode ? Math.min(grandTotal, Math.round(rawPaidNow * 100) / 100) : (isFullCreditMode ? 0 : grandTotal);
    const balanceDueAmount = Math.max(0, Math.round((grandTotal - paidNowAmount) * 100) / 100);

    // If user picked Partial + Udhaar but paid full amount, treat cleanly as full payment in partialPaidMode
    const effectiveTxPaymentMode =
      balanceDueAmount > 0
        ? 'Store Credit'
        : isPartialMode
        ? partialPaidMode
        : paymentMode;

    const displayPaymentLabel =
      balanceDueAmount > 0 && paidNowAmount > 0
        ? `Partial (${partialPaidMode} ₹${paidNowAmount} + Udhaar ₹${balanceDueAmount})`
        : balanceDueAmount > 0
        ? 'Store Credit (Udhaar)'
        : effectiveTxPaymentMode;

    // Process transactions sequentially (allocate partial Jama cleanly across items to avoid double-counting)
    let remainingPaidToAllocate = balanceDueAmount > 0 && paidNowAmount > 0 ? paidNowAmount : 0;
    const createdTxIds: string[] = [];
    cart.forEach((item, idx) => {
      const itemTotal = Math.round((item.quantity * item.unitPrice) * 100) / 100;
      let itemPaid = 0;
      if (balanceDueAmount > 0 && paidNowAmount > 0 && remainingPaidToAllocate > 0) {
        if (idx === cart.length - 1) {
          itemPaid = Math.min(itemTotal, Math.round(remainingPaidToAllocate * 100) / 100);
        } else {
          const share = grandTotal > 0 ? (itemTotal / grandTotal) * paidNowAmount : 0;
          itemPaid = Math.min(itemTotal, Math.min(remainingPaidToAllocate, Math.round(share * 100) / 100));
        }
        remainingPaidToAllocate = Math.max(0, Math.round((remainingPaidToAllocate - itemPaid) * 100) / 100);
      }
      const itemUdhaar = Math.max(0, Math.round((itemTotal - itemPaid) * 100) / 100);

      const itemSplitNoteSuffix =
        balanceDueAmount > 0 && itemPaid > 0
          ? ` | Jama: ₹${itemPaid} (${partialPaidMode}), Udhaar Baaki: ₹${itemUdhaar}`
          : balanceDueAmount > 0
          ? ` | Full Udhaar: ₹${itemUdhaar}`
          : '';

      const warrantyMonthsClean =
        item.warrantyMonths && item.warrantyMonths > 0
          ? item.warrantyMonths
          : undefined;
      const warrantyExpiryDate = warrantyMonthsClean
        ? computeWarrantyExpiry(warrantyMonthsClean)
        : undefined;

      const baseNote = !item.isStockItem
        ? `${item.productName} (${displayPaymentLabel})`
        : (saleNotes || `POS Terminal Sale via ${displayPaymentLabel}`);
      const serialNoteSuffix = item.serialNumber ? ` | SN: ${item.serialNumber}` : '';
      // Internal-only cost marker on manual non-stock tx notes so cross-device profit stays accurate
      // without changing firestore.rules and strictly excluded from customer PNG/WhatsApp receipts.
      const internalCostSuffix =
        !item.isStockItem && item.purchaseCost > 0
          ? ` | Cost: ₹${Math.round(item.purchaseCost * 100) / 100}`
          : '';

      const createdTx = addTransaction({
        type: 'sale',
        productId: item.productId,
        productName: item.productName,
        categoryKey: item.categoryKey,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        notes: `${baseNote}${serialNoteSuffix}${itemSplitNoteSuffix}${internalCostSuffix}`.slice(0, 480),
        paymentMode: effectiveTxPaymentMode,
        customerPhone: customerPhone.trim() || undefined,
        customerName: customerName.trim() || undefined,
        warrantyMonths: warrantyMonthsClean,
        warrantyExpiry: warrantyExpiryDate,
        frpRecordId: item.frpRecordId,
        frpTokenNo: item.frpTokenNo,
        skipProductQuantityUpdate: !item.isStockItem,
        folderVariantIndex: item.folderVariantIndex,
        folderBrandName: item.folderBrandName
      });
      if (createdTx?.id) {
        createdTxIds.push(createdTx.id);
      }

      // Auto-link strictly for MANUAL non-stock items bought on dealer credit.
      // Stock items (isStockItem: true) NEVER auto-add to dealer khata so bulk stock is never double-counted.
      if (!item.isStockItem && item.dealerPartyId && item.purchaseCost > 0 && onAddKhataEntry) {
        onAddKhataEntry({
          partyId: item.dealerPartyId,
          partyName:
            item.dealerPartyName ||
            denaHaiDealers.find((d) => d.id === item.dealerPartyId)?.name ||
            'Dealer',
          entryType: 'udhaar',
          amount: Math.round(item.purchaseCost * 100) / 100,
          description: `${item.productName}${generatedId ? ` (Bill ${generatedId})` : ''}`,
          referenceTxId: createdTx?.id || generatedId,
          date: new Date().toISOString(),
          recordedBy: activeUserName || 'Counter'
        });
      }

      // Keep linked FRP / Software Register entry's paymentMode in sync with POS checkout (e.g. Pending for Udhaar)
      if (item.frpRecordId && updateFrpRecord) {
        const frpPaymentMode: 'Cash' | 'UPI' | 'Card' | 'Pending' =
          balanceDueAmount > 0
            ? 'Pending'
            : effectiveTxPaymentMode === 'UPI' || effectiveTxPaymentMode === 'Bank Transfer'
            ? 'UPI'
            : effectiveTxPaymentMode === 'Card'
            ? 'Card'
            : 'Cash';
        updateFrpRecord(item.frpRecordId, { paymentMode: frpPaymentMode });
      }
    });

    // Auto-log Full Udhaar OR Partial Payment + Udhaar directly into Khata Book
    // Logs full bill as Udhaar and immediate Jama as Payment so Khata balance & Daily Galla stay 100% exact
    if (balanceDueAmount > 0 && recordCreditSaleToKhata && grandTotal > 0) {
      recordCreditSaleToKhata({
        customerName: customerName.trim() || 'Walk-in Credit Customer',
        customerPhone: customerPhone.trim() || '',
        amount: grandTotal,
        paidNow: paidNowAmount,
        paidNowMode: partialPaidMode,
        description: `POS Bill ${generatedId}: ${receiptItems.map(i => `${i.productName} (x${i.quantity})`).join(', ')}`,
        referenceTxId: createdTxIds[0] || generatedId,
        recordedBy: activeUserName || 'Counter'
      });
    }

    // Silent background Google Sheets Daily Sales & Net Profit auto-log across ALL items (Stock + Manual)
    const totalSalePurchaseCost = cart.reduce(
      (sum, item) => sum + (Number(item.purchaseCost) || 0) * item.quantity,
      0
    );
    logSaleToGoogleSheet({
      billNo: generatedId,
      dateTime: new Date().toISOString(),
      customerName: customerName.trim() || 'Walk-in Customer',
      mobileNumber: customerPhone.trim(),
      itemsSummary: cart.map((item) => `${item.productName} x${item.quantity}`).join(', '),
      purchaseCost: totalSalePurchaseCost,
      sellingTotal: grandTotal,
      paymentMode: displayPaymentLabel,
      paidAmount: paidNowAmount,
      dueAmount: balanceDueAmount
    });

    const receipt = {
      id: generatedId,
      productName: receiptItems.map(i => `${i.productName} (${i.quantity}x)`).join(', '),
      quantity: 1,
      unitPrice: grandTotal,
      totalPrice: grandTotal,
      paymentMode: displayPaymentLabel,
      paidAmount: paidNowAmount,
      paidMode: isPartialMode ? partialPaidMode : effectiveTxPaymentMode,
      balanceDue: balanceDueAmount,
      customerName: customerName.trim() || 'Valued Customer',
      customerPhone: customerPhone.trim(),
      date: todayDate,
      notes: saleNotes.trim() || undefined,
      items: receiptItems
    };

    setReceiptDetails(receipt);
    setModalPhone(customerPhone.trim());
    setCustomReceiptText(buildSaleWhatsAppReceipt(receipt, resolvedShop, receiptLang));
    setSaleSuccessMessage(
      balanceDueAmount > 0 && paidNowAmount > 0
        ? `Bill ₹${grandTotal} saved! ₹${paidNowAmount} Jama (${partialPaidMode}) & ₹${balanceDueAmount} Udhaar Khata Book me add ho gaya.`
        : balanceDueAmount > 0
        ? `Bill ₹${grandTotal} saved! ₹${balanceDueAmount} Udhaar Khata Book me add ho gaya.`
        : `Successfully completed sale of ${cart.length} items for ₹${grandTotal}!`
    );
    // Auto-clear toast message after 4.5 seconds (inline action bar stays until 'New Bill' / 'Done')
    setTimeout(() => {
      setSaleSuccessMessage('');
    }, 4500);

    // Clear selections, filters & cart so the next bill starts fresh
    setCart([]);
    setGlobalSearchQuery('');
    setSelectedBrand('');
    setSelectedPosSubTag('all');
    setActiveCategoryKey(categories[0]?.key || '');
    setSelectedProductId('');
    setSaleQty(1);
    setSalePriceInput('');
    setSaleNotes('');
    setSaleSerialNumber('');
    setRepairWork('');
    setOneOffCostInput('');
    setOneOffDealerId('');
    setFolderOneOffMode(false);
    setFolderOneOffName('');
    setPaymentMode('Cash');
    setPartialPaidInput('');
    setPartialPaidMode('Cash');
    setSendWhatsApp(false);
    setCustomerPhone('');
    setCustomerName('');
  };

  // --- INTERACTIVE CHART DATA (LAST 7 DAYS) ---
  const chartData = useMemo(() => {
    const days: {
      name: string;
      fullDate: string;
      amount: number;
      billCount: number;
      isToday: boolean;
    }[] = [];
    const now = new Date();
    
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dateString = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
      const fullDate = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
      const rawDate = d.toDateString();
      
      const dayTx = transactions.filter(t => t.type === 'sale' && new Date(t.date).toDateString() === rawDate);
      const dailySales = dayTx.reduce((sum, t) => sum + getSaleSettlementBreakdown(t).paidAmount, 0);
      const paidCount = dayTx.filter((t) => getSaleSettlementBreakdown(t).paidAmount > 0).length;
        
      days.push({
        name: i === 0 ? 'Aaj' : dateString,
        fullDate: i === 0 ? `Aaj (${fullDate})` : fullDate,
        amount: Math.round(dailySales * 100) / 100,
        billCount: paidCount,
        isToday: i === 0
      });
    }
    return days;
  }, [transactions]);

  const maxAmount = Math.max(...chartData.map(d => d.amount), 1000);
  const sevenDayTotal = useMemo(() => chartData.reduce((s, d) => s + d.amount, 0), [chartData]);
  const todayChartAmount = chartData[6]?.amount || 0;
  const yesterdayChartAmount = chartData[5]?.amount || 0;
  const vsYesterdayPct = yesterdayChartAmount > 0
    ? Math.round(((todayChartAmount - yesterdayChartAmount) / yesterdayChartAmount) * 100)
    : null;
  const activeChartDay = chartData[selectedChartDayIdx] || chartData[6];

  const kpiPeriodLabel = useMemo(() => {
    if (kpiPeriod === 'today') return 'Aaj ka Hisaab';
    if (kpiPeriod === 'all') return 'All Time Hisaab';
    const d = new Date(selectedYear, selectedMonth, 1);
    return `${d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} Hisaab`;
  }, [kpiPeriod, selectedMonth, selectedYear]);

  return (
    <div className="space-y-3">
      {/* SUCCESS BANNER */}
      {saleSuccessMessage && (
        <div className="bg-[#10B981]/15 border border-[#10B981] text-teal-700 dark:text-teal-300 p-3.5 rounded-xl flex items-center gap-3 animate-pulse">
          <CheckCircle2 className="text-teal-700 dark:text-teal-300 flex-shrink-0" size={20} />
          <p className="text-sm font-medium">{saleSuccessMessage}</p>
        </div>
      )}

      {/* TOP KPI PERIOD SWITCHER + LIVE MARKET UDHAAR BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-display font-bold text-slate-900 dark:text-white">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF]" />
            {kpiPeriodLabel}
          </span>
          {marketUdhaarSummary.totalReceivable > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('khata')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/35 text-[10px] font-mono text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
              title="Open Khata Book to collect pending Udhaar"
            >
              <span>Market Udhaar: <strong className="text-amber-200">{formatCurrency(marketUdhaarSummary.totalReceivable)}</strong></span>
              <span className="text-amber-400/80">({marketUdhaarSummary.activeParties}) →</span>
            </button>
          )}
          {activeRepairSummary.total > 0 && (
            <button
              type="button"
              onClick={handleJumpToRepairStrip}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono transition-colors cursor-pointer ${
                activeRepairSummary.ready > 0
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300'
              }`}
              title="View active repair job cards on Home"
            >
              <Wrench size={10} className="shrink-0" />
              <span>
                Repairs: <strong>{activeRepairSummary.total}</strong>
                {activeRepairSummary.pending > 0
                  ? ` (${activeRepairSummary.pending} Pending)`
                  : activeRepairSummary.ready > 0
                  ? ` (${activeRepairSummary.ready} Ready)`
                  : ''}
              </span>
            </button>
          )}
        </div>

        {/* Compact Quick Bill Action + Period Switcher: Aaj / Mahina / All */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              document.getElementById('quick-sales-terminal-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] text-[10px] font-bold uppercase tracking-wide shadow-sm hover:opacity-95 active:scale-95 transition-all cursor-pointer shrink-0"
            title="Jump to Quick Sales Terminal"
          >
            <ShoppingBag size={12} />
            <span>Quick Bill</span>
          </button>
          <div className="inline-flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5">
          {(
            [
              { id: 'today', label: 'Aaj' },
              { id: 'monthly', label: 'Is Mahine' },
              { id: 'all', label: 'All Time' }
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setKpiPeriod(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold transition-all cursor-pointer ${
                kpiPeriod === opt.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* OPERATIONAL HIGH-LEVEL STATISTICS */}
      <div className={`grid gap-3 sm:gap-4 ${isAdmin ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 lg:grid-cols-3'}`}>
        {/* REVENUE */}
        <div className="bg-gradient-to-br from-[#171A24] to-[#11131a] border border-slate-200 dark:border-slate-800 p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[88px] sm:min-h-[94px] shadow-md hover:border-[#3b435b] transition-all duration-300">
          <div className="absolute top-0 right-0 w-8 h-8 bg-blue-50 dark:bg-blue-500/15 rounded-bl-full flex items-center justify-center pointer-events-none">
            <TrendingUp className="text-blue-600 dark:text-blue-400" size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">
              {kpiPeriod === 'today' ? 'Aaj ki Sale' : 'Revenue'}
            </p>
            <h3 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white mt-1 leading-none tracking-tight tabular-nums">
              {formatCurrency(stats.revenue)}
            </h3>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1 text-[8px] font-mono">
            <span className="text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-500/15 px-1.5 py-0.5 rounded-md border border-emerald-500/15 truncate">
              {stats.billCount} {stats.billCount === 1 ? 'bill' : 'bills'}
            </span>
            {stats.cashSales > 0 || stats.upiSales > 0 ? (
              <span className="text-slate-500 dark:text-slate-400 truncate">
                C {formatCompactInr(stats.cashSales)} · U {formatCompactInr(stats.upiSales)}
              </span>
            ) : stats.creditSales > 0 ? (
              <span className="text-amber-700 dark:text-amber-300 truncate">
                Udhaar {formatCompactInr(stats.creditSales)}
              </span>
            ) : null}
          </div>
        </div>

        {/* NET PROFIT (Owner-only — strictly hidden from Staff) */}
        {isAdmin && (
          <div className="bg-gradient-to-br from-[#171A24] to-[#11131a] border border-slate-200 dark:border-slate-800 p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[88px] sm:min-h-[94px] shadow-md hover:border-[#3b435b] transition-all duration-300">
            <div className="absolute top-0 right-0 w-8 h-8 bg-teal-50 dark:bg-teal-500/15 rounded-bl-full flex items-center justify-center pointer-events-none">
              <IndianRupee className="text-teal-700 dark:text-teal-300" size={11} />
            </div>
            <div>
              <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">
                {kpiPeriod === 'today' ? 'Aaj ka Profit' : 'Net Profit'}
              </p>
              <h3 className="text-base sm:text-lg font-display font-bold text-teal-700 dark:text-teal-300 mt-1 leading-none tracking-tight tabular-nums">
                {formatCurrency(stats.netProfit)}
              </h3>
            </div>
            <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md font-mono leading-none border border-slate-200 dark:border-slate-800">
              Margin: {stats.profitMargin.toFixed(0)}%
            </span>
          </div>
        )}

        {/* STOCK VALUATION (Owner sees cost valuation; Staff sees item count only) */}
        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className="text-left bg-gradient-to-br from-[#171A24] to-[#11131a] border border-slate-200 dark:border-slate-800 p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[88px] sm:min-h-[94px] shadow-md hover:border-purple-500/40 transition-all duration-300 cursor-pointer group"
        >
          <div className="absolute top-0 right-0 w-8 h-8 bg-purple-50 dark:bg-purple-500/15 rounded-bl-full flex items-center justify-center pointer-events-none">
            <Package className="text-purple-700 dark:text-purple-400" size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">
              {isAdmin ? 'Stock Value' : 'Total Stock'}
            </p>
            <h3 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white mt-1 leading-none tracking-tight tabular-nums group-hover:text-purple-200 transition-colors">
              {isAdmin ? formatCurrency(stats.valuation) : `${stats.totalInventoryCount} Items`}
            </h3>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1 text-[8px] font-mono">
            <span className="text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-500/15 px-1.5 py-0.5 rounded-md border border-purple-500/15">
              {isAdmin ? `${stats.totalInventoryCount} items` : `${products.length} SKUs`}
            </span>
            <span className="text-slate-500 dark:text-slate-400 group-hover:text-purple-300 transition-colors">Stock →</span>
          </div>
        </button>

        {/* DEFICIT LEVEL ALERT (Clickable -> Inventory) */}
        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`text-left bg-gradient-to-br from-[#171A24] to-[#11131a] border p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[88px] sm:min-h-[94px] shadow-md transition-all duration-300 cursor-pointer group ${stats.lowStockCount > 0 ? 'border-amber-200 dark:border-amber-500/35 hover:border-amber-400/60' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'}`}
        >
          <div className="absolute top-0 right-0 w-8 h-8 bg-amber-50 dark:bg-amber-500/15 rounded-bl-full flex items-center justify-center pointer-events-none">
            <AlertTriangle className={`text-amber-700 dark:text-amber-400 ${stats.lowStockCount > 0 && 'animate-bounce'}`} size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">Low Stock</p>
            <h3 className={`text-base sm:text-lg font-display font-bold mt-1 leading-none tracking-tight tabular-nums ${stats.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
              {stats.lowStockCount} Items
            </h3>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            {stats.lowStockCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-[8px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 rounded-md font-mono leading-none border border-amber-200 dark:border-amber-500/35">
                Restock Soon
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[8px] text-teal-700 dark:text-teal-300 bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded-md font-mono leading-none border border-emerald-500/15">
                Healthy Stock
              </span>
            )}
            <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 group-hover:text-white transition-colors">View →</span>
          </div>
        </button>
      </div>

      {/* COMPACT ACTIVE REPAIR JOBS STRIP ON HOME (Pending, In Progress, Waiting Parts & Ready) */}
      <ActiveRepairJobsStrip
        repairJobs={repairJobs}
        shopProfile={resolvedShop}
        shopUpiId={shopUpiId}
        onUpdateJobStatus={handleQuickRepairStatusChange}
        onDeliverJob={openHomeDeliverModal}
        onOpenAllRepairs={() => setActiveTab('frp')}
        isExpanded={isRepairStripExpanded}
        onToggleExpand={() => setIsRepairStripExpanded((prev) => !prev)}
        containerRef={repairStripRef}
      />

      {/* MAIN TWO-COLUMN RESPONSIVE LAYOUT (Mobile: POS Terminal First | Desktop: Telemetry Left, POS Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start mt-3">
        {/* TELEMETRY, TRACKERS & WARRANTY (Desktop Left, Mobile Below POS) */}
        <div className="order-2 lg:order-1 lg:col-span-5 xl:col-span-5 space-y-4">

          {/* REAL-TIME METRICS & TELEMETRY GRAPH (MOBILE-FRIENDLY DIRECT LABELS) */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl shadow-lg flex flex-col justify-between space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 font-semibold tracking-wider uppercase block">
                  7-Day Sales Trend
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  7d Total: <strong className="text-slate-900 dark:text-white">{formatCurrency(sevenDayTotal)}</strong>
                </span>
              </div>
              {vsYesterdayPct !== null ? (
                <span
                  className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                    vsYesterdayPct >= 0
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/35'
                      : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/35'
                  }`}
                >
                  {vsYesterdayPct >= 0 ? '▲' : '▼'} {Math.abs(vsYesterdayPct)}% vs Kal
                </span>
              ) : (
                <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono bg-slate-100/80 dark:bg-[#090D16] px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-800">
                  Tap bar
                </span>
              )}
            </div>
            
            {/* Interactive Bar Chart with Direct Amount Labels Above Every Bar */}
            <div className="w-full h-32 flex items-end justify-between pt-4 pb-1 px-0.5 relative gap-1">
              {/* Background Grid Lines */}
              <div className="absolute inset-x-0 top-5 border-t border-gray-800/40 pointer-events-none"></div>
              <div className="absolute inset-x-0 top-1/2 border-t border-gray-800/40 pointer-events-none"></div>
              <div className="absolute inset-x-0 bottom-6 border-t border-gray-800/40 pointer-events-none"></div>

              {chartData.map((d, idx) => {
                const heightPct = d.amount > 0 ? Math.max(12, Math.round((d.amount / maxAmount) * 100)) : 5;
                const isSelected = selectedChartDayIdx === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedChartDayIdx(idx)}
                    className="flex flex-col items-center flex-1 group z-10 cursor-pointer focus:outline-none"
                  >
                    <span
                      className={`text-[8px] font-mono mb-1 tabular-nums leading-none ${
                        d.isToday
                          ? 'text-teal-700 dark:text-teal-300 font-bold'
                          : isSelected
                            ? 'text-slate-900 dark:text-white font-bold'
                            : d.amount > 0
                              ? 'text-slate-700 dark:text-slate-300'
                              : 'text-gray-600'
                      }`}
                    >
                      {formatCompactInr(d.amount)}
                    </span>
                    <div className="relative w-full flex justify-center h-16 items-end">
                      <div 
                        style={{ height: `${heightPct}%` }}
                        className={`w-4 sm:w-5 rounded-t-md transition-all duration-300 ${
                          d.isToday
                            ? 'bg-gradient-to-t from-[#2DD4BF]/35 to-[#2DD4BF] shadow-sm shadow-[#2DD4BF]/25'
                            : isSelected
                              ? 'bg-gradient-to-t from-orange-500/40 to-orange-400'
                              : d.amount > 0
                                ? 'bg-gradient-to-t from-[#5B8DEF]/30 to-[#5B8DEF] group-hover:to-[#8AB4FF]'
                                : 'bg-slate-100 dark:bg-slate-800'
                        } ${isSelected ? 'ring-1 ring-white/50' : ''}`}
                      />
                    </div>
                    <span
                      className={`text-[8px] font-mono mt-1.5 leading-none ${
                        d.isToday
                          ? 'text-teal-700 dark:text-teal-300 font-bold'
                          : isSelected
                            ? 'text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {d.name}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Day Exact Detail Strip */}
            {activeChartDay && (
              <div className="flex items-center justify-between bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-[10px] font-mono">
                <span className="text-slate-700 dark:text-slate-300 truncate">{activeChartDay.fullDate}</span>
                <span className="text-slate-500 dark:text-slate-400 shrink-0">
                  {activeChartDay.billCount} {activeChartDay.billCount === 1 ? 'bill' : 'bills'} ·{' '}
                  <strong className="text-teal-700 dark:text-teal-300">{formatCurrency(activeChartDay.amount)}</strong>
                </span>
              </div>
            )}
          </div>

          {/* 🛠️ 7-DAY REPAIR TRACKER (7-दिन रिपेयरिंगं ट्रैकर) */}
          {(() => {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
            sevenDaysAgo.setHours(0, 0, 0, 0);

            const repairTxList = transactions.filter(t => {
              const isRepair = t.productId === 'repair_service' || 
                               t.productId === 'repairing_frp_service' ||
                               t.categoryKey?.toLowerCase().includes('repair') ||
                               categories.find(c => c.key === t.categoryKey)?.name.toLowerCase().includes('repair');
              return t.type === 'sale' && isRepair && new Date(t.date) >= sevenDaysAgo;
            });

            const totalRepairEarnings = repairTxList.reduce((sum, t) => sum + t.unitPrice, 0);

            return (
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3 rounded-xl relative overflow-hidden shadow-lg flex flex-col justify-between">
                <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-50 dark:bg-emerald-500/15 rounded-bl-full flex items-center justify-center pointer-events-none">
                  <Wrench className="text-emerald-700 dark:text-emerald-400 opacity-20" size={18} />
                </div>

                <div>
                  <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <Wrench className="text-emerald-700 dark:text-emerald-400" size={14} />
                      <h4 className="font-display font-bold text-slate-900 dark:text-white text-xs">
                        🛠️ 7-Day Repairing Tracker
                      </h4>
                    </div>
                    <span className="text-[8px] font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded-full font-bold">
                      Live
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-2.5">
                    <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-2 rounded-lg">
                      <span className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400">Repairs Done</span>
                      <span className="text-sm font-display font-bold text-slate-900 dark:text-white mt-0.5 block">
                        {repairTxList.length} <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">jobs</span>
                      </span>
                    </div>
                    <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-2 rounded-lg">
                      <span className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400">Earnings</span>
                      <span className="text-sm font-display font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 block font-mono">
                        {formatCurrency(totalRepairEarnings)}
                      </span>
                    </div>
                  </div>

                  <span className="block text-[9px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Recent Jobs
                  </span>
                  
                  {repairTxList.length === 0 ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic p-3 bg-slate-50/95 dark:bg-[#090D16]/90 rounded-lg text-center border border-dashed border-slate-200 dark:border-slate-800">
                      No repairs in last 7 days.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {repairTxList.map((t, idx) => {
                        const jobName = t.productName.startsWith('Repairing: ') 
                          ? t.productName.replace('Repairing: ', '') 
                          : t.productName;
                        return (
                          <div 
                            key={t.id || idx} 
                            className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 px-2 py-2 rounded-lg flex items-center justify-between text-[11px]"
                          >
                            <div className="min-w-0 pr-1.5">
                              <p className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1">
                                <span className="w-1 h-1 rounded-full bg-emerald-400"></span>
                                {jobName}
                              </p>
                              <p className="text-[8px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
                                👤 {t.customerName || 'Walk-in'}
                              </p>
                            </div>
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0 text-right text-[11px]">
                              +{formatCurrency(t.unitPrice)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <button
          onClick={() => setIsWarrantyTerminalOpen(!isWarrantyTerminalOpen)}
          className="w-full px-3 py-2 flex items-center justify-between hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors text-left font-mono"
        >
          <div className="flex items-center gap-1.5">
            <RotateCcw className="text-teal-700 dark:text-teal-300" size={14} />
            <div>
              <h4 className="font-display font-bold text-slate-900 dark:text-white text-[11px] uppercase tracking-wider">
                🛡️ Warranty Swap & Returns
              </h4>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded-full ${isWarrantyTerminalOpen ? 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300' : 'bg-slate-100 dark:bg-slate-800 text-gray-400'}`}>
              {isWarrantyTerminalOpen ? 'ACTIVE' : 'EXPAND'}
            </span>
          </div>
        </button>

        {isWarrantyTerminalOpen && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-4 bg-[#0F1117]/35">
            {claimSuccessMessage && (
              <div className="bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-400 text-xs p-3 rounded-xl flex items-center gap-2 font-medium">
                <CheckCircle2 size={15} />
                <span>{claimSuccessMessage}</span>
              </div>
            )}

            {/* 1. SELECT PRODUCT WITH WARRANTY */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase tracking-wider text-teal-700 dark:text-teal-300 font-semibold">
                1. Select Product to Replace
              </label>
              {warrantyProducts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 italic p-3 bg-slate-100/80 dark:bg-[#090D16] rounded-xl text-center border border-slate-200 dark:border-slate-800">
                  No products with warranty configured yet. Go to Inventory to set warranty months!
                </p>
              ) : (
                <select
                  value={claimProductId}
                  onChange={(e) => {
                    setClaimProductId(e.target.value);
                    setClaimCustomerSearch('');
                  }}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  <option value="">-- Choose Product --</option>
                  {warrantyProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (SKU: {p.sku}) | Stock: {p.quantity} | Defective: {p.defectiveQuantity || 0}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {claimProductId && (
              <>
                {/* 2. SEARCH TRANSACTION & VERIFY CUSTOMER */}
                <div className="space-y-2 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center">
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
                      2. Verify Sale Record
                    </label>
                    <span className="text-[8px] text-blue-600 dark:text-blue-400 font-mono uppercase">Optional Finder</span>
                  </div>

                  <input
                    type="text"
                    placeholder="Search Mobile No, Serial No, Name, or Order ID..."
                    value={claimCustomerSearch}
                    onChange={(e) => setClaimCustomerSearch(e.target.value)}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />

                  {/* Matching results */}
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1.5">
                    {matchedSales.length === 0 ? (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 italic text-center py-2 bg-white/95 dark:bg-[#111827]/90 rounded-lg">
                        No direct matching sale record found. You can still do a direct swap below!
                      </div>
                    ) : (
                      matchedSales.map((tx) => {
                        const targetProd = products.find(p => p.id === claimProductId);
                        const wStatus = getWarrantyStatus(
                          tx.warrantyExpiry,
                          tx.warrantyMonths || targetProd?.warrantyMonths,
                          tx.date
                        );
                        const isStillValid = wStatus ? !wStatus.isExpired : true;
                        const expiryString = wStatus ? wStatus.expiryLabel : 'N/A';
                        const txSerial = extractSerialNumber(tx.notes);
                        const statusText = wStatus
                          ? wStatus.isExpired
                            ? '❌ EXPIRED'
                            : `🛡️ ACTIVE · ${wStatus.daysRemaining}d left`
                          : '🛡️ ACTIVE';

                        return (
                          <div 
                            key={tx.id} 
                            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-2 rounded-lg flex flex-col gap-1 text-[11px]"
                          >
                            <div className="flex justify-between items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 dark:text-white truncate">{tx.id.toUpperCase()}</span>
                              <span className={`text-[9px] font-bold font-mono px-1.5 py-0.5 rounded shrink-0 ${isStillValid ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-400'}`}>
                                {statusText}
                              </span>
                            </div>
                            <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400 gap-2">
                              <span className="truncate">Customer: {tx.customerName || 'Walk-in'} {tx.customerPhone ? `(${tx.customerPhone})` : ''}</span>
                              <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">Exp: {expiryString}</span>
                            </div>
                            {txSerial && (
                              <div className="text-[9.5px] font-mono text-cyan-700 dark:text-cyan-300">
                                SN: {txSerial}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                if (!isStillValid) {
                                  const proceed = await confirmAction({
                                    title: 'Warranty Period Expired',
                                    message: "This purchase's warranty period has expired. Do you still want to issue a complimentary replacement swap?",
                                    confirmLabel: 'Issue Replacement'
                                  });
                                  if (!proceed) return;
                                }
                                handleProcessWarrantyClaim(tx);
                              }}
                              className="mt-1 w-full bg-slate-100 dark:bg-slate-800 hover:bg-[#2B3245] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-medium py-1 rounded text-[10px] transition-colors"
                            >
                              Select & Replace with this Bill
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 3. REASON FOR DEFECT & DIRECT SWAP */}
                <div className="space-y-3.5 pt-1">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      3. Reason for Return
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Battery bulged, charger not working, sound cracking..."
                      value={claimNotes}
                      onChange={(e) => setClaimNotes(e.target.value)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      New Replacement Serial / IMEI No (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Enter new piece Serial / IMEI / Batch No..."
                      value={claimNewSerial}
                      onChange={(e) => setClaimNewSerial(e.target.value)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>

                  {/* DIRECT SWAP BUTTON FOR CASES WITHOUT PAST TRANSACTIONS */}
                  <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                      If the customer doesn't have a matching digital bill, you can perform a direct instant swap below. Enter customer details to include in receipt:
                    </p>
                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <div>
                        <label className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 mb-1 uppercase">Name</label>
                        <input
                          type="text"
                          id="direct_customer_name"
                          placeholder="Customer Name"
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 mb-1 uppercase">Mobile No.</label>
                        <input
                          type="text"
                          id="direct_customer_phone"
                          placeholder="Phone Number"
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                    
                    <button
                      type="button"
                      onClick={() => {
                        const nameEl = document.getElementById('direct_customer_name') as HTMLInputElement;
                        const phoneEl = document.getElementById('direct_customer_phone') as HTMLInputElement;
                        handleProcessWarrantyClaim(
                          null,
                          nameEl?.value || 'Walk-in Customer',
                          phoneEl?.value || ''
                        );
                      }}
                      className="w-full bg-gradient-to-r from-emerald-500 to-[#2DD4BF] hover:from-emerald-600 hover:to-teal-500 text-[#0F1117] font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/10"
                    >
                      <RotateCcw size={14} />
                      Process Direct Swap Replacement
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>

        {/* RIGHT COLUMN: QUICK SALES TERMINAL (Mobile First via order-1) */}
        <div id="quick-sales-terminal-section" className="order-1 lg:order-2 lg:col-span-7 xl:col-span-7 space-y-5 min-w-0 max-w-full">
          {/* QUICK SALES TERMINAL */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3 sm:p-3.5 rounded-2xl relative overflow-hidden ring-1 ring-orange-500/20 min-w-0 max-w-full">
        <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-[#5B8DEF]/5 to-[#2DD4BF]/5 pointer-events-none"></div>
        
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <ShoppingBag className="text-orange-700 dark:text-orange-400 shrink-0" size={18} />
            <h4 className="font-display font-bold text-slate-900 dark:text-white text-sm truncate">Quick Sales Terminal (POS Billing)</h4>
          </div>
          <span className="text-[10px] font-mono bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-200 dark:border-orange-500/35 px-2 py-0.5 rounded-md font-bold shrink-0">
            BILLING COUNTER
          </span>
        </div>

        <form onSubmit={handleProcessSale} className="space-y-4 min-w-0 max-w-full">
          {/* CATEGORY GRID SELECTION */}
          <div className="space-y-2 min-w-0 max-w-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold">
                1. Browse by Category
              </label>
                {isAdmin && addNewCategory && updateCategory && deleteCategory && (
                  <button
                    type="button"
                    onClick={() => setIsCategoryManagerOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#090D16] dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                  >
                    <Layers size={11} />
                    <span>Manage Categories</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 min-w-0 w-full">
                {categories.map((cat) => {
                const isActive = activeCategoryKey === cat.key;
                const count = products.filter(p => p.categoryKey === cat.key).length;
                const isSvcOnly = Boolean(
                  cat.isServiceOnly ||
                  cat.key === 'software_frp' ||
                  cat.name.toLowerCase().includes('software') ||
                  cat.name.toLowerCase().includes('frp')
                );
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => {
                      if (isSvcOnly && onOpenFrpRegister) {
                        onOpenFrpRegister(true);
                        return;
                      }
                      setActiveCategoryKey(cat.key);
                      setGlobalSearchQuery('');
                      setSelectedProductId('');
                    }}
                    className={`p-2 sm:p-2.5 rounded-xl flex items-center gap-2 sm:gap-2.5 transition-all text-left active:scale-[0.97] border cursor-pointer min-w-0 w-full ${
                      isActive 
                        ? 'text-white font-bold border-transparent shadow-md' 
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500/60 shadow-2xs hover:shadow-xs'
                    }`}
                    style={isActive ? {
                      background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                    } : undefined}
                  >
                    <div
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shrink-0 shadow-xs ${isActive ? 'bg-white/25' : ''}`}
                      style={!isActive ? {
                        background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                      } : undefined}
                    >
                      <CategoryIcon name={cat.icon} size={14} className="text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-[11px] sm:text-xs truncate leading-tight font-semibold ${isActive ? 'text-white' : 'text-slate-900 dark:text-slate-100'}`}>{cat.name}</p>
                      <p className={`text-[9px] font-mono mt-0.5 truncate ${isActive ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                        {isSvcOnly ? 'Service Only' : `${count} Assets`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* BRAND SELECTION / ONE-OFF NON-STOCK TOGGLE FOR FOLDERS */}
          {!globalSearchQuery && activeCategoryKey === 'folder' && (
            <div className="space-y-2.5 animate-in fade-in slide-in-from-left-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex w-full sm:w-auto sm:inline-flex items-center bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFolderOneOffMode(false);
                      setSelectedProductId('');
                    }}
                    className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer text-center transition-colors ${
                      !folderOneOffMode
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Stock Folders
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFolderOneOffMode(true);
                      setGlobalSearchQuery('');
                      setSelectedProductId('');
                    }}
                    className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer text-center transition-colors ${
                      folderOneOffMode
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    + One-off Folder (Not in Stock)
                  </button>
                </div>
                {!folderOneOffMode && selectedBrand && (
                  <button
                    type="button"
                    onClick={() => setSelectedBrand('')}
                    className="text-[9px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    Clear Brand
                  </button>
                )}
              </div>

              {!folderOneOffMode && (
                <>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold">
                    2. Browse Brand
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {MOBILE_BRANDS.map((brand) => {
                      const isBrandActive = selectedBrand === brand;
                      const brandCount = products.filter(p => p.categoryKey === 'folder' && p.brand === brand).length;
                      if (brandCount === 0) return null;
                      return (
                        <button
                          key={brand}
                          type="button"
                          onClick={() => {
                            setSelectedBrand(isBrandActive ? '' : brand);
                            setSelectedProductId('');
                          }}
                          className={`px-2 py-2 rounded-xl text-[10px] font-bold transition-all border ${
                            isBrandActive
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {brand}
                          <span className="block text-[8px] font-mono mt-0.5 opacity-70">{brandCount} Items</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* CHOOSE CORRESPONDING PRODUCT */}
          {(activeCategoryKey || globalSearchQuery) && (
            isSoftwareCategory && !globalSearchQuery ? (
              <div className="space-y-2.5 pt-1">
                <div className="bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-sky-900 dark:text-sky-200">
                      Unified Software &amp; FRP Service Entry (Legal Slip + Drive/Sheet Sync)
                    </p>
                    <p className="text-[11px] text-sky-700/90 dark:text-sky-300/80">
                      Opens the full single-step FRP form with Optional Legal Undertaking Slip toggle, Live Photo, Touch Signature &amp; shared FRP history.
                    </p>
                  </div>
                  {onOpenFrpRegister && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenFrpRegister(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        <span>+ New Software &amp; FRP Entry</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFrpRegister(false)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        <span>Open FRP List</span>
                        <ExternalLink size={12} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : activeCategoryKey === 'folder' && !globalSearchQuery && folderOneOffMode ? (
              <div className="space-y-3 pt-1">
                <div className="bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      One-Off Folder (Not in Stock)
                    </span>
                    <span className="text-[9px] font-mono text-amber-700 dark:text-amber-300">
                      Zero Stock Deduction
                    </span>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Folder / Model Name *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Vivo Y20 OG Folder"
                      value={folderOneOffName}
                      onChange={(e) => setFolderOneOffName(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                        Selling Price (₹) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        placeholder="e.g. 1200"
                        value={salePriceInput}
                        onChange={(e) => setSalePriceInput(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                        Cost Price (₹) <span className="opacity-70">(Optional)</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="e.g. 700"
                        value={oneOffCostInput}
                        onChange={(e) => setOneOffCostInput(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Bought from Dealer (Credit)? <span className="opacity-70">(Optional)</span>
                    </label>
                    <select
                      value={oneOffDealerId}
                      onChange={(e) => setOneOffDealerId(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="">No — Paid Cash / Not Credit</option>
                      {denaHaiDealers.map((dealer) => (
                        <option key={dealer.id} value={dealer.id}>
                          {dealer.name}{dealer.shopName ? ` (${dealer.shopName})` : ''}
                        </option>
                      ))}
                    </select>
                    {oneOffDealerId && (parseFloat(oneOffCostInput) || 0) > 0 && (
                      <p className="mt-1 text-[10px] text-amber-800 dark:text-amber-300">
                        Will auto-add ₹{parseFloat(oneOffCostInput).toLocaleString('en-IN')} as <strong>+ Maal Liya</strong> in dealer khata when billed.
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={addOneOffFolderToCart}
                  disabled={!folderOneOffName.trim() || !salePriceInput || parseFloat(salePriceInput) <= 0 || !canSell}
                  className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <PlusCircle size={14} /> {!canSell ? 'Permission Denied' : 'Add One-Off Folder to Bill'}
                </button>
              </div>
            ) : isRepairingCategory && !globalSearchQuery && repairPosMode === 'service' ? (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex w-full sm:w-auto sm:inline-flex items-center bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRepairPosMode('service');
                        setGlobalSearchQuery('');
                        setSelectedProductId('');
                      }}
                      className="flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold bg-blue-600 text-white shadow-xs cursor-pointer text-center"
                    >
                      🔧 Repairing Service Charges
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRepairPosMode('parts');
                        setSelectedProductId('');
                      }}
                      className="flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer text-center"
                    >
                      🔩 Spare Parts ({products.filter((p) => p.categoryKey === activeCategoryKey).length})
                    </button>
                  </div>
                  <span className="text-[9px] text-emerald-700 dark:text-emerald-400 font-mono">Manual Items • Zero Stock Deduct</span>
                </div>

                <div className="space-y-3 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Item Name *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Charging PCB, Middle, On-Off Patta, Labour Charge"
                      value={repairWork}
                      onChange={(e) => setRepairWork(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>

                  {/* Quick item chips + Manage button */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400">
                        ⚡ Quick Items
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isManagingQuickItems && !isDefaultQuickList && (
                          <button
                            type="button"
                            disabled={savingQuickItems}
                            onClick={handleResetQuickRepairItems}
                            className="px-2 py-0.5 text-[9px] font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                            title="Restore default quick repair items"
                          >
                            <RotateCcw size={9} />
                            <span>Reset</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setIsManagingQuickItems((prev) => !prev);
                            setNewQuickItemName('');
                          }}
                          className={`px-2 py-0.5 text-[9px] font-mono font-bold rounded-md border transition-all cursor-pointer inline-flex items-center gap-1 ${
                            isManagingQuickItems
                              ? 'bg-teal-600 border-teal-600 text-white shadow-xs'
                              : 'border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-300'
                          }`}
                          title={isManagingQuickItems ? 'Finish editing quick items' : 'Add or remove quick repair items'}
                        >
                          <Settings2 size={10} />
                          <span>{isManagingQuickItems ? 'Done' : 'Manage'}</span>
                        </button>
                      </div>
                    </div>

                    {isManagingQuickItems && (
                      <div className="flex items-center gap-1.5 bg-white dark:bg-[#111827] border border-blue-200 dark:border-blue-500/30 rounded-lg p-1.5">
                        <input
                          type="text"
                          value={newQuickItemName}
                          onChange={(e) => setNewQuickItemName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddQuickRepairItem();
                            }
                          }}
                          maxLength={60}
                          placeholder="Add item (e.g. Mic Change, Charging Jack, Speaker)"
                          className="flex-1 min-w-0 bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          disabled={savingQuickItems || !newQuickItemName.trim()}
                          onClick={handleAddQuickRepairItem}
                          className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-40 transition-colors"
                        >
                          <Plus size={11} />
                          <span>Add</span>
                        </button>
                      </div>
                    )}

                    {activeQuickRepairItems.length === 0 ? (
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 italic py-1">
                        No quick items saved. Click <strong>Manage</strong> to add your common repair charges.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {activeQuickRepairItems.map((preset) =>
                          isManagingQuickItems ? (
                            <span
                              key={preset}
                              className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 text-[10px] rounded-lg border bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                            >
                              <span>{preset}</span>
                              <button
                                type="button"
                                disabled={savingQuickItems}
                                onClick={() => handleDeleteQuickRepairItem(preset)}
                                className="p-0.5 rounded hover:bg-rose-100 dark:hover:bg-rose-500/20 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-40"
                                title={`Remove ${preset}`}
                                aria-label={`Remove ${preset}`}
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ) : (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setRepairWork(preset)}
                              className={`px-2.5 py-1 text-[10px] rounded-lg transition-all border cursor-pointer ${
                                repairWork === preset
                                  ? 'bg-teal-50 dark:bg-teal-500/15 border-[#2DD4BF] text-teal-700 dark:text-teal-300 font-semibold'
                                  : 'bg-white dark:bg-[#111827] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {preset}
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                        Sale Price (₹) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        placeholder="Customer rate (e.g. 300)"
                        value={salePriceInput}
                        onChange={(e) => setSalePriceInput(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                        Cost Price (₹) <span className="opacity-70">(Optional • Private)</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Wholesale rate (e.g. 110)"
                        value={oneOffCostInput}
                        onChange={(e) => setOneOffCostInput(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Bought from Dealer (Credit)? <span className="opacity-70">(Optional • Private)</span>
                    </label>
                    <select
                      value={oneOffDealerId}
                      onChange={(e) => setOneOffDealerId(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="">No — Own Service / Paid Cash</option>
                      {denaHaiDealers.map((dealer) => (
                        <option key={dealer.id} value={dealer.id}>
                          {dealer.name}{dealer.shopName ? ` (${dealer.shopName})` : ''}
                        </option>
                      ))}
                    </select>
                    {oneOffDealerId && (parseFloat(oneOffCostInput) || 0) > 0 && (
                      <p className="mt-1 text-[10px] text-amber-800 dark:text-amber-300">
                        Will auto-add ₹{parseFloat(oneOffCostInput).toLocaleString('en-IN')} as <strong>+ Maal Liya</strong> in dealer khata on checkout (hidden from customer receipt).
                      </p>
                    )}
                  </div>
                </div>

                {/* + ADD TO BILL BUTTON */}
                <button
                  type="button"
                  onClick={addToCart}
                  disabled={!repairWork.trim() || !salePriceInput || parseFloat(salePriceInput) <= 0 || !canSell}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer shadow-xs"
                >
                  <PlusCircle size={14} /> {!canSell ? 'Permission Denied' : '+ Add to Bill'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 pt-1 min-w-0 max-w-full">
                {isRepairingCategory && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex w-full sm:w-auto sm:inline-flex items-center bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRepairPosMode('service');
                          setGlobalSearchQuery('');
                          setSelectedProductId('');
                        }}
                        className="flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer text-center"
                      >
                        🔧 Repairing Service Charges
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepairPosMode('parts');
                          setSelectedProductId('');
                        }}
                        className="flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] font-bold bg-blue-600 text-white shadow-xs cursor-pointer text-center"
                      >
                        🔩 Spare Parts (Stock)
                      </button>
                    </div>
                    <span className="text-[9px] text-blue-600 dark:text-blue-400 font-mono">Auto Stock Deduct</span>
                  </div>
                )}

                <div className="bg-slate-50/70 dark:bg-[#090D16]/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 min-w-0 max-w-full">
                  {/* STOCK / INVENTORY SEARCH */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="pos-terminal-search-input"
                      className="block text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold"
                    >
                      Search Stock / Inventory (Name, Model, or Compatibility)
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 min-w-0">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
                        <input
                          id="pos-terminal-search-input"
                          type="text"
                          placeholder="Search stock model or barcode (e.g. Realme C3, Oppo A5s, Battery...)"
                          value={globalSearchQuery}
                          onChange={(e) => {
                            setGlobalSearchQuery(e.target.value);
                            setSelectedProductId('');
                          }}
                          className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                        />
                        {globalSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setGlobalSearchQuery('');
                              setSelectedProductId('');
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            aria-label="Clear stock search"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                      <OcrLensButton
                        compact
                        label="OCR"
                        title="Scan Box / OCR Lens to search matching tempered glass or folder offline"
                        onResult={(res) => {
                          if (res.models.length > 0) {
                            setGlobalSearchQuery(res.models[0]);
                            setFolderOneOffMode(false);
                            setRepairPosMode('parts');
                            setSelectedProductId('');
                            notify(
                              res.models.length > 1
                                ? `OCR searching "${res.models[0]}" (+${res.models.length - 1} more on box)`
                                : `OCR searching "${res.models[0]}"`,
                              'success'
                            );
                          } else {
                            notify('No clear model text found on photo. Try a sharper close-up.', 'warning');
                          }
                        }}
                        onError={(msg) => notify(msg, 'error')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPosBarcodeScanner(true)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                        title="Scan product barcode with camera or USB scanner"
                      >
                        <ScanBarcode size={15} />
                        <span className="hidden sm:inline">Scan</span>
                      </button>
                    </div>
                  </div>

                {/* 1-TAP HORIZONTAL SUB-TAG FILTER CHIPS + OWNER MANAGE TAGS */}
                {!globalSearchQuery &&
                  activeCategoryObj &&
                  ((activeCategoryObj.subTags && activeCategoryObj.subTags.length > 0) ||
                    (isAdmin && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag)) && (
                    <div className="w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPosSubTag('all');
                          setSelectedProductId('');
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold whitespace-nowrap border transition-all shrink-0 cursor-pointer ${
                          selectedPosSubTag === 'all'
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent font-bold'
                            : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                        }`}
                      >
                        All
                      </button>
                      {(activeCategoryObj.subTags || []).map((tag) => {
                        const isTagSelected = selectedPosSubTag.toLowerCase() === tag.toLowerCase();
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              setSelectedPosSubTag(isTagSelected ? 'all' : tag);
                              setSelectedProductId('');
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold whitespace-nowrap border transition-all shrink-0 cursor-pointer ${
                              isTagSelected
                                ? 'bg-blue-600 text-white border-blue-600 font-bold'
                                : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                      {isAdmin && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag && (
                        <button
                          type="button"
                          onClick={() => setSubTagManagerCatKey(activeCategoryObj.key)}
                          className="px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border border-dashed border-amber-400 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 shrink-0 cursor-pointer inline-flex items-center gap-1 ml-auto"
                        >
                          <Tag size={10} />
                          <span>Manage Tags</span>
                        </button>
                      )}
                    </div>
                  )}

              <div className="flex justify-between items-center">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-teal-700 dark:text-teal-300 font-semibold">
                  {globalSearchQuery ? 'Matching Assets' : '3. Choose Stock Asset'}
                </label>
                {globalSearchQuery && (
                  <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">Found {terminalProducts.length} items</span>
                )}
              </div>

              {terminalProducts.length > 0 && terminalProducts.every(p => p.quantity <= 0) && (
                <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 p-2.5 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-400 text-xs font-mono">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>🚨 NO STOCK AVAILABLE!</span>
                </div>
              )}

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {terminalProducts.length === 0 ? (
                  <div className="text-center p-6 bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic">No matching products found.</p>
                    {globalSearchQuery && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Try searching for a different model name or brand.
                      </p>
                    )}
                  </div>
                ) : (
                  terminalProducts.map((p) => {
                    const isSelected = selectedProductId === p.id;
                    const isFolderItem = Boolean(p.isFolder || p.categoryKey === 'folder');
                    const modelTotalStock =
                      isFolderItem && p.variants && p.variants.length > 0
                        ? p.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
                        : p.quantity;
                    return (
                      <div key={p.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(p.id)}
                          className={`w-full p-2.5 rounded-xl flex items-center justify-between text-left transition-all border text-xs active:scale-[0.98] ${
                            isSelected 
                              ? 'bg-[#202636] border-[#5B8DEF] text-slate-900 dark:text-white shadow-md' 
                              : modelTotalStock <= 0
                                ? 'bg-rose-950/5 border-rose-950/20 text-slate-500 dark:text-slate-400 hover:border-rose-900/30'
                                : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-gray-800'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {p.boxCode && (
                                <span className="bg-cyan-50 dark:bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[8.5px] font-mono font-extrabold px-1.5 py-0.5 rounded border border-cyan-200 dark:border-cyan-500/35 uppercase shrink-0">
                                  {p.boxCode}
                                </span>
                              )}
                              <p className="font-semibold truncate text-slate-900 dark:text-white">
                                {isFolderItem ? `${getFolderModelLabel(p)} Folder` : p.name}
                              </p>
                              {p.subTag && (
                                <span className="bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-500/35 shrink-0">
                                  {p.subTag}
                                </span>
                              )}
                              {p.warrantyMonths && p.warrantyMonths > 0 ? (
                                <span className="bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-500/35 shrink-0">
                                  🛡️ {formatWarrantyDuration(p.warrantyMonths)}
                                </span>
                              ) : null}
                              {p.glassType && (
                                <span className="bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[8px] font-mono px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/35 shrink-0">
                                  {p.glassType}
                                </span>
                              )}
                              {p.isCompatibilityMatch && (
                                <span className="bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[8px] font-bold px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-500/35 uppercase tracking-tighter shrink-0">
                                  {p.matchedModel ? `✓ Fits: ${p.matchedModel}` : 'COMPATIBLE'}
                                </span>
                              )}
                            </div>
                            
                            {isFolderItem && p.variants && p.variants.length > 0 && (
                              <div className="flex items-center flex-wrap gap-1 mt-1">
                                {p.variants.map((v, vIdx) => {
                                  const bStock = Math.max(0, Number(v.stock) || 0);
                                  return (
                                    <span
                                      key={vIdx}
                                      className={`text-[8.5px] font-mono px-1.5 py-0.5 rounded border ${
                                        bStock === 0
                                          ? 'bg-slate-50/70 dark:bg-[#111827]/70 text-slate-400 dark:text-slate-500 border-slate-200/70 dark:border-slate-800/70'
                                          : 'bg-white/80 dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                                      }`}
                                    >
                                      {v.quality}: {bStock}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {isFolderItem && p.compatibility && p.compatibility.length > 0 && (
                              <p className="text-[9px] text-teal-700 dark:text-teal-300 font-medium truncate mt-0.5">
                                Fits: {p.primaryModel}, {p.compatibility.join(', ')}
                              </p>
                            )}

                            {!isFolderItem && (p.compatibleModels || (p.compatibility && p.compatibility.length > 0)) && (
                              <p className="text-[9px] text-cyan-300/90 font-medium truncate mt-0.5">
                                Fits: {p.compatibleModels || p.compatibility?.join(', ')}
                              </p>
                            )}

                            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>SKU: {p.sku}</span>
                              <span>|</span>
                              {modelTotalStock <= 0 ? (
                                <span className="text-rose-500 font-bold uppercase tracking-wider bg-rose-50 dark:bg-rose-500/15 px-1 py-0.2 rounded text-[8px] border border-rose-200 dark:border-rose-500/35">OUT OF STOCK</span>
                              ) : (
                                <span className={modelTotalStock < 5 ? 'text-amber-400 font-bold' : ''}>
                                  {isFolderItem ? `Total: ${modelTotalStock}` : `${p.quantity} units left`}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <p className="font-mono font-bold text-teal-700 dark:text-teal-300">{formatCurrency(p.recommendedSellPrice)}</p>
                          </div>
                        </button>

                        {isSelected && p.isCompatibilityMatch && (
                          <div className="mx-2 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 p-2.5 rounded-lg flex items-start gap-2 animate-in fade-in slide-in-from-top-1">
                            <Info size={12} className="text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
                            <p className="text-[10px] text-amber-200 leading-normal">
                              {p.isFolder ? (
                                <>
                                  ⚠️ <strong className="text-slate-900 dark:text-white">Case B Reverse Match:</strong> Dedicated <strong className="text-slate-900 dark:text-white">"{p.matchedModel}"</strong> folder is not in stock. However, the <strong className="text-slate-900 dark:text-white">"{p.primaryModel}"</strong> folder is 100% Compatible.
                                </>
                              ) : (
                                <>
                                  ✓ <strong className="text-slate-900 dark:text-white">Universal Fit Match:</strong> <strong className="text-slate-900 dark:text-white">{p.boxCode ? `Box ${p.boxCode} — ` : ''}{p.name}</strong> fits <strong className="text-slate-900 dark:text-white">"{p.matchedModel}"</strong>.
                                </>
                              )}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
                </div>
            </div>
            )
          )}

          {selectedProduct && (() => {
            const isFolderWithBrands = Boolean(
              (selectedProduct.isFolder || selectedProduct.categoryKey === 'folder') &&
              selectedProduct.variants &&
              selectedProduct.variants.length > 0
            );
            const selectedTotalStock = isFolderWithBrands
              ? selectedProduct.variants!.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
              : selectedProduct.quantity;

            return (
            <div className="bg-slate-50/95 dark:bg-[#090D16]/90 rounded-xl p-3 border border-slate-200 dark:border-slate-800 space-y-2.5">
              {/* Product Specifications & Guardrails (Purchase Cost hidden on counter POS — visible in Inventory only) */}
              {isFolderWithBrands ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 block">
                      {getFolderModelLabel(selectedProduct)} — Tap Brand to Add
                    </span>
                  </div>
                  <span
                    className={`font-mono font-bold shrink-0 ${
                      selectedTotalStock < 5 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Total: {selectedTotalStock}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Recommended Price:</span>
                    <span className="font-mono text-teal-700 dark:text-teal-300 font-semibold">{formatCurrency(selectedProduct.recommendedSellPrice)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">In Stock:</span>
                    <span className={`font-mono font-bold ${selectedProduct.quantity < 5 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'}`}>
                      {selectedProduct.quantity} units
                    </span>
                  </div>
                  {selectedProduct.minSellPrice !== null && selectedProduct.minSellPrice !== undefined && (
                    <div className="col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block">Min Sell Floor:</span>
                      <span className="font-mono text-[#EF4444] font-semibold">{formatCurrency(selectedProduct.minSellPrice)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* SMART INFO FOR DIRECT MATCH (CASE A) */}
              {selectedProduct.isFolder && selectedProduct.compatibility && selectedProduct.compatibility.length > 0 && (
                <div className="bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 rounded-xl p-2.5 flex items-start gap-2.5">
                  <PlusCircle size={14} className="text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                  <div className="text-[10px] leading-relaxed">
                    <span className="text-blue-600 dark:text-blue-400 font-bold uppercase tracking-wider block mb-0.5">Smart Info: Universal Model</span>
                    <p className="text-slate-700 dark:text-slate-300">
                      This folder also fits: <strong className="text-slate-900 dark:text-white">{selectedProduct.compatibility.join(', ')}</strong>. 
                      You can safely use this for these models to reduce dead stock.
                    </p>
                  </div>
                </div>
              )}

              {/* WARRANTY INDICATOR & OPTIONAL SERIAL/IMEI AT POINT OF SALE */}
              {selectedProduct.warrantyMonths && selectedProduct.warrantyMonths > 0 ? (
                <div className="space-y-2">
                  <div className="bg-[#10B981]/15 border border-[#10B981]/35 rounded-xl p-2.5 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                      <span className="text-sm">🛡️</span>
                      <div>
                        <span className="font-semibold block">{formatWarrantyDuration(selectedProduct.warrantyMonths)} Warranty Included</span>
                        <span className="text-[9px] text-slate-500 dark:text-slate-400 block font-mono">Auto-printed on bill &amp; PNG receipt</span>
                      </div>
                    </div>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400 font-bold bg-slate-100/80 dark:bg-[#090D16] px-2 py-1 rounded border border-emerald-200 dark:border-emerald-500/35 text-[10px] shrink-0">
                      Valid till {computeWarrantyExpiry(selectedProduct.warrantyMonths)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[9.5px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Serial / IMEI / Batch No (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. SN123456789 or IMEI (saved for warranty check)"
                      value={saleSerialNumber}
                      onChange={(e) => setSaleSerialNumber(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>
                </div>
              ) : null}

              {/* SIMPLE 1-TAP BRAND PICKER FOR FOLDERS */}
              {isFolderWithBrands ? (
                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                  {selectedProduct.variants!.map((variant, vIdx) => {
                    const inCartCount = cart
                      .filter((c) => c.productId === selectedProduct.id && c.folderVariantIndex === vIdx)
                      .reduce((sum, c) => sum + c.quantity, 0);
                    const remainingStock = Math.max(0, (Number(variant.stock) || 0) - inCartCount);
                    const isDisabled = remainingStock <= 0 || !canSell;
                    return (
                      <button
                        key={vIdx}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleQuickAddFolderBrand(selectedProduct, vIdx)}
                        className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-all ${
                          isDisabled
                            ? 'bg-slate-100/60 dark:bg-[#111827]/50 border-slate-200/70 dark:border-slate-800/70 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                            : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF] active:scale-[0.98] cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`text-xs font-bold truncate ${isDisabled ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}>
                            {variant.quality}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                            Stock: {remainingStock}{inCartCount > 0 ? ` (${inCartCount} in bill)` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`text-xs font-mono font-bold ${isDisabled ? 'text-slate-400 dark:text-slate-500' : 'text-teal-700 dark:text-teal-300'}`}>
                            {formatCurrency(variant.sellingPrice || 0)}
                          </span>
                          {!isDisabled && (
                            <span className="text-[10px] font-mono font-bold px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400">
                              + Add
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  {/* QUANTITY AND SALES PRICE INPUTS */}
                  <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Quantity</label>
                      <input
                        type="number"
                        min="1"
                        max={selectedProduct.quantity}
                        value={saleQty}
                        onChange={(e) => setSaleQty(parseInt(e.target.value) || 0)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Sale Price (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={salePriceInput}
                        onChange={(e) => setSalePriceInput(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                      />
                    </div>
                  </div>

                  {/* REAL-TIME DRAFT VALUES PANEL (Revenue only — keeps purchase cost & margin private from counter view) */}
                  {!isBelowFloor && !isOutOfStock && !isInvalidQty && (
                    <div className="bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/40 rounded-lg p-2 flex justify-between items-center text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Item Total ({saleQty} × {formatCurrency(parseFloat(salePriceInput) || 0)}):</span>
                      <span className="font-mono text-teal-700 dark:text-teal-300 font-bold">{formatCurrency(terminalDraft.revenue)}</span>
                    </div>
                  )}

                  {/* FLOOR SAFEGUARD BARRIER WARNING */}
                  {isBelowFloor && (
                    <div className="bg-gradient-to-r from-red-950/40 to-red-900/20 border border-red-200 dark:border-red-500/35 p-2.5 rounded-lg">
                      <div className="flex gap-2 items-start text-red-700 dark:text-red-400 text-xs">
                        <AlertTriangle className="flex-shrink-0 mt-0.5" size={14} />
                        <div>
                          <p className="font-semibold">Secured Floor Breach Alert</p>
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                            Entered sale price is below the allowed minimum price limit. Please increase the selling price to continue.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* OUT OF STOCK WARNING */}
                  {isOutOfStock && (
                    <div className="bg-amber-950/20 border border-amber-200 dark:border-amber-500/35 p-2.5 rounded-lg">
                      <div className="flex gap-2 items-start text-amber-700 dark:text-amber-400 text-xs">
                        <AlertTriangle className="flex-shrink-0 mt-0.5" size={14} />
                        <div>
                          <p className="font-semibold">Insufficient Deficit Alert</p>
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                            Only {selectedProduct.quantity} units are remaining in stock. You cannot sell {saleQty} units.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ADD TO BILL / CART BUTTON */}
                  <button
                    type="button"
                    onClick={addToCart}
                    disabled={isBelowFloor || isOutOfStock || isInvalidQty || !canSell}
                    className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-[#252C3D] border border-slate-200 dark:border-slate-800 text-teal-700 dark:text-teal-300 font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <PlusCircle size={15} /> {!canSell ? 'Permission Denied' : 'Add Product to Bill'}
                  </button>
                </>
              )}
            </div>
            );
          })()}

          {/* 🛒 CURRENT BILL / CART DISPLAY */}
          {cart.length > 0 && (
            <div id="pos-final-bill-section" className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
              <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-[11px] font-mono uppercase text-teal-700 dark:text-teal-300 font-semibold flex items-center gap-1.5">
                  🛒 Final Bill Items ({cart.length})
                </span>
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-[9px] font-mono text-rose-700 dark:text-rose-400 hover:text-rose-300 uppercase tracking-wider"
                >
                  Clear All
                </button>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div key={item.id} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-2.5 rounded-lg flex justify-between items-center gap-2">
                    <div className="min-w-0 pr-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{item.productName}</p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold shrink-0 ${
                            item.isStockItem
                              ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-500/30'
                              : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-500/30'
                          }`}
                        >
                          {item.isStockItem ? 'Stock' : 'Manual'}
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.quantity} x {formatCurrency(item.unitPrice)} 
                        {item.warrantyMonths ? ` | 🛡️ ${formatWarrantyDuration(item.warrantyMonths)} Warranty` : ''}
                        {item.serialNumber ? ` | SN: ${item.serialNumber}` : ''}
                        {!item.isStockItem && item.dealerPartyId && isAdmin ? ' | Dealer Credit' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono font-bold text-slate-900 dark:text-white text-xs">{formatCurrency(item.quantity * item.unitPrice)}</span>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.id)}
                        className="p-1 text-slate-500 dark:text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        title="Remove Item"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {(() => {
                const cartRevenue = cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
                const cartCost = cart.reduce((sum, item) => sum + (Number(item.purchaseCost) || 0) * item.quantity, 0);
                const cartProfit = Math.round((cartRevenue - cartCost) * 100) / 100;
                const hasAnyCost = cart.some((item) => (Number(item.purchaseCost) || 0) > 0);
                return (
                  <div className="bg-white dark:bg-[#111827] p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-xs space-y-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 dark:text-slate-400">Total Bill Amount:</span>
                      <span className="text-sm font-bold text-teal-700 dark:text-teal-300">
                        {formatCurrency(cartRevenue)}
                      </span>
                    </div>
                    {isAdmin && hasAnyCost && (
                      <div className="flex justify-between items-center pt-1 border-t border-dashed border-slate-200 dark:border-slate-800 text-[10px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          Internal Profit (hidden from receipt) · Cost {formatCurrency(cartCost)}
                        </span>
                        <span className={`font-bold ${cartProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {formatCurrency(cartProfit)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* PAYMENT MODE, CUSTOMER DETAILS & WHATSAPP RECEIPT */}
          {cart.length > 0 && (
            <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              {/* PAYMENT MODE (6 Professional Options incl. Partial + Udhaar) */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-2">
                  💳 Payment Mode
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Partial + Udhaar', 'Store Credit'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setPaymentMode(mode);
                        if (mode !== 'Partial + Udhaar') setPartialPaidInput('');
                      }}
                      className={`py-2 px-1.5 rounded-xl text-[10px] font-semibold text-center transition-all border cursor-pointer ${
                        paymentMode === mode
                          ? mode === 'Partial + Udhaar' || mode === 'Store Credit'
                            ? 'bg-amber-400 border-amber-400 text-[#0F1117] font-bold'
                            : 'bg-teal-600 border-teal-600 text-white shadow-lg shadow-[#2DD4BF]/10 font-bold'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-300 hover:bg-gray-800'
                      }`}
                    >
                      {mode === 'Partial + Udhaar' ? 'Partial / Udhaar' : mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* PARTIAL PAYMENT (JAMA + BAAKI UDHAAR) LIVE BREAKDOWN */}
              {(paymentMode === 'Partial + Udhaar' || paymentMode === 'Store Credit') && (() => {
                const liveTotal = cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
                const livePaid =
                  paymentMode === 'Partial + Udhaar'
                    ? Math.min(liveTotal, Math.max(0, parseFloat(partialPaidInput) || 0))
                    : 0;
                const liveUdhaar = Math.max(0, Math.round((liveTotal - livePaid) * 100) / 100);

                return (
                  <div className="bg-slate-100/80 dark:bg-[#090D16] border border-amber-200 dark:border-amber-500/35 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        {paymentMode === 'Partial + Udhaar'
                          ? 'Jama & Udhaar Split (Part Payment)'
                          : 'Full Udhaar → Auto Khata Book'}
                      </span>
                      {paymentMode === 'Store Credit' && (
                        <button
                          type="button"
                          onClick={() => setPaymentMode('Partial + Udhaar')}
                          className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          + Kuch Jama Mila? Split Karein
                        </button>
                      )}
                    </div>

                    {paymentMode === 'Partial + Udhaar' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Abhi Jama Kiya (Paid Now ₹)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={liveTotal}
                            step="any"
                            placeholder={`e.g. ${Math.round(liveTotal / 2)}`}
                            value={partialPaidInput}
                            onChange={(e) => setPartialPaidInput(e.target.value)}
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Jama Kis Mode Me Mila?
                          </label>
                          <select
                            value={partialPaidMode}
                            onChange={(e) =>
                              setPartialPaidMode(e.target.value as 'Cash' | 'UPI' | 'Card' | 'Bank Transfer')
                            }
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                          >
                            <option value="Cash">Cash (Galla)</option>
                            <option value="UPI">UPI</option>
                            <option value="Card">Card</option>
                            <option value="Bank Transfer">Bank Transfer</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {/* 3-Column Live Summary */}
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 text-center">
                      <div className="bg-white dark:bg-[#111827] rounded-lg p-2 border border-slate-200 dark:border-slate-800">
                        <div className="text-[9px] text-slate-500 dark:text-slate-400 uppercase font-mono">Total Bill</div>
                        <div className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          ₹{liveTotal.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#111827] rounded-lg p-2 border border-emerald-200 dark:border-emerald-500/35">
                        <div className="text-[9px] text-emerald-700 dark:text-emerald-400 uppercase font-mono">Jama (Paid)</div>
                        <div className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          ₹{livePaid.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#111827] rounded-lg p-2 border border-rose-200 dark:border-rose-500/35">
                        <div className="text-[9px] text-rose-700 dark:text-rose-400 uppercase font-mono">Udhaar Baaki</div>
                        <div className="font-mono text-xs font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                          ₹{liveUdhaar.toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Bill banne par <strong className="text-emerald-700 dark:text-emerald-400">₹{livePaid.toLocaleString('en-IN')}</strong> ({partialPaidMode}) aapke Galla/Ledger me aur{' '}
                      <strong className="text-rose-700 dark:text-rose-400">₹{liveUdhaar.toLocaleString('en-IN')}</strong> Khata Book me Udhaar auto-add ho jayega.
                    </p>
                  </div>
                );
              })()}

              {/* CUSTOMER DETAILS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                    👤 Customer Name {(paymentMode === 'Partial + Udhaar' || paymentMode === 'Store Credit') ? '(Khata ke liye Zaroori *)' : ''}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rahul Kumar"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    required={paymentMode === 'Partial + Udhaar' || paymentMode === 'Store Credit'}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                </div>

                {/* WHATSAPP RECEIPT TOGGLE */}
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                    💬 WhatsApp Receipt?
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSendWhatsApp(true)}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        sendWhatsApp
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ✅ Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSendWhatsApp(false);
                        if (paymentMode !== 'Partial + Udhaar' && paymentMode !== 'Store Credit') {
                          setCustomerPhone('');
                        }
                      }}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        !sendWhatsApp
                          ? 'bg-slate-100 dark:bg-slate-800 border-gray-600 text-gray-300'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ❌ No
                    </button>
                  </div>
                </div>
              </div>

              {/* PHONE NUMBER INPUT (Always shown for WhatsApp OR Udhaar / Partial bills) */}
              {(sendWhatsApp || paymentMode === 'Partial + Udhaar' || paymentMode === 'Store Credit') && (
                <div className="bg-[#10B981]/5 border border-dashed border-[#10B981]/30 p-3 rounded-xl space-y-2 animate-fadeIn">
                  <label className="block text-[10px] font-mono uppercase text-teal-700 dark:text-teal-300 font-semibold">
                    📱 Customer Mobile Number {sendWhatsApp ? '(WhatsApp *)' : '(Khata Match / Reminder ke liye)'}
                  </label>
                  <div className="flex">
                    <span className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
                      +91
                    </span>
                    <input
                      type="tel"
                      pattern="[0-9]{10}"
                      placeholder="Enter 10-digit mobile number"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    />
                  </div>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400">
                    {paymentMode === 'Partial + Udhaar' || paymentMode === 'Store Credit'
                      ? 'Number dalne par Khata Book me purane customer se auto-match hoga aur WhatsApp Udhaar reminder chalega.'
                      : `Entering a 10-digit number will let you trigger WhatsApp delivery for ${resolvedShop.shopName}.`}
                  </p>
                </div>
              )}

              {/* NOTES */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">POS Checkout Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Regular client, extra packing discount, etc."
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>

              {/* FINAL SALE SUBMIT BUTTON */}
              <button
                type="submit"
                className="w-full bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] font-semibold text-xs uppercase tracking-wider py-2.5 rounded-xl transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 shadow-lg shadow-[#2DD4BF]/10 cursor-pointer"
              >
                <CheckCircle2 size={15} /> PROCESS BILL (₹{cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)})
              </button>
            </div>
          )}

          {/* COMPACT INLINE POST-BILL ACTION BAR (NO SEPARATE FULL-SCREEN MODAL) */}
          {cart.length === 0 && receiptDetails && (() => {
            const isDue = typeof receiptDetails.balanceDue === 'number' && receiptDetails.balanceDue > 0;
            const handleSendInlineWhatsApp = () => {
              let cleanDigits = modalPhone.replace(/\D/g, '');
              if (cleanDigits.startsWith('0091') && cleanDigits.length === 14) {
                cleanDigits = cleanDigits.slice(4);
              } else if (cleanDigits.startsWith('91') && cleanDigits.length === 12) {
                cleanDigits = cleanDigits.slice(2);
              } else if (cleanDigits.startsWith('0') && cleanDigits.length === 11) {
                cleanDigits = cleanDigits.slice(1);
              }
              if (cleanDigits.length !== 10) {
                setInlinePhoneError('Enter a 10-digit WhatsApp number to send directly.');
                inlinePhoneInputRef.current?.focus();
                notify('Please enter a valid 10-digit WhatsApp number first.', 'warning');
                return;
              }
              setInlinePhoneError('');
              const fullFormattedBillText = buildSaleWhatsAppReceipt(receiptDetails, resolvedShop, receiptLang);
              const waUrl = `https://wa.me/91${cleanDigits}?text=${encodeURIComponent(fullFormattedBillText)}`;
              window.open(waUrl, '_blank', 'noopener,noreferrer');
            };
            const handleDownloadReceiptPng = async () => {
              setIsDownloadingReceiptPng(true);
              try {
                const safeId = receiptDetails.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                await downloadElementAsPng({
                  elementId: 'shivaji-receipt-card',
                  fileName: `Shivaji_Mobile_${safeId}.png`,
                  pixelRatio: 3,
                  backgroundColor: '#F7F5F0'
                });
                notify('Bill PNG downloaded!', 'success');
              } catch (err: any) {
                notify(err?.message || 'Could not download bill image.', 'error');
              } finally {
                setIsDownloadingReceiptPng(false);
              }
            };
            return (
              <div
                id="pos-inline-receipt-bar"
                className="bg-slate-50/95 dark:bg-[#090D16]/90 border border-emerald-200 dark:border-emerald-500/35 rounded-xl p-3.5 space-y-2.5 animate-fadeIn"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                      Bill #{receiptDetails.id} · ₹{Math.round(receiptDetails.totalPrice).toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                        isDue
                          ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400'
                          : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isDue ? `DUE ₹${Math.round(receiptDetails.balanceDue || 0).toLocaleString('en-IN')}` : 'PAID'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptDetails(null);
                      setModalPhone('');
                      setInlinePhoneError('');
                      setCustomReceiptText('');
                    }}
                    className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    New Bill / Done
                  </button>
                </div>

                {/* Small Inline +91 Phone Input */}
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
                      value={modalPhone}
                      aria-invalid={Boolean(inlinePhoneError)}
                      onChange={(e) => {
                        setModalPhone(e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 16));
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

                {/* Compact Single-Row Action Bar: Send WhatsApp + Download PNG Icon */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSendInlineWhatsApp}
                    className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all shadow-md shadow-emerald-500/15 cursor-pointer"
                  >
                    <MessageCircle size={15} className="shrink-0" />
                    <span>Send WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadReceiptPng}
                    disabled={isDownloadingReceiptPng}
                    title="Download Bill PNG"
                    aria-label="Download Bill PNG"
                    className="w-10 h-10 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl flex items-center justify-center active:scale-95 transition-all disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {isDownloadingReceiptPng ? (
                      <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Download size={16} />
                    )}
                  </button>
                </div>
              </div>
            );
          })()}
        </form>
      </div>

      {/* SYSTEM LOW-STOCK DEFICIT FLAGS */}
      {stats.lowStockItems.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-amber-200 dark:border-amber-500/35 p-4 rounded-2xl">
          <div className="flex items-center justify-between gap-2 mb-3 text-amber-700 dark:text-amber-400">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle size={16} className="shrink-0" />
              <h4 className="font-display font-bold text-sm truncate">Inventory Critical Restock Needed</h4>
            </div>
            <span className="text-[11px] font-mono font-bold shrink-0">
              {stats.lowStockItems.length} {stats.lowStockItems.length === 1 ? 'item' : 'items'}
            </span>
          </div>
          <div className="space-y-2.5 max-h-[142px] overflow-y-auto overscroll-contain pr-1">
            {stats.lowStockItems.map((p) => {
              const cat = categories.find(c => c.key === p.categoryKey);
              return (
                <div key={p.id} className="bg-slate-100/80 dark:bg-[#090D16] rounded-xl p-3 border border-amber-500/10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div 
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{ background: `linear-gradient(135deg, ${cat?.gradientFrom || '#333'}, ${cat?.gradientTo || '#555'})` }}
                    >
                      <CategoryIcon name={cat?.icon || 'Layers'} className="text-white" size={14} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{p.name}</p>
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        SKU: {p.sku}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs text-amber-700 dark:text-amber-400 font-mono font-bold block">{p.quantity} left</span>
                    <button
                      onClick={() => {
                        // Switch active view to Inventory tab
                        setActiveTab('inventory');
                        // Prepopulate the edit product state
                        if (setSelectedProductForEdit) {
                          setSelectedProductForEdit(p);
                        }
                      }}
                      className="text-[10px] text-blue-600 dark:text-blue-400 font-mono underline hover:text-[#2DD4BF] active:scale-95 transition-all cursor-pointer"
                    >
                      Restock Asset
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </div>
      </div>

      {/* CATEGORY-WISE KAMAI & SALES REPORT (BOTTOM OF HOME) */}
      <CategorySalesBreakdown
        transactions={transactions}
        products={products}
        categories={categories}
        isAdmin={isAdmin}
        formatCurrency={formatCurrency}
      />

      {/* 🛡️ SHIVAJI TECH SOLUTIONS WARRANTY CLAIM RECEIPT POP-UP */}
      {showClaimReceiptModal && claimReceiptDetails && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111827] border-2 border-amber-200 dark:border-amber-500/35 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl relative animate-fadeIn text-slate-900 dark:text-white">
            {/* Close */}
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

            {/* Header */}
            <div className="text-center pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-lg tracking-tight uppercase">{resolvedShop.shopName}</h3>
              <p className="text-xs text-amber-700 dark:text-amber-400 font-mono mt-1">🛡️ Warranty Exchange Successful</p>
            </div>

            {/* Quick Summary Box */}
            <div className="bg-slate-100/80 dark:bg-[#090D16] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Customer Name (ग्राहक):</span>
                <span className="font-semibold text-slate-900 dark:text-white">{claimReceiptDetails.customerName || 'Walk-in Customer'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Swapped Product (सामान):</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">{claimReceiptDetails.productName}</span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-300">
                <span className="text-slate-500 dark:text-slate-400">Defect Reason (कारण):</span>
                <span className="font-semibold italic truncate max-w-[180px]">{claimReceiptDetails.reason}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5 text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                <span>Swap Fee (बदलाव शुल्क):</span>
                <span className="font-mono text-[14px]">₹0 (Complimentary)</span>
              </div>
            </div>

            {/* Editable Phone Input Section inside the Modal */}
            <div className="space-y-1.5 bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <label className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400 font-mono uppercase tracking-wider">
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
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">You can edit the customer's phone number here before sending!</p>
            </div>

            {/* PRIMARY DIRECT WHATSAPP IMAGE SHARE + SECONDARY SHARE FILE + TEXT */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  disabled={isCopyingImage}
                  onClick={() => {
                    const shortSwapSummary = `🛡️ *${resolvedShop.shopName}* — Warranty Exchange\n👤 ${claimReceiptDetails.customerName || 'Valued Customer'} | Item: ${claimReceiptDetails.productName} | Fee: ₹0 (Complimentary). Thank you!`;
                    handleCopyReceiptAndWhatsApp(
                      'shivaji-claim-receipt-card',
                      modalPhone,
                      shortSwapSummary,
                      'Shivaji_Warranty_Exchange'
                    );
                  }}
                  className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-md shadow-emerald-500/15 disabled:opacity-50 cursor-pointer"
                >
                  {isCopyingImage ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin shrink-0"></div>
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
                  disabled={isCopyingImage}
                  onClick={() =>
                    handleSystemShareReceipt(
                      'shivaji-claim-receipt-card',
                      claimReceiptText,
                      'Shivaji_Warranty_Exchange'
                    )
                  }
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
                onClick={async () => {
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
                  const waUrl = buildWhatsAppTextUrl(targetPhone, claimReceiptText);
                  openSafeUrl(waUrl);
                  setShowClaimReceiptModal(false);
                  setClaimReceiptText('');
                  setClaimReceiptDetails(null);
                }}
                className="w-full bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-slate-700 cursor-pointer"
              >
                <MessageCircle size={14} className="text-[#25D366] shrink-0" />
                <span>Send as Text Only</span>
              </button>

              {/* PRINT PDF */}
              <button
                type="button"
                onClick={() => handlePrintClaimReceipt(claimReceiptDetails)}
                className="w-full bg-[#1F2937] hover:bg-gray-700 text-gray-300 border border-gray-850 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <Printer size={13} /> Print Swap Receipt (PDF) 🖨️
              </button>
            </div>

            {/* Instruction Toast if successfully copied */}
            {copySuccessNotification && (
              <div className="bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 p-2.5 rounded-xl text-[11px] leading-snug animate-fadeIn">
                <strong>💡 Quick Tip:</strong> {copySuccessNotification}
              </div>
            )}

            {/* ADVANCED CUSTOMIZATION OPTION (Hidden by default to keep clean) */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedText(!showAdvancedText)}
                className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 font-mono transition-all"
              >
                {showAdvancedText ? '▼ Hide Message Editor' : '▶ Edit WhatsApp Message Text (मेसेज बदलें)'}
              </button>
              
              {showAdvancedText && (
                <div className="space-y-1.5 mt-2 animate-fadeIn">
                  <textarea
                    value={claimReceiptText}
                    onChange={(e) => setClaimReceiptText(e.target.value)}
                    rows={4}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    placeholder="Customize your warranty claim receipt before sending..."
                  />
                </div>
              )}
            </div>

            {/* SKIP/CLOSE BUTTON */}
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowClaimReceiptModal(false);
                  setClaimReceiptText('');
                  setClaimReceiptDetails(null);
                }}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline font-medium transition-colors"
              >
                Close & Skip Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BRANDED RECEIPT IMAGE TEMPLATES (#shivaji-receipt-card) FOR PNG SHARE */}
      {/* ==================================================================== */}
      {receiptDetails && (() => {
        const rawItems =
          receiptDetails.items && receiptDetails.items.length > 0
            ? receiptDetails.items
            : [
                {
                  productName: receiptDetails.productName,
                  quantity: receiptDetails.quantity,
                  unitPrice: receiptDetails.unitPrice,
                  warrantyMonths: receiptDetails.warrantyMonths,
                  warrantyExpiry: receiptDetails.warrantyExpiry
                }
              ];
        const lineItems = rawItems.map((it) => {
          const warrantyText = formatWarrantyRange(
            it.warrantyMonths,
            receiptDetails.date,
            it.warrantyExpiry
          );
          return {
            description: it.productName,
            quantity: it.quantity,
            rate: it.unitPrice,
            warrantyText: warrantyText || undefined,
            subtext: it.serialNumber ? `SN: ${it.serialNumber}` : undefined,
            amount: Math.round(it.quantity * it.unitPrice * 100) / 100
          };
        });
        const hasAnyWarranty = lineItems.some((it) => Boolean(it.warrantyText));
        const subtotal = lineItems.reduce((sum, i) => sum + i.amount, 0);
        const paidAmt =
          receiptDetails.paidAmount !== undefined
            ? receiptDetails.paidAmount
            : receiptDetails.totalPrice;
        const balDue =
          receiptDetails.balanceDue !== undefined
            ? receiptDetails.balanceDue
            : Math.max(0, receiptDetails.totalPrice - paidAmt);

        return (
          <BrandedReceiptCard
            id="shivaji-receipt-card"
            offscreen
            shopProfile={resolvedShop}
            brandingSettings={brandingSettings}
            data={{
              documentType: 'INVOICE',
              referenceId: receiptDetails.id,
              date: receiptDetails.date,
              customerName: receiptDetails.customerName || 'Walk-in Customer',
              customerPhone: modalPhone || receiptDetails.customerPhone,
              statusLabel: balDue <= 0 ? 'PAID' : paidAmt > 0 ? 'PARTIAL DUE' : 'DUE',
              statusTone: balDue <= 0 ? 'paid' : 'due',
              paymentMode: receiptDetails.paymentMode,
              items: lineItems,
              subtotal: subtotal > 0 ? subtotal : receiptDetails.totalPrice,
              totalPayable: receiptDetails.totalPrice,
              paidAmount: paidAmt,
              balanceDue: balDue,
              hasWarranty: hasAnyWarranty
            }}
          />
        );
      })()}

      {claimReceiptDetails && (
        <BrandedReceiptCard
          id="shivaji-claim-receipt-card"
          offscreen
          shopProfile={resolvedShop}
          brandingSettings={brandingSettings}
          data={{
            documentType: 'WARRANTY SLIP',
            referenceId: `SWAP-${Date.now().toString().slice(-6)}`,
            date: claimReceiptDetails.date,
            customerName: claimReceiptDetails.customerName || 'Walk-in Customer',
            customerPhone: modalPhone || claimReceiptDetails.customerPhone,
            statusLabel: 'EXCHANGED',
            statusTone: 'paid',
            paymentMode: 'Warranty Replacement',
            items: [
              {
                description: claimReceiptDetails.productName,
                subtext: `Reason: ${claimReceiptDetails.reason}`,
                amount: 0
              }
            ],
            subtotal: 0,
            totalPayable: 0,
            paidAmount: 0,
            balanceDue: 0,
            warrantyNote: 'Defective unit verified and swapped with a fresh retail unit.'
          }}
        />
      )}
      {/* HOME QUICK DELIVER & BILL MODAL FOR READY REPAIR JOBS */}
      {homeDeliverJob && (() => {
        const finalNum = Math.max(0, Number(homeDeliverFinalCost) || 0);
        const advNum = Math.max(0, Number(homeDeliverJob.advancePaid) || 0);
        const balNum = Math.max(0, finalNum - advNum);
        const paidNowNum =
          homeDeliverMode === 'Partial + Udhaar'
            ? Math.min(balNum, Math.max(0, Number(homeDeliverPartialPaid) || 0))
            : homeDeliverMode === 'Store Credit'
            ? 0
            : balNum;
        const udhaarNum = Math.max(0, Math.round((balNum - paidNowNum) * 100) / 100);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
            onClick={() => setHomeDeliverJob(null)}
          >
            <form
              onSubmit={handleConfirmHomeRepairBill}
              className="w-full max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div>
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    Deliver &amp; Bill — {homeDeliverJob.jobToken}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {homeDeliverJob.customerName} · {homeDeliverJob.deviceBrand} {homeDeliverJob.deviceModel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHomeDeliverJob(null)}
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
                      value={homeDeliverFinalCost}
                      onChange={(e) => setHomeDeliverFinalCost(e.target.value)}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={homeDeliverMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as
                          | 'Cash'
                          | 'UPI'
                          | 'Card'
                          | 'Bank Transfer'
                          | 'Partial + Udhaar'
                          | 'Store Credit';
                        setHomeDeliverMode(nextMode);
                        if (nextMode !== 'Partial + Udhaar') setHomeDeliverPartialPaid('');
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

                {homeDeliverMode === 'Partial + Udhaar' && (
                  <div className="grid grid-cols-2 gap-3 bg-slate-100/80 dark:bg-[#090D16] border border-amber-200 dark:border-amber-500/35 rounded-xl p-3">
                    <div>
                      <label className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300 mb-1">
                        Abhi Jama Kiya (Paid Now ₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={balNum}
                        placeholder={`e.g. ${Math.round(balNum / 2)}`}
                        value={homeDeliverPartialPaid}
                        onChange={(e) => setHomeDeliverPartialPaid(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Jama Mode
                      </label>
                      <select
                        value={homeDeliverPartialMode}
                        onChange={(e) =>
                          setHomeDeliverPartialMode(
                            e.target.value as 'Cash' | 'UPI' | 'Card' | 'Bank Transfer'
                          )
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

                <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Final Repair Charge</span>
                    <span className="font-mono text-slate-900 dark:text-white tabular-nums">
                      ₹{finalNum.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Advance Already Paid</span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                      - ₹{advNum.toLocaleString('en-IN')}
                    </span>
                  </div>
                  {homeDeliverMode === 'Partial + Udhaar' && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>Abhi Jama ({homeDeliverPartialMode})</span>
                      <span className="font-mono tabular-nums">
                        - ₹{paidNowNum.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 flex justify-between font-bold text-sm">
                    <span className="text-slate-900 dark:text-white">
                      {udhaarNum > 0 ? 'Udhaar Baaki (Khata Book)' : 'Net Balance to Collect'}
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        udhaarNum > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-teal-700 dark:text-teal-300'
                      }`}
                    >
                      ₹{(udhaarNum > 0 ? udhaarNum : balNum).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Delivery / Warranty Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={homeDeliverNotes}
                    onChange={(e) => setHomeDeliverNotes(e.target.value)}
                    placeholder="e.g. 1 month folder testing warranty"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 focus:border-blue-500 dark:focus:border-blue-400 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
                  />
                </div>

                {/* WHATSAPP RECEIPT TOGGLE (Same as Quick Sales Terminal POS) */}
                <div className="space-y-2">
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
                    💬 WhatsApp Receipt?
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setHomeDeliverSendWhatsApp(true)}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        homeDeliverSendWhatsApp
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ✅ Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setHomeDeliverSendWhatsApp(false)}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        !homeDeliverSendWhatsApp
                          ? 'bg-slate-100 dark:bg-slate-800 border-gray-600 text-gray-300'
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ❌ No
                    </button>
                  </div>

                  {(homeDeliverSendWhatsApp ||
                    homeDeliverMode === 'Partial + Udhaar' ||
                    homeDeliverMode === 'Store Credit') && (
                    <div className="bg-[#10B981]/5 border border-dashed border-[#10B981]/30 p-3 rounded-xl space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase text-teal-700 dark:text-teal-300 font-semibold">
                        📱 Customer Mobile Number {homeDeliverSendWhatsApp ? '(WhatsApp *)' : '(Khata Match)'}
                      </label>
                      <div className="flex">
                        <span className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 border-r-0 rounded-l-xl px-3 py-2 text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center">
                          +91
                        </span>
                        <input
                          type="tel"
                          pattern="[0-9]{10}"
                          placeholder="Enter 10-digit mobile number"
                          value={homeDeliverPhone}
                          onChange={(e) => setHomeDeliverPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          required={homeDeliverSendWhatsApp}
                          className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-r-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                        />
                      </div>
                      <p className="text-[9px] text-slate-500 dark:text-slate-400">
                        {homeDeliverJob.customerPhone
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
                      checked={homeDeliverPrint}
                      onChange={(e) => setHomeDeliverPrint(e.target.checked)}
                      className="accent-[#2DD4BF]"
                    />
                    <span>Auto-Print Thermal Bill</span>
                  </label>
                  {homeDeliverPrint && (
                    <div className="flex items-center gap-1">
                      {(['58mm', '80mm'] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setHomeDeliverPaperWidth(w)}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                            homeDeliverPaperWidth === w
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

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-white dark:bg-[#111827] shrink-0">
                <button
                  type="button"
                  onClick={() => setHomeDeliverJob(null)}
                  className="px-3.5 py-2 rounded-lg bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                >
                  {homeDeliverSendWhatsApp ? 'Confirm & Open Bill Receipt' : 'Confirm & Post Bill'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <BarcodeScannerModal
        isOpen={showPosBarcodeScanner}
        onClose={() => setShowPosBarcodeScanner(false)}
        onScanSuccess={(code) => {
          const normalized = code.trim().toLowerCase();
          const exactMatch = products.find(
            (p) => (p.sku || '').trim().toLowerCase() === normalized
          );
          if (exactMatch) {
            setGlobalSearchQuery('');
            setFolderOneOffMode(false);
            setRepairPosMode('parts');
            setActiveCategoryKey(exactMatch.categoryKey);
            setSelectedProductId(exactMatch.id);
            setSaleQty(1);
            if (exactMatch.recommendedSellPrice) {
              setSalePriceInput(String(exactMatch.recommendedSellPrice));
            }
            setSaleSuccessMessage(`Barcode matched: ${exactMatch.name} (SKU: ${exactMatch.sku})`);
            window.setTimeout(() => setSaleSuccessMessage(''), 3500);
          } else {
            setGlobalSearchQuery(code.trim());
            setFolderOneOffMode(false);
            setRepairPosMode('parts');
            setSelectedProductId('');
          }
        }}
        title="Scan Product Barcode (POS)"
        helperText="Exact SKU matches auto-select the product for instant billing."
      />

      {isAdmin && addNewCategory && updateCategory && deleteCategory && (
        <CategoryManagerModal
          isOpen={isCategoryManagerOpen}
          onClose={() => setIsCategoryManagerOpen(false)}
          categories={categories}
          products={products}
          onAddCategory={addNewCategory}
          onUpdateCategory={updateCategory}
          onDeleteCategory={deleteCategory}
          onOpenSubTags={(cat) => {
            setIsCategoryManagerOpen(false);
            setSubTagManagerCatKey(cat.key);
          }}
        />
      )}

      {isAdmin && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag && (
        <SubTagManagerModal
          category={subTagManagerCategory}
          products={products}
          onClose={() => setSubTagManagerCatKey(null)}
          onAddSubTag={addCategorySubTag}
          onRenameSubTag={renameCategorySubTag}
          onDeleteSubTag={deleteCategorySubTag}
        />
      )}
    </div>
  );
};
