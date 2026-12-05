export interface Category {
  key: string;
  name: string;
  icon: string; // lucide icon name
  gradientFrom: string;
  gradientTo: string;
  userId?: string;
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
  
  // Folder Specific Fields
  isFolder?: boolean;
  brand?: string;
  primaryModel?: string;
  variants?: FolderVariant[];
  compatibility?: string[]; // Array of compatible models
}

export const MOBILE_BRANDS = [
  'Samsung', 'Vivo', 'Oppo', 'Realme', 'Xiaomi', 'Apple', 'OnePlus', 'Infinix', 'Tecno', 'Itel', 'Motorola', 'Google'
];

export const FOLDER_QUALITIES = ['OG', 'Incell', 'TFT', 'AMOLED', 'Copy'] as const;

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
  | 'no_bill_forgot_pattern' 
  | 'second_hand_purchase' 
  | 'other';

export type IdProofType = 'Aadhaar Card' | 'Driving License' | 'Voter ID' | 'PAN Card' | 'Passport';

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
