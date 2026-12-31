export interface Category {
  key: string;
  name: string;
  icon: string; // lucide icon name
  gradientFrom: string;
  gradientTo: string;
  subTags?: string[];
  isServiceOnly?: boolean;
  sortOrder?: number;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export interface FolderVariant {
  quality: string; // Folder brand / quality name (e.g. Moxey, Bazwad, ST, Diamond, KDM, or legacy OG/Incell)
  color?: string;
  costPrice: number;
  sellingPrice: number;
  stock: number;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  categoryKey: string;
  quantity: number;
  purchaseCost: number; // For non-folder items or legacy
  minSellPrice: number | null; 
  recommendedSellPrice: number;
  lastUpdated: string;
  warrantyMonths?: number;
  defectiveQuantity?: number;
  userId?: string;
  shopId?: string;
  createdBy?: string;
  
  // Folder Specific Fields
  isFolder?: boolean;
  brand?: string;
  primaryModel?: string;
  variants?: FolderVariant[];
  compatibility?: string[]; // Array of compatible models

  // Universal Fitting / Tempered Glass & Rack Fields
  boxCode?: string; // e.g. "TG-01", "TG-02"
  glassType?: string; // e.g. "OG / SuperX ESD (Anti-Static)"
  compatibleModels?: string; // Comma-separated model list from glass box

  // Dynamic Sub-Tag / Type (e.g. "Charger", "Data Cable", "PCB / CC Board", "OTG")
  subTag?: string;
}

export const WARRANTY_OPTIONS = [
  { value: 0, label: 'No Warranty', hindi: 'कोई वारंटी नहीं' },
  { value: 0.5, label: '15 Days', hindi: '15 दिन' },
  { value: 1, label: '1 Month', hindi: '1 महीना' },
  { value: 3, label: '3 Months', hindi: '3 महीने' },
  { value: 6, label: '6 Months', hindi: '6 महीने' },
  { value: 12, label: '1 Year', hindi: '1 साल' }
] as const;

export function addWarrantyDuration(fromDate: Date, months: number): Date {
  const end = new Date(fromDate.getTime());
  if (months === 0.5) {
    end.setDate(end.getDate() + 15);
  } else if (months > 0 && months < 1) {
    end.setDate(end.getDate() + Math.round(months * 30));
  } else {
    const wholeMonths = Math.floor(months);
    const extraDays = Math.round((months - wholeMonths) * 30);
    end.setMonth(end.getMonth() + wholeMonths);
    if (extraDays > 0) {
      end.setDate(end.getDate() + extraDays);
    }
  }
  return end;
}

export function formatWarrantyDuration(months?: number): string {
  const m = Number(months) || 0;
  if (m <= 0) return 'No Warranty';
  if (m === 0.5) return '15 Days';
  if (m > 0 && m < 1) return `${Math.round(m * 30)} Days`;
  if (m === 12) return '1 Year';
  if (m === 1) return '1 Month';
  return `${m} Months`;
}

export function formatWarrantyBadge(months?: number, expiry?: string): string {
  const m = Number(months) || 0;
  const cleanExp = (expiry || '').trim();
  if (m > 0 && cleanExp) {
    return `${formatWarrantyDuration(m)} Warranty — Valid till ${cleanExp}`;
  }
  if (cleanExp) {
    return `Warranty Valid till ${cleanExp}`;
  }
  if (m > 0) {
    return `${formatWarrantyDuration(m)} Warranty`;
  }
  return '';
}

function parseReceiptDate(input?: string | Date): Date {
  if (input instanceof Date && !isNaN(input.getTime())) return new Date(input.getTime());
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed) {
      const direct = new Date(trimmed);
      if (!isNaN(direct.getTime())) return direct;
      // Handle strings like "25 Dec 2026, 01:30 pm" or "25/12/2026"
      const datePart = trimmed.split(',')[0].trim();
      const parsedPart = new Date(datePart);
      if (!isNaN(parsedPart.getTime())) return parsedPart;
      const dmy = datePart.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      if (dmy) {
        const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
        if (!isNaN(d.getTime())) return d;
      }
    }
  }
  return new Date();
}

