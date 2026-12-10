export interface Category {
  key: string;
  name: string;
  icon: string; // lucide icon name
  gradientFrom: string;
  gradientTo: string;
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

export interface FolderVariant {
  quality: 'OG' | 'Incell' | 'TFT' | 'AMOLED' | 'Copy';
  color: string;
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
  
  // Job & Security Details
  workType: FrpWorkType | string;
  charge: number; // ₹ Fees
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Pending';
  status: 'Completed' | 'In-Progress' | 'Suspicious / Rejected';
  technicianNotes?: string;
  
  // Legal & Police Undertaking
  declarationAccepted: boolean;
  verifiedBy?: string;
  
  userId?: string;
  shopId?: string;
  createdBy?: string;
}

// Default system categories as specified in standard category compliance
export const DEFAULT_CATEGORIES: Category[] = [
  {
    key: 'folder',
    name: 'Folder',
    icon: 'Smartphone',
    gradientFrom: '#5B8DEF',
    gradientTo: '#2DD4BF',
  },
  {
    key: 'charger',
    name: 'Charger',
    icon: 'Zap',
    gradientFrom: '#F59E0B',
    gradientTo: '#EF4444',
  },
  {
    key: 'cable',
    name: 'Cable',
    icon: 'Cable',
    gradientFrom: '#3B82F6',
    gradientTo: '#06B6D4',
  },
  {
    key: 'headphone',
    name: 'Headphone',
    icon: 'Headphones',
    gradientFrom: '#A855F7',
    gradientTo: '#EC4899',
  },
  {
    key: 'tempered_glass',
    name: 'Tempered Glass',
    icon: 'Shield',
    gradientFrom: '#06B6D4',
    gradientTo: '#3B82F6',
  },
  {
    key: 'cover',
    name: 'Cover',
    icon: 'Smartphone',
    gradientFrom: '#10B981',
    gradientTo: '#14B8A6',
  },
  {
    key: 'other',
    name: 'Other',
    icon: 'Layers',
    gradientFrom: '#6366F1',
    gradientTo: '#8B5CF6',
  },
  {
    key: 'repairing',
    name: 'Repairing',
    icon: 'Wrench',
    gradientFrom: '#10B981',
    gradientTo: '#059669',
  },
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
  phone: '9926557638, 8602574148',
  gstin: '',
  upiId: '',
  receiptFooter: 'Thank you for visiting SHIVAJI MOBILE!',
  instagramHandle: '@shivaji_mobile_',
  instagramUrl: 'https://www.instagram.com/shivaji_mobile_?gwpx=aGQwbmF6ZnYyaXZ0'
};