function formatWarrantyShortDate(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleString('en-US', { month: 'short' });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatWarrantyRange(
  months?: number,
  billDate?: string | Date,
  expiry?: string,
  lang: 'en' | 'hi' = 'en'
): string {
  const m = Number(months) || 0;
  const cleanExp = (expiry || '').trim();
  if (m <= 0 && !cleanExp) return '';

  const start = parseReceiptDate(billDate);
  const startStr = formatWarrantyShortDate(start);

  let endStr = '';
  if (cleanExp) {
    const parsedExp = new Date(cleanExp);
    endStr = !isNaN(parsedExp.getTime()) ? formatWarrantyShortDate(parsedExp) : cleanExp.replace(/,/g, '');
  } else if (m > 0) {
    endStr = formatWarrantyShortDate(addWarrantyDuration(start, m));
  }

  if (lang === 'hi') {
    if (m > 0 && endStr) {
      const hiDur =
        m === 0.5
          ? '15 दिन'
          : m > 0 && m < 1
            ? `${Math.round(m * 30)} दिन`
            : m === 12
              ? '1 साल'
              : m === 1
                ? '1 माह'
                : `${m} माह`;
      return `वारंटी: ${hiDur} (${startStr} – ${endStr})`;
    }
    if (endStr) return `वारंटी: ${endStr} तक`;
    return '';
  }

  if (m > 0 && endStr) {
    return `Warranty: ${formatWarrantyDuration(m)} (${startStr} – ${endStr})`;
  }
  if (endStr) {
    return `Warranty: Valid till ${endStr}`;
  }
  return `Warranty: ${formatWarrantyDuration(m)}`;
}

export function computeWarrantyExpiry(months?: number, fromDate: Date = new Date()): string | undefined {
  const m = Number(months) || 0;
  if (m <= 0) return undefined;
  const d = addWarrantyDuration(fromDate, m);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function extractSerialNumber(notes?: string): string {
  const raw = (notes || '').trim();
  if (!raw) return '';
  const match = raw.match(/(?:\b(?:New\s+)?(?:SN|Serial(?:\s*No)?|IMEI|Batch(?:\s*No)?)\s*[:#=-]\s*)([A-Za-z0-9._/-]+)/i);
  return match ? match[1].trim() : '';
}

export function getWarrantyStatus(
  expiry?: string,
  months?: number,
  saleDate?: string
): { isExpired: boolean; daysRemaining: number; expiryLabel: string } | null {
  const cleanExp = (expiry || '').trim();
  const m = Number(months) || 0;
  if (!cleanExp && m <= 0) return null;

  let expDate: Date;
  if (cleanExp) {
    expDate = parseReceiptDate(cleanExp);
  } else {
    expDate = addWarrantyDuration(parseReceiptDate(saleDate), m);
  }
  expDate.setHours(0, 0, 0, 0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffTime = expDate.getTime() - today.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return {
    isExpired: daysRemaining < 0,
    daysRemaining,
    expiryLabel: formatWarrantyShortDate(expDate)
  };
}

export const MOBILE_BRANDS = [
  'Samsung', 'Vivo', 'Oppo', 'Realme', 'Xiaomi', 'Apple', 'OnePlus', 'Infinix', 'Tecno', 'Itel', 'Motorola', 'Google'
];

export const FOLDER_QUALITIES = ['OG', 'Incell', 'TFT', 'AMOLED', 'Copy'] as const;

export const GLASS_TYPES = [
  'OG / SuperX ESD (Anti-Static)',
  'Normal D+ / 2.5D Clear',
  'Matte / Gaming ESD',
  'Privacy Anti-Spy',
  'UV Curved / Membrane',
  'Camera Lens Protector',
  'Other'
] as const;

export type UserRole = 'ADMIN' | 'OWNER' | 'MANAGER' | 'SALES_STAFF' | 'VIEWER';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  permissions: {
    canManageInventory: boolean;
    canProcessSales: boolean;
    canViewReports: boolean;
    canManageUsers: boolean;
    canAccessMarketing: boolean;
  };
  createdAt: string;
}

export type ZeroTrustRole = 'owner' | 'staff';

export interface AllowedStaffMember {
  name: string;
  email: string;
  role: 'staff';
  active: boolean;
  addedAt: string;
  addedBy?: string;
}

export interface Transaction {
  id: string;
  type: 'procurement' | 'sale' | 'warranty_claim'; // 'procurement' = Inbound, 'sale' = Outbound, 'warranty_claim' = Defective swap
  productId: string;
  productName: string;
  categoryKey: string;
  quantity: number;
  unitPrice: number; // Purchase price for procurement, actual sale price, or 0 for replacement
  date: string;
  notes?: string;
  paymentMode?: string;      // 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Store Credit'
  customerPhone?: string;    // Customer WhatsApp/Mobile Number
  customerName?: string;     // Customer name
  warrantyMonths?: number;   // Warranty period in months at time of sale
  warrantyExpiry?: string;   // Calculated warranty end date
  frpRecordId?: string;      // Linked FRP / Software register entry ID
  frpTokenNo?: string;       // Linked FRP Token number (e.g. FRP-1001)
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export type CustomerType = 'direct_customer' | 'other_shop';

export type FrpWorkType = 
  | 'FRP Unlock' 
  | 'Google Account Bypass' 
  | 'Mi Account Unlock' 
  | 'Pattern / PIN / Password Unlock' 
  | 'Flashing / Bootloop Repair' 
  | 'Apple ID / iCloud Bypass'
  | 'Network / Country Unlock'
  | 'Hardware ISP Pinout'
  | 'Other Software Work';

export type BillStatus = 
  | 'bill_available' 
  | 'original_box_available' 
  | 'aadhar_card_proof'
  | 'voter_id_proof'
  | 'driving_license_proof'
  | 'shop_dealer_no_id'
  | 'no_bill_forgot_pattern' 
  | 'second_hand_purchase' 
  | 'other';

export type IdProofType = 'No ID (Shop Dealer)' | 'Aadhaar Card' | 'Driving License' | 'Voter ID' | 'PAN Card' | 'Passport';

export type DocumentProofType = 'Aadhaar Card' | 'Mobile Purchase Bill' | 'Both (Aadhaar + Bill)' | 'No';

export interface FrpAttachmentItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  docType: DocumentProofType;
}

export interface FrpRecord {
  id: string;
  tokenNo: string; // e.g. "FRP-1001"
  date: string;
  
  // Customer & Source Identity
  customerType: CustomerType;
  customerName: string;
  customerMobile: string;
  customerAadhar: string; // 12-digit Aadhaar
  customerAddress?: string;
  idProofType?: IdProofType;
  idProofNumber?: string;
  customerPhotoUrl?: string;
  
  // If Other Shop / Dealer
  shopName?: string;
  shopkeeperName?: string;
  shopkeeperMobile?: string;
  
  // Mobile / Hardware Technical Info
  mobileBrand: string;
  modelName: string;
  basebandVersion?: string; // बेस-बैंड वर्जन
  androidVersion?: string;
  imei1: string; // 15-digit IMEI 1
  imei2?: string; // 15-digit IMEI 2
  serialNumber?: string;
  billStatus: BillStatus;
  documentProofType?: DocumentProofType;
  
  // Job & Security Details
  workType: FrpWorkType | string;
  charge: number; // ₹ Fees
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Pending';
  status: 'Completed' | 'In-Progress' | 'Suspicious / Rejected';
  technicianNotes?: string;
  
  // Legal & Police Undertaking
  declarationAccepted: boolean;
  verifiedBy?: string;

  // Lightweight Google Drive & Google Sheets Sync Metadata (no base64 in Firestore)
  fileUrl?: string;
  slipDriveUrl?: string;
  docDriveUrl?: string;
  docDriveUrls?: string[];
  sheetUrl?: string;
  driveSyncStatus?: 'synced' | 'pending' | 'failed';
  driveSyncError?: string;
  driveFileName?: string;
  
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

// Clean 9 Master Categories with pre-seeded Sub-Tags (safe migration preserves all legacy items)
export const DEFAULT_CATEGORIES: Category[] = [
  {
    key: 'folder',
    name: 'Folder & Display',
    icon: 'Smartphone',
    gradientFrom: '#5B8DEF',
    gradientTo: '#2DD4BF',
    subTags: [],
    sortOrder: 1
  },
  {
    key: 'tempered_glass',
    name: 'Tempered Glass',
    icon: 'Shield',
    gradientFrom: '#06B6D4',
    gradientTo: '#3B82F6',
    subTags: [],
    sortOrder: 2
  },
  {
    key: 'battery',
    name: 'Battery',
    icon: 'Battery',
    gradientFrom: '#22C55E',
    gradientTo: '#10B981',
    subTags: ['OG Battery', 'Compatible Battery'],
    sortOrder: 3
  },
  {
    key: 'charger',
    name: 'Charger & Cables',
    icon: 'Zap',
    gradientFrom: '#F59E0B',
    gradientTo: '#EF4444',
    subTags: ['Charger', 'Data Cable', 'Short Cable'],
    sortOrder: 4
  },
  {
    key: 'headphone',
    name: 'Bluetooth & Audio',
    icon: 'Headphones',
    gradientFrom: '#A855F7',
    gradientTo: '#EC4899',
    subTags: ['Neckband', 'TWS / Earbuds', 'Wired Earphone', 'Bluetooth Speaker'],
    sortOrder: 5
  },
  {
    key: 'cover',
    name: 'Cover & Cases',
    icon: 'Smartphone',
    gradientFrom: '#10B981',
    gradientTo: '#14B8A6',
    subTags: [],
    sortOrder: 6
  },
  {
    key: 'other',
    name: 'Mobile Accessories',
    icon: 'Package',
    gradientFrom: '#6366F1',
    gradientTo: '#8B5CF6',
    subTags: ['OTG', 'Mobile Stand', 'Gaming Gloves', 'Power Bank', 'Cable Protector & Light'],
    sortOrder: 7
  },
  {
    key: 'repairing',
    name: 'Repairing & Parts',
    icon: 'Wrench',
    gradientFrom: '#10B981',
    gradientTo: '#059669',
    subTags: ['PCB / CC Board', 'Jack / Mic / Speaker', 'Glue & Tools'],
    sortOrder: 8
  },
  {
    key: 'software_frp',
    name: 'Software & FRP',
    icon: 'Cpu',
    gradientFrom: '#0EA5E9',
    gradientTo: '#6366F1',
    subTags: [],
    isServiceOnly: true,
    sortOrder: 9
  }
];

// Helper to generate a unique category key from user input
export function addCategoryKey(name: string): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
  const randHash = Math.random().toString(36).substring(2, 6);
  return `custom_${slug || 'cat'}_${randHash}`;
}

// =========================================================================
// PHASE 1: UDHAAR / KHATA BOOK, SHOP EXPENSES & DAILY GALLA CLOSING
// =========================================================================

export type KhataPartyType = 'customer' | 'dealer' | 'shopkeeper';

export type KhataEntryType = 'udhaar' | 'payment';

export type KhataPaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Card' | 'Adjustment';

export interface KhataParty {
  id: string;
  name: string;
  phone: string;
  partyType: KhataPartyType;
  shopName?: string;
  address?: string;
  notes?: string;
  dueDate?: string; // Optional promised payment date YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export interface KhataEntry {
  id: string;
  partyId: string;
  partyName: string;
  entryType: KhataEntryType; // 'udhaar' = Credit Given (+balance), 'payment' = Payment Received (-balance)
  amount: number;
  paymentMode?: KhataPaymentMode;
  description: string;
  referenceTxId?: string;
  date: string;
  recordedBy?: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export const EXPENSE_CATEGORIES = [
  'Tea & Snacks',
  'Electricity',
  'Rent',
  'Staff Salary',
  'Tools & Consumables',
  'Transport / Courier',
  'Internet / Recharge',
  'Other'
] as const;

export type ExpenseCategory = typeof EXPENSE_CATEGORIES[number];

export type ExpensePaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Card';

export interface ShopExpense {
  id: string;
  title: string;
  category: ExpenseCategory | string;
  amount: number;
  paymentMode: ExpensePaymentMode;
  date: string;
  notes?: string;
  recordedBy?: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export interface GallaClosing {
  id: string; // e.g. "galla_2026-12-05"
  dateKey: string; // YYYY-MM-DD (local IST date)
  openingCash: number;
  cashSales: number;
  upiSales: number;
  creditSales: number;
  khataCashIn: number;
  khataUpiIn: number;
  cashExpenses: number;
  upiExpenses: number;
  expectedCashInDrawer: number;
  actualCashCounted: number;
  difference: number; // actualCashCounted - expectedCashInDrawer
  notes?: string;
  closedBy?: string;
  closedAt: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

// =========================================================================
// PHASE 2: REPAIR JOB CARDS, BARCODE SCANNER & THERMAL RECEIPT PRINT
// =========================================================================

export type RepairJobStatus =
  | 'Pending'
  | 'In Progress'
  | 'Waiting Parts'
  | 'Ready'
  | 'Delivered'
  | 'Cancelled';

export const REPAIR_COMMON_FAULTS = [
  'Folder / Display Change',
  'Charging Jack / CC Board',
  'Battery Replacement',
  'Mic / Speaker / Ringer',
  'Dead Phone / Motherboard IC',
  'Water Damage Servicing',
  'Back Glass / Panel Change',
  'Network / No Service',
  'Software / Hang on Logo'
] as const;

export const REPAIR_ACCESSORIES_LIST = [
  'SIM Tray',
  'SIM Card',
  'Memory Card',
  'Back Cover',
  'Charger',
  'Original Box'
] as const;

export interface RepairJobPart {
  productId: string;
  productName: string;
  categoryKey: string;
  quantity: number;
  unitPrice: number;
  costPrice?: number;
}

export interface RepairJob {
  id: string;
  jobToken: string; // e.g. "JOB-1001"
  customerName: string;
  customerPhone: string;
  deviceBrand: string;
  deviceModel: string;
  imeiOrSerial?: string;
  passcodeNote?: string;
  problemDescription: string;
  accessoriesReceived?: string[];
  partsUsed?: RepairJobPart[];
  linkedFrpRecordId?: string;
  linkedFrpTokenNo?: string;
  estimatedCost: number;
  advancePaid: number;
  advanceMode?: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';
  finalCost: number;
  status: RepairJobStatus;
  technicianName?: string;
  technicianNotes?: string;
  expectedDeliveryDate?: string;
  deliveredAt?: string;
  billedTransactionId?: string;
  createdAt: string;
  updatedAt: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export interface ShopProfile {
  shopName: string;
  tagline: string;
  address: string;
  phone: string;
  gstin: string;
  upiId: string;
  receiptFooter: string;
  instagramHandle?: string;
  instagramUrl?: string;
  shopId?: string;
  createdBy?: string;
}

export const DEFAULT_SHOP_PROFILE: ShopProfile = {
  shopName: 'SHIVAJI MOBILE',
  tagline: 'Mobile Sales, Repair & Accessories',
  address: 'Chhatarpur Chowk, Main Road Bagdona, Apna Kirana Store ke samne',
  phone: '9926557638, 8602574418',
  gstin: '',
  upiId: '',
  receiptFooter: 'Thank you for visiting SHIVAJI MOBILE!',
  instagramHandle: '@shivaji_mobile_',
  instagramUrl: 'https://www.instagram.com/shivaji_mobile_?gwpx=aGQwbmF6ZnYyaXZ0'
};

export const DEFAULT_QUICK_REPAIR_ITEMS: string[] = [
  'Charging PCB',
  'Middle',
  'On-Off Patta',
  'Supply Patta',
  'Labour Charge',
  'IC Change',
  'Mic & Speaker',
  'Battery Change'
];

export interface ShopBrandingSettings {
  customLogoDataUrl: string;
  upiQrImageDataUrl: string;
  authorizedSignatureName: string;
  quickRepairItems?: string[];
  updatedAt?: string;
  shopId?: string;
  userId?: string;
  createdBy?: string;
}

export const DEFAULT_SHOP_BRANDING: ShopBrandingSettings = {
  customLogoDataUrl: '',
  upiQrImageDataUrl: '',
  authorizedSignatureName: 'Shivaji Mobile'
};



