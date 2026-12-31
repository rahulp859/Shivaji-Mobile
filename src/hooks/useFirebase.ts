import { useState, useEffect, useRef, useCallback } from 'react';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  writeBatch,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  doc
} from 'firebase/firestore';
import {
  onAuthStateChanged,
  User,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut
} from 'firebase/auth';
import {
  db,
  auth,
  googleProvider,
  isConfigured,
  handleFirestoreError,
  isTransientOfflineError,
  isPermissionDeniedError,
  isUnauthorizedDomainError,
  OperationType,
  cleanFirestoreData
} from '../lib/firebase';
import {
  AllowedStaffMember,
  Category,
  DEFAULT_CATEGORIES,
  Product,
  Transaction,
  FrpRecord,
  KhataParty,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile,
  ShopBrandingSettings,
  DEFAULT_SHOP_BRANDING,
  ZeroTrustRole
} from '../types';

export const SHARED_SHOP_ID = 'shivaji_mobile_main';
export const LEGACY_OWNER_UID = 'V55Zh0P1LyWE9UZ8Majo1RtACze2';
export const SECONDARY_OWNER_UID = 'zsNAi9i6NyaXSkNZ7uR57NSZzkX2';
export const OWNER_EMAILS = ['shivajitechsolutions@gmail.com', 'nrahul.pawar@gmail.com'] as const;
export const OWNER_UIDS = [LEGACY_OWNER_UID, SECONDARY_OWNER_UID] as const;
export const ACCESS_DENIED_MESSAGE = 'Access Denied: Your Gmail is not registered by the Shivaji Mobile Owner.';

const OWNER_EMAIL_SET = new Set<string>(OWNER_EMAILS);
const OWNER_UID_SET = new Set<string>(OWNER_UIDS);
const EMAIL_VALIDATION_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function resolveGoogleEmail(u: User | null | undefined): string {
  if (!u) return '';
  const direct = (u.email || '').trim().toLowerCase();
  if (direct) return direct;
  const fromProvider = (u.providerData?.find((p) => p?.email)?.email || '').trim().toLowerCase();
  return fromProvider;
}

export function resolveActorEmail(u: User | null | undefined): string {
  const resolved = resolveGoogleEmail(u);
  if (resolved) return resolved;
  if (u?.uid === 'V55Zh0P1LyWE9UZ8Majo1RtACze2') return 'shivajitechsolutions@gmail.com';
  if (u?.uid === 'zsNAi9i6NyaXSkNZ7uR57NSZzkX2') return 'nrahul.pawar@gmail.com';
  return u?.uid || 'unknown';
}

export interface CloudDeletedRecord {
  id: string;
  collection: string;
  shopId: string;
  deletedAt: number;
}

export interface CloudRemovedEvent {
  collection: string;
  docId: string;
  removedAt: number;
}

export interface PushSyncResult {
  pushedCount: number;
  failedCollections: string[];
  permissionDenied: boolean;
  errorMessage: string | null;
  offlineDeferred?: boolean;
}

const VALID_TX_TYPES = new Set(['procurement', 'sale', 'warranty_claim']);
const VALID_FRP_PAYMENT_MODES = new Set(['Cash', 'UPI', 'Card', 'Pending']);
const VALID_FRP_STATUSES = new Set(['Completed', 'In-Progress', 'Suspicious / Rejected']);
const VALID_KHATA_PARTY_TYPES = new Set(['customer', 'dealer', 'shopkeeper']);
const VALID_KHATA_PAYMENT_MODES = new Set(['Cash', 'UPI', 'Bank Transfer', 'Card', 'Adjustment']);
const VALID_EXPENSE_PAYMENT_MODES = new Set(['Cash', 'UPI', 'Bank Transfer', 'Card']);
const VALID_REPAIR_ADVANCE_MODES = new Set(['Cash', 'UPI', 'Card', 'Bank Transfer']);
const VALID_REPAIR_STATUSES = new Set(['Pending', 'In Progress', 'Waiting Parts', 'Ready', 'Delivered', 'Cancelled']);
const BASE64_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function clampNumber(val: unknown, min: number, max: number, fallback: number = 0): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function cleanStr(val: unknown, maxLen: number, fallback: string = ''): string {
  const str = String(val ?? '').trim();
  return (str || fallback).slice(0, maxLen);
}

function isFirestorePermissionError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code.includes('permission-denied') || msg.includes('missing or insufficient permissions') || msg.includes('permission_denied');
}

function stripDocPrefix(docId: string, activeUserId: string): string {
  if (docId.startsWith(`${SHARED_SHOP_ID}_`)) return docId.substring(`${SHARED_SHOP_ID}_`.length);
  if (docId.startsWith(`${LEGACY_OWNER_UID}_`)) return docId.substring(`${LEGACY_OWNER_UID}_`.length);
  if (docId.startsWith(`${SECONDARY_OWNER_UID}_`)) return docId.substring(`${SECONDARY_OWNER_UID}_`.length);
  if (activeUserId && docId.startsWith(`${activeUserId}_`)) return docId.substring(`${activeUserId}_`.length);
  return docId;
}

function sanitizeCategoryPayload(cat: Category, userId: string, actorEmail: string): Record<string, any> | null {
  const key = cleanStr(cat.key, 80);
  if (!key) return null;
  const payload: Record<string, any> = {
    key,
    name: cleanStr(cat.name, 100, key),
    icon: cleanStr(cat.icon, 60, 'Layers'),
    gradientFrom: cleanStr(cat.gradientFrom, 32, '#5B8DEF'),
    gradientTo: cleanStr(cat.gradientTo, 32, '#2DD4BF'),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(cat.createdBy, 254, actorEmail)
  };
  if (Array.isArray(cat.subTags)) {
    payload.subTags = cat.subTags
      .map((t) => String(t).trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 40);
  }
  if (cat.isServiceOnly !== undefined) {
    payload.isServiceOnly = Boolean(cat.isServiceOnly);
  }
  if (typeof cat.sortOrder === 'number' && Number.isFinite(cat.sortOrder)) {
    payload.sortOrder = Math.round(cat.sortOrder);
  }
  return cleanFirestoreData(payload);
}

function sanitizeProductPayload(prod: Product, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(prod.id, 100);
  if (!id) return null;
  const payload: Record<string, any> = {
    id,
    name: cleanStr(prod.name, 200, 'Unnamed Product'),
    sku: cleanStr(prod.sku, 80),
    categoryKey: cleanStr(prod.categoryKey, 80, 'other'),
    quantity: clampNumber(prod.quantity, -100000, 1000000, 0),
    purchaseCost: clampNumber(prod.purchaseCost, 0, 100000000, 0),
    recommendedSellPrice: clampNumber(prod.recommendedSellPrice, 0, 100000000, 0),
    lastUpdated: cleanStr(prod.lastUpdated, 64, new Date().toISOString()),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(prod.createdBy, 254, actorEmail)
  };
  if (prod.minSellPrice !== undefined && prod.minSellPrice !== null && Number.isFinite(Number(prod.minSellPrice))) {
    payload.minSellPrice = clampNumber(prod.minSellPrice, 0, 100000000, 0);
  }
  if (prod.warrantyMonths !== undefined && prod.warrantyMonths !== null && Number.isFinite(Number(prod.warrantyMonths))) {
    payload.warrantyMonths = clampNumber(prod.warrantyMonths, 0, 1200, 0);
  }
  if (prod.defectiveQuantity !== undefined && prod.defectiveQuantity !== null && Number.isFinite(Number(prod.defectiveQuantity))) {
    payload.defectiveQuantity = clampNumber(prod.defectiveQuantity, 0, 1000000, 0);
  }
  if (prod.isFolder !== undefined) payload.isFolder = !!prod.isFolder;
  if (prod.brand) payload.brand = cleanStr(prod.brand, 80);
  if (prod.primaryModel) payload.primaryModel = cleanStr(prod.primaryModel, 120);
  if (Array.isArray(prod.variants) && prod.variants.length > 0) {
    payload.variants = prod.variants.slice(0, 50);
  }
  if (Array.isArray(prod.compatibility) && prod.compatibility.length > 0) {
    payload.compatibility = prod.compatibility.slice(0, 100).map((m) => String(m).slice(0, 120));
  }
  if (prod.boxCode) payload.boxCode = cleanStr(prod.boxCode, 40);
  if (prod.glassType) payload.glassType = cleanStr(prod.glassType, 80);
  if (prod.compatibleModels) payload.compatibleModels = cleanStr(prod.compatibleModels, 2000);
  if (prod.subTag) payload.subTag = cleanStr(prod.subTag, 80);
  return cleanFirestoreData(payload);
}

function sanitizeTransactionPayload(tx: Transaction, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(tx.id, 100);
  if (!id) return null;
  const txType = VALID_TX_TYPES.has(tx.type) ? tx.type : 'sale';
  const payload: Record<string, any> = {
    id,
    type: txType,
    productId: cleanStr(tx.productId, 100, 'manual_item'),
    productName: cleanStr(tx.productName, 250, 'Shop Item'),
    categoryKey: cleanStr(tx.categoryKey, 80, 'other'),
    quantity: clampNumber(tx.quantity, 1, 100000, 1),
    unitPrice: clampNumber(tx.unitPrice, 0, 100000000, 0),
    date: cleanStr(tx.date, 64, new Date().toISOString()),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(tx.createdBy, 254, actorEmail)
  };
  if (tx.notes !== undefined) payload.notes = cleanStr(tx.notes, 1000);
  if (tx.paymentMode !== undefined) payload.paymentMode = cleanStr(tx.paymentMode, 64, 'Cash');
  if (tx.customerPhone !== undefined) payload.customerPhone = cleanStr(tx.customerPhone, 40);
  if (tx.customerName !== undefined) payload.customerName = cleanStr(tx.customerName, 150);
  if (tx.warrantyMonths !== undefined && tx.warrantyMonths !== null && Number.isFinite(Number(tx.warrantyMonths))) {
    payload.warrantyMonths = clampNumber(tx.warrantyMonths, 0, 1200, 0);
  }
  if (tx.warrantyExpiry) payload.warrantyExpiry = cleanStr(tx.warrantyExpiry, 64);
  if (tx.frpRecordId) payload.frpRecordId = cleanStr(tx.frpRecordId, 100);
  if (tx.frpTokenNo) payload.frpTokenNo = cleanStr(tx.frpTokenNo, 64);
  return cleanFirestoreData(payload);
}

function sanitizeFrpRecordPayload(frp: FrpRecord, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(frp.id, 100);
  if (!id) return null;
  const customerType = frp.customerType === 'other_shop' ? 'other_shop' : 'direct_customer';
  const resolvedCustomerName = cleanStr(
    frp.customerName || frp.shopName || frp.shopkeeperName,
    150,
    customerType === 'other_shop' ? 'Dealer Shop' : 'Customer'
  );
  const rawPaymentMode = String(frp.paymentMode || 'Cash');
  const paymentMode = VALID_FRP_PAYMENT_MODES.has(rawPaymentMode)
    ? rawPaymentMode
    : rawPaymentMode === 'Store Credit'
    ? 'Pending'
    : 'Cash';
  const status = VALID_FRP_STATUSES.has(frp.status) ? frp.status : 'Completed';
  const VALID_DOC_PROOF_TYPES = new Set([
    'Aadhaar Card',
    'Mobile Purchase Bill',
    'Both (Aadhaar + Bill)',
    'No'
  ]);
  const payload: Record<string, any> = {
    id,
    tokenNo: cleanStr(frp.tokenNo, 64, `FRP-${id.slice(-4)}`),
    date: cleanStr(frp.date, 64, new Date().toISOString()),
    customerType,
    customerName: resolvedCustomerName,
    customerMobile: cleanStr(frp.customerMobile, 40),
    customerAadhar: cleanStr(frp.customerAadhar, 128),
    customerAddress: cleanStr(frp.customerAddress, 400),
    idProofType: cleanStr(frp.idProofType, 64, customerType === 'other_shop' ? 'No ID (Shop Dealer)' : 'Aadhaar Card'),
    idProofNumber: cleanStr(frp.idProofNumber, 128),
    shopName: cleanStr(frp.shopName, 150),
    shopkeeperName: cleanStr(frp.shopkeeperName, 150),
    shopkeeperMobile: cleanStr(frp.shopkeeperMobile, 40),
    mobileBrand: cleanStr(frp.mobileBrand, 80, 'Mobile'),
    modelName: cleanStr(frp.modelName, 120, 'Device'),
    basebandVersion: cleanStr(frp.basebandVersion, 120),
    androidVersion: cleanStr(frp.androidVersion, 64),
    imei1: cleanStr(frp.imei1, 128),
    imei2: cleanStr(frp.imei2, 128),
    serialNumber: cleanStr(frp.serialNumber, 120),
    billStatus: cleanStr(frp.billStatus, 64, 'other'),
    workType: cleanStr(frp.workType, 120, 'FRP Unlock'),
    charge: clampNumber(frp.charge, 0, 10000000, 0),
    paymentMode,
    status,
    technicianNotes: cleanStr(frp.technicianNotes, 1000),
    declarationAccepted: !!frp.declarationAccepted,
    verifiedBy: cleanStr(frp.verifiedBy, 120, 'Counter'),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(frp.createdBy, 254, actorEmail)
  };
  if (frp.documentProofType && VALID_DOC_PROOF_TYPES.has(frp.documentProofType)) {
    payload.documentProofType = frp.documentProofType;
  }
  // Never bloat Firestore with base64 images — only persist lightweight Google Drive HTTPS URLs
  const normalizeHttpsUrl = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    const cleaned = val.replace(/[\r\n\t]+/g, '').trim();
    if (!/^https:\/\/\S+$/i.test(cleaned)) return '';
    return `https://${cleaned.slice(8)}`.slice(0, 600);
  };
  const cleanSlipDriveUrl = normalizeHttpsUrl(frp.slipDriveUrl);
  const cleanDocDriveUrls = Array.isArray(frp.docDriveUrls)
    ? frp.docDriveUrls
        .map((u) => normalizeHttpsUrl(u))
        .filter((u): u is string => Boolean(u))
        .slice(0, 2)
    : [];
  const cleanDocDriveUrl = normalizeHttpsUrl(frp.docDriveUrl) || cleanDocDriveUrls[0] || '';
  const cleanDriveFileUrl =
    normalizeHttpsUrl(frp.fileUrl) ||
    cleanSlipDriveUrl ||
    cleanDocDriveUrl;

  // Keep customerPhotoUrl strictly for dedicated customer/dealer live photos — never map doc proof URLs into it
  const rawCustomerPhotoUrl = normalizeHttpsUrl(frp.customerPhotoUrl);
  const cleanCustomerPhotoUrl =
    rawCustomerPhotoUrl &&
    rawCustomerPhotoUrl !== cleanSlipDriveUrl &&
    rawCustomerPhotoUrl !== cleanDocDriveUrl &&
    !cleanDocDriveUrls.includes(rawCustomerPhotoUrl)
      ? rawCustomerPhotoUrl
      : '';

  if (cleanSlipDriveUrl) {
    payload.slipDriveUrl = cleanSlipDriveUrl;
  }
  if (cleanDocDriveUrl) {
    payload.docDriveUrl = cleanDocDriveUrl;
  }
  if (cleanDocDriveUrls.length > 0) {
    payload.docDriveUrls = cleanDocDriveUrls;
  }
  if (cleanDriveFileUrl) {
    payload.fileUrl = cleanDriveFileUrl;
  }
  if (cleanCustomerPhotoUrl) {
    payload.customerPhotoUrl = cleanCustomerPhotoUrl;
  }

  const cleanSheetUrl = normalizeHttpsUrl(frp.sheetUrl);
  if (cleanSheetUrl) {
    payload.sheetUrl = cleanSheetUrl;
  }

  if (frp.driveSyncStatus && ['synced', 'pending', 'failed'].includes(frp.driveSyncStatus)) {
    payload.driveSyncStatus = frp.driveSyncStatus;
  }

  const cleanSyncError = cleanStr(frp.driveSyncError, 300);
  if (cleanSyncError) {
    payload.driveSyncError = cleanSyncError;
  }

  const cleanFileName = cleanStr(frp.driveFileName, 180);
  if (cleanFileName) {
    payload.driveFileName = cleanFileName;
  }

  return cleanFirestoreData(payload);
}

function sanitizeKhataPartyPayload(party: KhataParty, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(party.id, 100);
  if (!id) return null;
  const now = new Date().toISOString();
  return cleanFirestoreData({
    id,
    name: cleanStr(party.name, 150, 'Customer'),
    phone: cleanStr(party.phone, 40),
    partyType: VALID_KHATA_PARTY_TYPES.has(party.partyType) ? party.partyType : 'customer',
    shopName: cleanStr(party.shopName, 150),
    address: cleanStr(party.address, 300),
    notes: cleanStr(party.notes, 500),
    dueDate: cleanStr(party.dueDate, 32),
    createdAt: cleanStr(party.createdAt, 64, now),
    updatedAt: cleanStr(party.updatedAt, 64, now),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(party.createdBy, 254, actorEmail)
  });
}

function sanitizeKhataEntryPayload(entry: KhataEntry, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(entry.id, 100);
  const partyId = cleanStr(entry.partyId, 100);
  const amount = clampNumber(entry.amount, 0, 100000000, 0);
  if (!id || !partyId || amount <= 0) return null;
  const payload: Record<string, any> = {
    id,
    partyId,
    partyName: cleanStr(entry.partyName, 150, 'Customer'),
    entryType: entry.entryType === 'payment' ? 'payment' : 'udhaar',
    amount,
    description: cleanStr(entry.description, 400),
    date: cleanStr(entry.date, 64, new Date().toISOString()),
    recordedBy: cleanStr(entry.recordedBy, 120),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(entry.createdBy, 254, actorEmail)
  };
  if (entry.paymentMode && VALID_KHATA_PAYMENT_MODES.has(entry.paymentMode)) {
    payload.paymentMode = entry.paymentMode;
  }
  if (entry.referenceTxId) {
    payload.referenceTxId = cleanStr(entry.referenceTxId, 100);
  }
  return cleanFirestoreData(payload);
}

function sanitizeShopExpensePayload(exp: ShopExpense, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(exp.id, 100);
  const amount = clampNumber(exp.amount, 0, 100000000, 0);
  if (!id || amount <= 0) return null;
  return cleanFirestoreData({
    id,
    title: cleanStr(exp.title, 200, 'Shop Expense'),
    category: cleanStr(exp.category, 80, 'Other'),
    amount,
    paymentMode: VALID_EXPENSE_PAYMENT_MODES.has(exp.paymentMode) ? exp.paymentMode : 'Cash',
    date: cleanStr(exp.date, 64, new Date().toISOString()),
    notes: cleanStr(exp.notes, 500),
    recordedBy: cleanStr(exp.recordedBy, 120),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(exp.createdBy, 254, actorEmail)
  });
}

function sanitizeGallaClosingPayload(gc: GallaClosing, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(gc.id, 100);
  const dateKey = cleanStr(gc.dateKey, 32);
  if (!id || !dateKey) return null;
  return cleanFirestoreData({
    id,
    dateKey,
    openingCash: clampNumber(gc.openingCash, 0, 100000000, 0),
    cashSales: clampNumber(gc.cashSales, 0, 100000000, 0),
    upiSales: clampNumber(gc.upiSales, 0, 100000000, 0),
    creditSales: clampNumber(gc.creditSales, 0, 100000000, 0),
    khataCashIn: clampNumber(gc.khataCashIn, 0, 100000000, 0),
    khataUpiIn: clampNumber(gc.khataUpiIn, 0, 100000000, 0),
    cashExpenses: clampNumber(gc.cashExpenses, 0, 100000000, 0),
    upiExpenses: clampNumber(gc.upiExpenses, 0, 100000000, 0),
    expectedCashInDrawer: clampNumber(gc.expectedCashInDrawer, -100000000, 100000000, 0),
    actualCashCounted: clampNumber(gc.actualCashCounted, 0, 100000000, 0),
    difference: clampNumber(gc.difference, -100000000, 100000000, 0),
    notes: cleanStr(gc.notes, 500),
    closedBy: cleanStr(gc.closedBy, 120),
    closedAt: cleanStr(gc.closedAt, 64, new Date().toISOString()),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(gc.createdBy, 254, actorEmail)
  });
}

function sanitizeRepairJobPayload(rj: RepairJob, userId: string, actorEmail: string): Record<string, any> | null {
  const id = cleanStr(rj.id, 100);
  if (!id) return null;
  const now = new Date().toISOString();
  const payload: Record<string, any> = {
    id,
    jobToken: cleanStr(rj.jobToken, 40, `JOB-${id.slice(-4)}`),
    customerName: cleanStr(rj.customerName, 150, 'Customer'),
    customerPhone: cleanStr(rj.customerPhone, 40),
    deviceBrand: cleanStr(rj.deviceBrand, 80, 'Mobile'),
    deviceModel: cleanStr(rj.deviceModel, 120, 'Device'),
    imeiOrSerial: cleanStr(rj.imeiOrSerial, 80),
    passcodeNote: cleanStr(rj.passcodeNote, 80),
    problemDescription: cleanStr(rj.problemDescription, 500, 'Repair Work'),
    accessoriesReceived: Array.isArray(rj.accessoriesReceived)
      ? rj.accessoriesReceived.slice(0, 10).map((a) => String(a).slice(0, 60))
      : [],
    partsUsed: Array.isArray(rj.partsUsed)
      ? rj.partsUsed
          .slice(0, 25)
          .filter((p) => p && p.productId)
          .map((p) => ({
            productId: cleanStr(p.productId, 100),
            productName: cleanStr(p.productName, 160, 'Spare Part'),
            categoryKey: cleanStr(p.categoryKey, 80, 'other'),
            quantity: clampNumber(p.quantity, 1, 999, 1),
            unitPrice: clampNumber(p.unitPrice, 0, 10000000, 0),
            costPrice: clampNumber(p.costPrice, 0, 10000000, 0)
          }))
      : [],
    linkedFrpRecordId: cleanStr(rj.linkedFrpRecordId, 100),
    linkedFrpTokenNo: cleanStr(rj.linkedFrpTokenNo, 64),
    estimatedCost: clampNumber(rj.estimatedCost, 0, 10000000, 0),
    advancePaid: clampNumber(rj.advancePaid, 0, 10000000, 0),
    finalCost: clampNumber(rj.finalCost, 0, 10000000, 0),
    status: VALID_REPAIR_STATUSES.has(rj.status) ? rj.status : 'Pending',
    technicianName: cleanStr(rj.technicianName, 120),
    technicianNotes: cleanStr(rj.technicianNotes, 600),
    expectedDeliveryDate: cleanStr(rj.expectedDeliveryDate, 32),
    deliveredAt: cleanStr(rj.deliveredAt, 64),
    billedTransactionId: cleanStr(rj.billedTransactionId, 100),
    createdAt: cleanStr(rj.createdAt, 64, now),
    updatedAt: cleanStr(rj.updatedAt, 64, now),
    shopId: SHARED_SHOP_ID,
    userId,
    createdBy: cleanStr(rj.createdBy, 254, actorEmail)
  };
  if (rj.advanceMode && VALID_REPAIR_ADVANCE_MODES.has(rj.advanceMode)) {
    payload.advanceMode = rj.advanceMode;
  }
  return cleanFirestoreData(payload);
}

const ALL_LOADED = {
  categories: true,
  products: true,
  transactions: true,
  frpRecords: true,
  khataParties: true,
  khataEntries: true,
  shopExpenses: true,
  gallaClosings: true,
  repairJobs: true,
  shopProfile: true
};

const NONE_LOADED = {
  categories: false,
  products: false,
  transactions: false,
  frpRecords: false,
  khataParties: false,
  khataEntries: false,
  shopExpenses: false,
  gallaClosings: false,
  repairJobs: false,
  shopProfile: false
};

export function useFirebase() {
  const [user, setUser] = useState<User | null>(null);
  const [authRole, setAuthRole] = useState<ZeroTrustRole | null>(null);
  const [staffProfile, setStaffProfile] = useState<AllowedStaffMember | null>(null);
  const [authorizedEmail, setAuthorizedEmail] = useState<string | null>(null);
  const [allowedStaff, setAllowedStaff] = useState<AllowedStaffMember[]>([]);
  const [authReady, setAuthReady] = useState<boolean>(() => !auth);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const activeUnsubsRef = useRef<(() => void)[]>([]);
  const cloudDocIdsRef = useRef<Record<string, Map<string, Set<string>>>>({});
  const isSigningOutRef = useRef<boolean>(false);
  const syncedDefaultCatsRef = useRef<Set<string>>(new Set());
  const authCheckSeqRef = useRef<number>(0);
  const verifiedUidRef = useRef<string | null>(null);
  const authRoleRef = useRef<ZeroTrustRole | null>(null);

  const getCloudDocIds = useCallback((colName: string, logicalId: string): string[] => {
    const colMap = cloudDocIdsRef.current[colName];
    if (!colMap || !logicalId) return [];
    const set = colMap.get(logicalId);
    return set ? Array.from(set) : [];
  }, []);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [fbFromCache, setFbFromCache] = useState<boolean>(false);
  const [fbHasPendingWrites, setFbHasPendingWrites] = useState<boolean>(false);
  const [fbOfflineDegraded, setFbOfflineDegraded] = useState<boolean>(false);

  // Track live browser online/offline state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      setFbOfflineDegraded(false);
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Surface permission-denied & auth/unauthorized-domain errors from any Firestore write in the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGlobalFirebaseError = (event: Event) => {
      const detail = (event as CustomEvent<{
        code?: string;
        path?: string;
        operationType?: string;
        message?: string;
      }>).detail;
      if (!detail) return;
      if (detail.code === 'auth/unauthorized-domain') {
        const host = window.location.hostname;
        setSyncError(`Unauthorized domain (${host}) — add to Firebase Authorized Domains.`);
      } else if (detail.code === 'permission-denied') {
        const target = detail.path ? detail.path.split('/')[0] : 'Firestore';
        setSyncError(
          `Permission denied (${target}) — check Firestore Rules & signed-in account.`
        );
      }
    };
    window.addEventListener('shivaji-firebase-error', handleGlobalFirebaseError);
    return () => window.removeEventListener('shivaji-firebase-error', handleGlobalFirebaseError);
  }, []);

  // Legacy Sync Code state kept for backward compatibility
  const [syncCode, setSyncCodeState] = useState<string>(() => {
    const saved = localStorage.getItem('accessories_sync_code');
    if (saved) return saved;
    const rand = Math.floor(1000 + Math.random() * 9000);
    const newCode = `ACC-${rand}`;
    localStorage.setItem('accessories_sync_code', newCode);
    return newCode;
  });

  const setSyncCode = (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode) {
      localStorage.setItem('accessories_sync_code', cleanCode);
      setSyncCodeState(cleanCode);
      setLoadedQueries({ ...NONE_LOADED });
    }
  };

  // Cloud Sync Lists
  const [fbCategories, setFbCategories] = useState<Category[]>([]);
  const [fbProducts, setFbProducts] = useState<Product[]>([]);
  const [fbTransactions, setFbTransactions] = useState<Transaction[]>([]);
  const [fbFrpRecords, setFbFrpRecords] = useState<FrpRecord[]>([]);
  const [fbKhataParties, setFbKhataParties] = useState<KhataParty[]>([]);
  const [fbKhataEntries, setFbKhataEntries] = useState<KhataEntry[]>([]);
  const [fbShopExpenses, setFbShopExpenses] = useState<ShopExpense[]>([]);
  const [fbGallaClosings, setFbGallaClosings] = useState<GallaClosing[]>([]);
  const [fbRepairJobs, setFbRepairJobs] = useState<RepairJob[]>([]);
  const [fbShopProfile, setFbShopProfile] = useState<ShopProfile | null>(null);
  const [fbShopBranding, setFbShopBranding] = useState<ShopBrandingSettings | null>(null);
  const [fbDeletedRecords, setFbDeletedRecords] = useState<CloudDeletedRecord[]>([]);
  const [fbRemovedEvents, setFbRemovedEvents] = useState<CloudRemovedEvent[]>([]);
  const fbDeletedByCollectionRef = useRef<Record<string, Set<string>>>({});
  const fbDeletedIdSetRef = useRef<Set<string>>(new Set());
  const [loadedQueries, setLoadedQueries] = useState({ ...NONE_LOADED });

  const dbLoaded =
    loadedQueries.categories &&
    loadedQueries.products &&
    loadedQueries.transactions &&
    loadedQueries.frpRecords &&
    loadedQueries.khataParties &&
    loadedQueries.khataEntries &&
    loadedQueries.shopExpenses &&
    loadedQueries.gallaClosings &&
    loadedQueries.repairJobs &&
    loadedQueries.shopProfile;

  // Determine active verified Google session
  const isGoogleAuth = !!user && !user.isAnonymous && !!authRole;
  const syncId = isGoogleAuth ? SHARED_SHOP_ID : syncCode;

  // Helper to cleanly detach all active Firestore listeners
  const detachAllListeners = useCallback(() => {
    const unsubs = activeUnsubsRef.current;
    activeUnsubsRef.current = [];
    cloudDocIdsRef.current = {};
    unsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {}
    });
  }, []);

  // Wipe all cached cloud/session state immediately on sign-out or denied access
  const clearAllAuthAndCloudState = useCallback(() => {
    detachAllListeners();
    verifiedUidRef.current = null;
    authRoleRef.current = null;
    setUser(null);
    setAuthRole(null);
    setStaffProfile(null);
    setAuthorizedEmail(null);
    setAllowedStaff([]);
    setFbCategories([]);
    setFbProducts([]);
    setFbTransactions([]);
    setFbFrpRecords([]);
    setFbKhataParties([]);
    setFbKhataEntries([]);
    setFbShopExpenses([]);
    setFbGallaClosings([]);
    setFbRepairJobs([]);
    setFbShopProfile(null);
    setFbShopBranding(null);
    setFbDeletedRecords([]);
    setFbRemovedEvents([]);
    fbDeletedByCollectionRef.current = {};
    fbDeletedIdSetRef.current = new Set();
    setFbFromCache(false);
    setFbHasPendingWrites(false);
    setFbOfflineDegraded(false);
    setSyncError(null);
    setLoading(false);
    setLoadedQueries({ ...ALL_LOADED });

    try {
      window.localStorage?.removeItem('app_active_user_session_v2');
      window.sessionStorage?.removeItem('app_active_user_session_v2');
    } catch {}
  }, [detachAllListeners]);

  const forceDenyAndSignOut = useCallback(
    async (errorMessage: string = ACCESS_DENIED_MESSAGE) => {
      isSigningOutRef.current = true;
      clearAllAuthAndCloudState();
      setAuthError(errorMessage);
      try {
        if (auth) {
          await signOut(auth);
        }
      } catch (err) {
        console.error('Forced sign-out error:', err);
      } finally {
        isSigningOutRef.current = false;
        setAuthReady(true);
      }
    },
    [clearAllAuthAndCloudState]
  );

  // Strict Zero-Trust Authorization Check:
  // 1) Owner allowlist (email or verified Owner UID) -> grant 'owner'
  // 2) Firestore allowed_staff/{emailLower} with active === true -> grant 'staff'
  // 3) Anything else (or lookup failure) -> signOut(auth), clear cached state, show red Access Denied banner
  const verifyZeroTrustUser = useCallback(
    async (candidate: User): Promise<{ authorized: boolean; role: ZeroTrustRole | null; error?: string }> => {
      const seq = ++authCheckSeqRef.current;

      if (!candidate || candidate.isAnonymous) {
        await forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
        return { authorized: false, role: null, error: ACCESS_DENIED_MESSAGE };
      }

      const emailLower = resolveGoogleEmail(candidate);
      const actorEmail = resolveActorEmail(candidate);

      // 1. Strict Owner Allowlist check
      if ((emailLower && OWNER_EMAIL_SET.has(emailLower)) || OWNER_UID_SET.has(candidate.uid)) {
        if (seq !== authCheckSeqRef.current) return { authorized: false, role: null };
        verifiedUidRef.current = candidate.uid;
        authRoleRef.current = 'owner';
        setLoadedQueries({ ...NONE_LOADED });
        setAuthError(null);
        setSyncError(null);
        setStaffProfile(null);
        setAuthorizedEmail(actorEmail);
        setAuthRole('owner');
        setUser(candidate);
        setAuthReady(true);
        return { authorized: true, role: 'owner' };
      }

      // 2. Strict Firestore allowed_staff/{emailLower} check
      if (!db || !emailLower) {
        if (seq !== authCheckSeqRef.current) return { authorized: false, role: null };
        await forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
        return { authorized: false, role: null, error: ACCESS_DENIED_MESSAGE };
      }

      try {
        const staffRef = doc(db, 'allowed_staff', emailLower);
        const snap = await getDoc(staffRef);
        if (seq !== authCheckSeqRef.current) return { authorized: false, role: null };

        if (snap.exists()) {
          const data = snap.data() as Partial<AllowedStaffMember>;
          if (data?.active === true) {
            const profile: AllowedStaffMember = {
              name: cleanStr(data.name, 100, candidate.displayName || emailLower.split('@')[0]),
              email: emailLower,
              role: 'staff',
              active: true,
              addedAt: cleanStr(data.addedAt, 64, new Date().toISOString()),
              addedBy: data.addedBy ? cleanStr(data.addedBy, 254) : undefined
            };
            verifiedUidRef.current = candidate.uid;
            authRoleRef.current = 'staff';
            setLoadedQueries({ ...NONE_LOADED });
            setAuthError(null);
            setSyncError(null);
            setStaffProfile(profile);
            setAuthorizedEmail(emailLower);
            setAuthRole('staff');
            setUser(candidate);
            setAuthReady(true);
            return { authorized: true, role: 'staff' };
          }
        }
      } catch (err) {
        console.error('Zero-Trust staff allowlist verification failed:', err);
        if (seq !== authCheckSeqRef.current) return { authorized: false, role: null };
        await forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
        return { authorized: false, role: null, error: ACCESS_DENIED_MESSAGE };
      }

      // 3. Fail-closed: Reject unauthorized Gmail immediately
      if (seq !== authCheckSeqRef.current) return { authorized: false, role: null };
      await forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
      return { authorized: false, role: null, error: ACCESS_DENIED_MESSAGE };
    },
    [forceDenyAndSignOut]
  );

  // --- Auth State Monitor with Mobile Redirect Support & Zero-Trust Verification ---
  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      setLoading(false);
      setLoadedQueries({ ...ALL_LOADED });
      return;
    }

    let isMounted = true;
    let authStateResolved = false;
    let redirectSettled = false;

    const markReadyIfSettled = () => {
      if (isMounted && authStateResolved && redirectSettled) {
        setAuthReady(true);
      }
    };

    const readyFallbackTimer = setTimeout(() => {
      if (isMounted) setAuthReady(true);
    }, 5000);

    // Capture mobile redirect login results if applicable
    getRedirectResult(auth)
      .then(async (result) => {
        if (!isMounted) return;
        if (result && result.user) {
          await verifyZeroTrustUser(result.user);
        }
      })
      .catch((err: any) => {
        if (err?.code === 'auth/unauthorized-domain' || isUnauthorizedDomainError(err)) {
          const msg = `Domain unauthorized: ${window.location.hostname}. Please add it to Firebase Console > Authentication > Settings > Authorized domains.`;
          console.warn('[Shivaji Cloud Sync] auth/unauthorized-domain:', msg);
          if (isMounted) {
            setAuthError(msg);
            setSyncError(`Unauthorized domain (${window.location.hostname})`);
          }
          return;
        }
        console.error('Firebase redirect result error:', err);
      })
      .finally(() => {
        redirectSettled = true;
        markReadyIfSettled();
      });

    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (!isMounted) return;

      if (u && !u.isAnonymous) {
        // Avoid redundant verification if login() already verified this exact UID
        if (verifiedUidRef.current === u.uid && authRoleRef.current !== null) {
          authStateResolved = true;
          markReadyIfSettled();
          return;
        }
        await verifyZeroTrustUser(u);
      } else {
        // Keep any Access Denied error banner visible when signOut was triggered by Zero-Trust rejection
        if (!isSigningOutRef.current) {
          clearAllAuthAndCloudState();
        }
      }

      authStateResolved = true;
      markReadyIfSettled();
    });

    return () => {
      isMounted = false;
      clearTimeout(readyFallbackTimer);
      unsubscribe();
    };
  }, [verifyZeroTrustUser, clearAllAuthAndCloudState]);

  // --- Real-Time Sync (Strictly Guarded to Zero-Trust Verified Owner / Staff Sessions) ---
  useEffect(() => {
    detachAllListeners();

    if (
      !db ||
      !user ||
      user.isAnonymous ||
      !authRole ||
      isSigningOutRef.current ||
      !auth?.currentUser ||
      auth.currentUser.uid !== user.uid
    ) {
      setFbCategories([]);
      setFbProducts([]);
      setFbTransactions([]);
      setFbFrpRecords([]);
      setFbKhataParties([]);
      setFbKhataEntries([]);
      setFbShopExpenses([]);
      setFbGallaClosings([]);
      setFbRepairJobs([]);
      setFbShopProfile(null);
      setFbShopBranding(null);
      setFbDeletedRecords([]);
      setFbRemovedEvents([]);
      fbDeletedByCollectionRef.current = {};
      fbDeletedIdSetRef.current = new Set();
      setAllowedStaff([]);
      setFbFromCache(false);
      setFbHasPendingWrites(false);
      setLoading(false);
      setLoadedQueries({ ...ALL_LOADED });
      return;
    }

    setLoading(true);
    setSyncError(null);
    setLoadedQueries({ ...NONE_LOADED });

    const activeUserId = user.uid;
    const actorEmail = authorizedEmail || resolveActorEmail(user);
    const currentRole = authRole;
    const isSessionStillActive = () =>
      !isSigningOutRef.current && !!auth?.currentUser && auth.currentUser.uid === activeUserId;

    // Shared Shop Workspace + Legacy Owner UID backward-compatible merged listeners
    const syncMeta: Record<string, { fromCache: boolean; hasPendingWrites: boolean }> = {
      categories: { fromCache: false, hasPendingWrites: false },
      products: { fromCache: false, hasPendingWrites: false },
      transactions: { fromCache: false, hasPendingWrites: false },
      frp_records: { fromCache: false, hasPendingWrites: false },
      khata_parties: { fromCache: false, hasPendingWrites: false },
      khata_entries: { fromCache: false, hasPendingWrites: false },
      shop_expenses: { fromCache: false, hasPendingWrites: false },
      galla_closings: { fromCache: false, hasPendingWrites: false },
      repair_jobs: { fromCache: false, hasPendingWrites: false },
      shop_profiles: { fromCache: false, hasPendingWrites: false },
      shop_settings: { fromCache: false, hasPendingWrites: false }
    };
    const deniedCollections = new Set<string>();

    const updateAggregatedSyncMeta = () => {
      const vals = Object.values(syncMeta);
      const anyFromCache = vals.some((v) => v.fromCache);
      setFbFromCache(anyFromCache);
      setFbHasPendingWrites(vals.some((v) => v.hasPendingWrites));
      if (!anyFromCache) {
        setFbOfflineDegraded(false);
      }
    };

    const reportListenerError = (collectionLabel: string, op: OperationType, error: any) => {
      if (!isSessionStillActive()) return;
      // Silently handle transient offline / mobile network unavailable states without noisy errors or popups
      if (isTransientOfflineError(error)) {
        setFbOfflineDegraded(true);
        return;
      }
      handleFirestoreError(error, op, collectionLabel);
      if (isUnauthorizedDomainError(error)) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'domain';
        console.warn(`[Shivaji Cloud Sync] auth/unauthorized-domain on ${collectionLabel} (${host}).`);
        setSyncError(`Unauthorized domain (${host}) — add to Firebase Authorized Domains.`);
      } else if (isFirestorePermissionError(error) || isPermissionDeniedError(error)) {
        deniedCollections.add(collectionLabel);
        console.warn(
          `[Shivaji Cloud Sync] permission-denied on ${collectionLabel}. Publish updated Firestore Rules for shivaji-20469.`
        );
        setSyncError(
          `Permission denied (${Array.from(deniedCollections).join(', ')}) — publish Firestore Rules in Firebase Console.`
        );
      } else {
        setSyncError(`Firebase sync error (${collectionLabel}): ${error?.message || 'Connection failed'}`);
      }
    };

    const listeners: (() => void)[] = [];

    // Helper: subscribe to both `shopId == 'shivaji_mobile_main'` AND legacy `userId == LEGACY_OWNER_UID`
    // Shared workspace docs always take precedence over legacy copies with the same logical ID.
    const subscribeMergedCollection = <T,>(
      colName: string,
      maxDocs: number,
      metaKey: keyof typeof syncMeta,
      loadedKey: keyof typeof NONE_LOADED,
      mapDoc: (rawId: string, data: any) => { logicalId: string; item: T } | null,
      onMerged: (items: T[], meta: { fromCache: boolean; hasPendingWrites: boolean }) => void
    ) => {
      const sharedMap = new Map<string, T>();
      const legacyMap = new Map<string, T>();
      const sharedDocIds = new Map<string, Set<string>>();
      const legacyDocIds = new Map<string, Set<string>>();
      let sharedFromCache = true;
      let legacyFromCache = true;
      let sharedLoaded = false;
      let legacyLoaded = false;
      let sharedPending = false;
      let legacyPending = false;
      let sharedErrored = false;
      let legacyErrored = false;

      const emitMerged = (removedCandidates?: string[]) => {
        const merged = new Map<string, T>();
        legacyMap.forEach((val, key) => merged.set(key, val));
        sharedMap.forEach((val, key) => merged.set(key, val));

        const combinedDocIds = new Map<string, Set<string>>();
        const recordDocIds = (src: Map<string, Set<string>>) => {
          src.forEach((idSet, logicalId) => {
            let target = combinedDocIds.get(logicalId);
            if (!target) {
              target = new Set<string>();
              combinedDocIds.set(logicalId, target);
            }
            idSet.forEach((did) => target!.add(did));
          });
        };
        recordDocIds(legacyDocIds);
        recordDocIds(sharedDocIds);
        cloudDocIdsRef.current[colName] = combinedDocIds;

        // If the primary shared listener errored, keep fromCache=true so downstream
        // reconciliation NEVER mistakes an errored/empty response for deleted cloud data.
        const fromCache =
          sharedErrored || !sharedLoaded || !legacyLoaded || sharedFromCache || legacyFromCache;
        const hasPendingWrites = sharedPending || legacyPending;
        syncMeta[metaKey].fromCache = fromCache;
        syncMeta[metaKey].hasPendingWrites = hasPendingWrites;
        updateAggregatedSyncMeta();
        onMerged(Array.from(merged.values()), { fromCache, hasPendingWrites });

        // Do NOT emit automatic removal events from snapshot diffs — deletions only happen
        // via explicit user Delete clicks recorded in `deleted_records`.
        void removedCandidates;
      };

      const sharedQuery = query(collection(db, colName), where('shopId', '==', SHARED_SHOP_ID), limit(maxDocs));
      const legacyQuery = query(collection(db, colName), where('userId', '==', LEGACY_OWNER_UID), limit(maxDocs));

      const unsubShared = onSnapshot(
        sharedQuery,
        { includeMetadataChanges: true },
        (snapshot) => {
          sharedLoaded = true;
          sharedErrored = false;
          sharedFromCache = snapshot.metadata.fromCache;
          sharedPending = snapshot.metadata.hasPendingWrites;
          const removedCandidates: string[] = [];
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              const rawId = stripDocPrefix(change.doc.id, activeUserId);
              const d = change.doc.data() as Record<string, any> | undefined;
              const logicalId = String(d?.id || d?.key || rawId || '').trim();
              if (logicalId) removedCandidates.push(logicalId);
            }
          });
          sharedMap.clear();
          sharedDocIds.clear();
          snapshot.forEach((docSnap) => {
            const rawId = stripDocPrefix(docSnap.id, activeUserId);
            const mapped = mapDoc(rawId, docSnap.data());
            if (mapped) {
              sharedMap.set(mapped.logicalId, mapped.item);
              let set = sharedDocIds.get(mapped.logicalId);
              if (!set) {
                set = new Set<string>();
                sharedDocIds.set(mapped.logicalId, set);
              }
              set.add(docSnap.id);
            }
          });
          emitMerged(removedCandidates);
          setLoadedQueries((prev) => ({ ...prev, [loadedKey]: true }));
        },
        (error) => {
          sharedLoaded = true;
          sharedErrored = true;
          sharedFromCache = true;
          syncMeta[metaKey].fromCache = true;
          updateAggregatedSyncMeta();
          reportListenerError(colName, OperationType.LIST, error);
          setLoadedQueries((prev) => ({ ...prev, [loadedKey]: true }));
        }
      );

      const unsubLegacy = onSnapshot(
        legacyQuery,
        { includeMetadataChanges: true },
        (snapshot) => {
          legacyLoaded = true;
          legacyErrored = false;
          legacyFromCache = snapshot.metadata.fromCache;
          legacyPending = snapshot.metadata.hasPendingWrites;
          const removedCandidates: string[] = [];
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              const rawId = stripDocPrefix(change.doc.id, activeUserId);
              const d = change.doc.data() as Record<string, any> | undefined;
              const logicalId = String(d?.id || d?.key || rawId || '').trim();
              if (logicalId) removedCandidates.push(logicalId);
            }
          });
          legacyMap.clear();
          legacyDocIds.clear();
          snapshot.forEach((docSnap) => {
            const rawData = docSnap.data() as Record<string, any>;
            // Skip docs already carrying another shopId; include docs with no shopId or our shared shopId
            if (rawData?.shopId && rawData.shopId !== SHARED_SHOP_ID) return;
            const rawId = stripDocPrefix(docSnap.id, activeUserId);
            const mapped = mapDoc(rawId, rawData);
            if (mapped) {
              legacyMap.set(mapped.logicalId, mapped.item);
              let set = legacyDocIds.get(mapped.logicalId);
              if (!set) {
                set = new Set<string>();
                legacyDocIds.set(mapped.logicalId, set);
              }
              set.add(docSnap.id);
            }
          });
          if (!sharedErrored) {
            emitMerged(removedCandidates);
          }
        },
        (error) => {
          legacyLoaded = true;
          legacyErrored = true;
          legacyFromCache = false;
          // Only re-emit merged data when the primary shared listener is healthy
          if (!sharedErrored && sharedLoaded) {
            emitMerged();
          } else {
            syncMeta[metaKey].fromCache = true;
            updateAggregatedSyncMeta();
          }
          if (isTransientOfflineError(error)) {
            setFbOfflineDegraded(true);
            return;
          }
          if (isFirestorePermissionError(error)) {
            console.warn(
              `[Shivaji Cloud Sync] Legacy query permission-denied for ${colName} (primary shopId listener remains active):`,
              error?.code || error?.message
            );
          } else {
            console.warn(`Legacy Owner query skipped for ${colName}:`, error?.code || error?.message);
          }
        }
      );

      listeners.push(unsubShared, unsubLegacy);
    };

    // 1. Sync Categories
    subscribeMergedCollection<Category>(
      'categories',
      200,
      'categories',
      'categories',
      (rawKey, data) => {
        const resolvedKey = String(data?.key || rawKey || '').trim();
        if (!resolvedKey) return null;
        return {
          logicalId: resolvedKey,
          item: {
            key: resolvedKey,
            name: data.name || resolvedKey,
            icon: data.icon || 'Layers',
            gradientFrom: data.gradientFrom || '#5B8DEF',
            gradientTo: data.gradientTo || '#2DD4BF',
            ...(Array.isArray(data.subTags)
              ? {
                  subTags: data.subTags
                    .filter((t: any) => typeof t === 'string' && t.trim())
                    .map((t: string) => t.trim())
                    .slice(0, 40)
                }
              : {}),
            ...(data.isServiceOnly !== undefined
              ? { isServiceOnly: Boolean(data.isServiceOnly) }
              : {}),
            ...(typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
              ? { sortOrder: Math.round(data.sortOrder) }
              : {}),
            userId: data.userId || activeUserId,
            shopId: SHARED_SHOP_ID,
            createdBy: data.createdBy
          }
        };
      },
      (items, meta) => {
        setFbCategories(items);
        const existingKeys = new Set(items.map((c) => c.key));

        // Only Owner seeds default categories into the shared workspace
        const canSeedDefaults =
          currentRole === 'owner' && (!meta.fromCache || (typeof navigator !== 'undefined' && !navigator.onLine));
        if (canSeedDefaults && isSessionStillActive() && db) {
          let deletedKeys = new Set<string>();
          try {
            const rawDel = localStorage.getItem('ap_deleted_category_keys');
            if (rawDel) {
              const parsed = JSON.parse(rawDel);
              if (Array.isArray(parsed)) deletedKeys = new Set(parsed);
            }
          } catch {}

          DEFAULT_CATEGORIES.forEach((defaultCat) => {
            if (deletedKeys.has(defaultCat.key)) return;
            const syncTag = `${SHARED_SHOP_ID}:${defaultCat.key}`;
            if (!existingKeys.has(defaultCat.key) && !syncedDefaultCatsRef.current.has(syncTag)) {
              syncedDefaultCatsRef.current.add(syncTag);
              const docId = `${SHARED_SHOP_ID}_${defaultCat.key}`;
              setDoc(
                doc(db, 'categories', docId),
                {
                  name: defaultCat.name,
                  key: defaultCat.key,
                  icon: defaultCat.icon,
                  gradientFrom: defaultCat.gradientFrom,
                  gradientTo: defaultCat.gradientTo,
                  subTags: Array.isArray(defaultCat.subTags) ? [...defaultCat.subTags] : [],
                  isServiceOnly: Boolean(defaultCat.isServiceOnly),
                  sortOrder: typeof defaultCat.sortOrder === 'number' ? defaultCat.sortOrder : 99,
                  shopId: SHARED_SHOP_ID,
                  userId: activeUserId,
                  createdBy: actorEmail
                },
                { merge: true }
              ).catch((err) => {
                syncedDefaultCatsRef.current.delete(syncTag);
                reportListenerError('categories', OperationType.CREATE, err);
              });
            }
          });
        }
      }
    );

    // 2. Sync Products
    subscribeMergedCollection<Product>(
      'products',
      1500,
      'products',
      'products',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as Product), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => setFbProducts(items)
    );

    // 3. Sync Transactions
    subscribeMergedCollection<Transaction>(
      'transactions',
      2000,
      'transactions',
      'transactions',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as Transaction), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setFbTransactions(items);
      }
    );

    // 4. Sync FRP Records
    subscribeMergedCollection<FrpRecord>(
      'frp_records',
      1500,
      'frp_records',
      'frpRecords',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as FrpRecord), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setFbFrpRecords(items);
      }
    );

    // 5. Sync Khata Parties
    subscribeMergedCollection<KhataParty>(
      'khata_parties',
      1000,
      'khata_parties',
      'khataParties',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as KhataParty), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        setFbKhataParties(items);
      }
    );

    // 6. Sync Khata Entries
    subscribeMergedCollection<KhataEntry>(
      'khata_entries',
      2500,
      'khata_entries',
      'khataEntries',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as KhataEntry), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setFbKhataEntries(items);
      }
    );

    // 7. Sync Shop Expenses
    subscribeMergedCollection<ShopExpense>(
      'shop_expenses',
      2000,
      'shop_expenses',
      'shopExpenses',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as ShopExpense), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setFbShopExpenses(items);
      }
    );

    // 8. Sync Galla Closings
    subscribeMergedCollection<GallaClosing>(
      'galla_closings',
      750,
      'galla_closings',
      'gallaClosings',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as GallaClosing), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
        setFbGallaClosings(items);
      }
    );

    // 9. Sync Repair Jobs
    subscribeMergedCollection<RepairJob>(
      'repair_jobs',
      1500,
      'repair_jobs',
      'repairJobs',
      (rawId, data) => {
        const id = String(data?.id || rawId || '').trim();
        if (!id) return null;
        return { logicalId: id, item: { ...(data as RepairJob), id, shopId: SHARED_SHOP_ID } };
      },
      (items) => {
        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setFbRepairJobs(items);
      }
    );

    // 10. Sync Shared Shop Profile (with legacy Owner UID document fallback)
    let sharedProfileData: ShopProfile | null = null;
    let legacyProfileData: ShopProfile | null = null;

    const toShopProfile = (data: any): ShopProfile => ({
      shopName: data.shopName || '',
      tagline: data.tagline || '',
      address: data.address || '',
      phone: data.phone || '',
      gstin: data.gstin || '',
      upiId: data.upiId || '',
      receiptFooter: data.receiptFooter || '',
      instagramHandle: data.instagramHandle || '',
      instagramUrl: data.instagramUrl || '',
      shopId: SHARED_SHOP_ID,
      createdBy: data.createdBy
    });

    const emitShopProfile = () => {
      setFbShopProfile(sharedProfileData || legacyProfileData || null);
    };

    const unsubSharedProfile = onSnapshot(
      doc(db, 'shop_profiles', SHARED_SHOP_ID),
      { includeMetadataChanges: true },
      (docSnap) => {
        syncMeta.shop_profiles.fromCache = docSnap.metadata.fromCache;
        syncMeta.shop_profiles.hasPendingWrites = docSnap.metadata.hasPendingWrites;
        updateAggregatedSyncMeta();
        sharedProfileData = docSnap.exists() ? toShopProfile(docSnap.data()) : null;
        emitShopProfile();
        setLoadedQueries((prev) => ({ ...prev, shopProfile: true }));
      },
      (error) => {
        syncMeta.shop_profiles.fromCache = false;
        updateAggregatedSyncMeta();
        reportListenerError('shop_profiles', OperationType.GET, error);
        setLoadedQueries((prev) => ({ ...prev, shopProfile: true }));
      }
    );

    const unsubLegacyProfile = onSnapshot(
      doc(db, 'shop_profiles', LEGACY_OWNER_UID),
      (docSnap) => {
        legacyProfileData = docSnap.exists() ? toShopProfile(docSnap.data()) : null;
        emitShopProfile();
      },
      (error) => {
        if (isTransientOfflineError(error)) {
          setFbOfflineDegraded(true);
          return;
        }
        console.warn('Legacy shop_profiles fallback skipped:', error?.code || error?.message);
      }
    );

    const unsubShopSettings = onSnapshot(
      doc(db, 'shop_settings', SHARED_SHOP_ID),
      { includeMetadataChanges: true },
      (docSnap) => {
        syncMeta.shop_settings.fromCache = docSnap.metadata.fromCache;
        syncMeta.shop_settings.hasPendingWrites = docSnap.metadata.hasPendingWrites;
        updateAggregatedSyncMeta();
        if (docSnap.exists()) {
          const data = docSnap.data() as any;
          const parsedQuickItems = Array.isArray(data.quickRepairItems)
            ? Array.from(
                new Set(
                  data.quickRepairItems
                    .filter((item: unknown): item is string => typeof item === 'string')
                    .map((item: string) => item.trim().slice(0, 60))
                    .filter((item: string) => item.length > 0)
                )
              ).slice(0, 40)
            : undefined;
          setFbShopBranding({
            customLogoDataUrl: typeof data.customLogoDataUrl === 'string' ? data.customLogoDataUrl : '',
            upiQrImageDataUrl: typeof data.upiQrImageDataUrl === 'string' ? data.upiQrImageDataUrl : '',
            authorizedSignatureName:
              typeof data.authorizedSignatureName === 'string' && data.authorizedSignatureName.trim()
                ? data.authorizedSignatureName.trim()
                : DEFAULT_SHOP_BRANDING.authorizedSignatureName,
            ...(parsedQuickItems !== undefined ? { quickRepairItems: parsedQuickItems } : {}),
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
            shopId: SHARED_SHOP_ID,
            userId: typeof data.userId === 'string' ? data.userId : undefined,
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined
          });
        } else {
          setFbShopBranding(null);
        }
      },
      (error) => {
        syncMeta.shop_settings.fromCache = false;
        updateAggregatedSyncMeta();
        if (isTransientOfflineError(error)) {
          setFbOfflineDegraded(true);
          return;
        }
        reportListenerError('shop_settings', OperationType.GET, error);
      }
    );

    listeners.push(unsubSharedProfile, unsubLegacyProfile, unsubShopSettings);

    // 10b. Central Multi-Device Cloud Tombstones (`deleted_records` collection)
    const applyCloudTombstoneSnapshot = (docs: Array<{ id: string; data: () => any }>) => {
      const list: CloudDeletedRecord[] = [];
      const byCol: Record<string, Set<string>> = {};
      const allIds = new Set<string>();
      docs.forEach((docSnap) => {
        const data = (docSnap.data() || {}) as Partial<CloudDeletedRecord>;
        const rawId = cleanStr(data.id || docSnap.id, 160);
        const strippedId = stripDocPrefix(rawId, activeUserId);
        const col = cleanStr(data.collection, 64);
        if (!rawId || !col) return;
        const deletedAt = Number(data.deletedAt) || Date.now();
        list.push({
          id: strippedId || rawId,
          collection: col,
          shopId: cleanStr(data.shopId, 80, SHARED_SHOP_ID),
          deletedAt
        });
        if (!byCol[col]) byCol[col] = new Set<string>();
        byCol[col].add(rawId);
        if (strippedId) byCol[col].add(strippedId);
        allIds.add(rawId);
        if (strippedId) allIds.add(strippedId);
      });
      fbDeletedByCollectionRef.current = byCol;
      fbDeletedIdSetRef.current = allIds;
      setFbDeletedRecords(list);
    };

    const deletedRecordsQuery = query(
      collection(db, 'deleted_records'),
      where('shopId', '==', SHARED_SHOP_ID),
      limit(2500)
    );
    // Initial explicit fetch on startup/login in addition to real-time onSnapshot
    getDocs(deletedRecordsQuery)
      .then((snap) => {
        if (!isSessionStillActive()) return;
        const mapped: Array<{ id: string; data: () => any }> = [];
        snap.forEach((d) => mapped.push({ id: d.id, data: () => d.data() }));
        applyCloudTombstoneSnapshot(mapped);
      })
      .catch((err) => {
        if (isTransientOfflineError(err)) {
          setFbOfflineDegraded(true);
          return;
        }
        if (isFirestorePermissionError(err) || isUnauthorizedDomainError(err)) {
          reportListenerError('deleted_records', OperationType.LIST, err);
          return;
        }
        console.warn('[Shivaji Cloud Sync] deleted_records initial fetch skipped:', err?.code || err?.message);
      });

    const unsubDeletedRecords = onSnapshot(
      deletedRecordsQuery,
      (snapshot) => {
        if (!isSessionStillActive()) return;
        const mapped: Array<{ id: string; data: () => any }> = [];
        snapshot.forEach((d) => mapped.push({ id: d.id, data: () => d.data() }));
        applyCloudTombstoneSnapshot(mapped);
      },
      (error) => {
        if (isTransientOfflineError(error)) {
          setFbOfflineDegraded(true);
          return;
        }
        if (isFirestorePermissionError(error) || isUnauthorizedDomainError(error)) {
          reportListenerError('deleted_records', OperationType.LIST, error);
          return;
        }
        console.warn('[Shivaji Cloud Sync] deleted_records listener skipped:', error?.code || error?.message);
      }
    );
    listeners.push(unsubDeletedRecords);

    // 11. Role-Specific Zero-Trust Staff Watchers
    if (currentRole === 'owner') {
      const staffListQuery = query(collection(db, 'allowed_staff'), limit(100));
      const unsubAllowedStaff = onSnapshot(
        staffListQuery,
        (snapshot) => {
          const list: AllowedStaffMember[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as Partial<AllowedStaffMember>;
            const email = cleanStr(data.email || docSnap.id, 254).toLowerCase();
            if (!email) return;
            list.push({
              name: cleanStr(data.name, 100, email.split('@')[0]),
              email,
              role: 'staff',
              active: data.active === true,
              addedAt: cleanStr(data.addedAt, 64, new Date().toISOString()),
              addedBy: data.addedBy ? cleanStr(data.addedBy, 254) : undefined
            });
          });
          list.sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
          setAllowedStaff(list);
        },
        (error) => {
          reportListenerError('allowed_staff', OperationType.LIST, error);
        }
      );
      listeners.push(unsubAllowedStaff);
    } else if (currentRole === 'staff' && actorEmail) {
      // Real-time revocation watcher: if Owner removes or deactivates this Staff Gmail, sign out immediately
      const ownStaffRef = doc(db, 'allowed_staff', actorEmail);
      const unsubOwnStaff = onSnapshot(
        ownStaffRef,
        { includeMetadataChanges: true },
        (snap) => {
          if (!isSessionStillActive()) return;
          const fromCache = snap.metadata.fromCache;
          if (!snap.exists()) {
            if (!fromCache) {
              forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
            }
            return;
          }
          const data = snap.data() as Partial<AllowedStaffMember>;
          if (data?.active !== true) {
            forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
            return;
          }
          setStaffProfile({
            name: cleanStr(data.name, 100, user.displayName || actorEmail.split('@')[0]),
            email: actorEmail,
            role: 'staff',
            active: true,
            addedAt: cleanStr(data.addedAt, 64, new Date().toISOString()),
            addedBy: data.addedBy ? cleanStr(data.addedBy, 254) : undefined
          });
        },
        (error) => {
          if (isFirestorePermissionError(error) && isSessionStillActive()) {
            forceDenyAndSignOut(ACCESS_DENIED_MESSAGE);
          }
        }
      );
      listeners.push(unsubOwnStaff);
    }

    activeUnsubsRef.current = listeners;

    const checkLoadedTimer = setTimeout(() => {
      setLoading(false);
    }, 1500);

    return () => {
      detachAllListeners();
      clearTimeout(checkLoadedTimer);
    };
  }, [user, authRole, authorizedEmail, db, detachAllListeners, forceDenyAndSignOut]);

  // Turn off initial loading state when dbLoaded
  useEffect(() => {
    if (dbLoaded) {
      setLoading(false);
    }
  }, [dbLoaded]);

  // --- Authentication Actions (Zero-Trust Popup-First Google Sign-In) ---
  const login = async (_selectedRole?: ZeroTrustRole): Promise<{ success: boolean; error?: string }> => {
    if (!auth || !googleProvider) {
      return { success: false, error: 'Firebase Auth is not initialized.' };
    }
    setAuthError(null);
    setSyncError(null);

    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result && result.user) {
        const verification = await verifyZeroTrustUser(result.user);
        if (!verification.authorized) {
          return { success: false, error: verification.error || ACCESS_DENIED_MESSAGE };
        }
        return { success: true };
      }
    } catch (popupError: any) {
      console.warn('Popup sign-in failed:', popupError);
      const errorCode = popupError?.code || '';

      if (errorCode === 'auth/unauthorized-domain' || isUnauthorizedDomainError(popupError)) {
        const errorMsg = `Domain '${window.location.hostname}' is not authorized in Firebase Console > Authentication > Settings > Authorized Domains.`;
        console.warn('[Shivaji Cloud Sync] auth/unauthorized-domain:', errorMsg);
        setAuthError(errorMsg);
        setSyncError(`Unauthorized domain (${window.location.hostname})`);
        return { success: false, error: errorMsg };
      }

      if (
        errorCode === 'auth/popup-blocked' ||
        errorCode === 'auth/operation-not-supported-in-this-environment' ||
        errorCode === 'auth/web-storage-unsupported' ||
        errorCode === 'auth/internal-error'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return { success: true };
        } catch (redirectError: any) {
          const redirectMsg = redirectError?.message || 'Login failed.';
          setAuthError(redirectMsg);
          return { success: false, error: redirectMsg };
        }
      }

      if (errorCode === 'auth/popup-closed-by-user' || errorCode === 'auth/cancelled-popup-request') {
        return { success: false, error: 'Sign-in cancelled.' };
      }

      const defaultMsg = popupError?.message || 'Login failed.';
      setAuthError(defaultMsg);
      return { success: false, error: defaultMsg };
    }

    return { success: true };
  };

  const logout = async () => {
    if (!auth) return;
    isSigningOutRef.current = true;
    try {
      clearAllAuthAndCloudState();
      setAuthError(null);
      await signOut(auth);
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      isSigningOutRef.current = false;
    }
  };

  // --- Owner-Only Staff Gmail Allowlist Actions ---
  const addAllowedStaff = async (
    name: string,
    email: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (authRole !== 'owner' || !db || !user) {
      return { success: false, error: 'Only the Shivaji Mobile Owner can manage staff access.' };
    }

    const cleanName = name.trim().slice(0, 100);
    const emailLower = email.trim().toLowerCase().slice(0, 254);

    if (cleanName.length < 2) {
      return { success: false, error: 'Please enter the staff member name (at least 2 characters).' };
    }
    if (!EMAIL_VALIDATION_RE.test(emailLower)) {
      return { success: false, error: 'Please enter a valid Gmail address.' };
    }
    if (OWNER_EMAIL_SET.has(emailLower)) {
      return { success: false, error: 'This Gmail already has permanent Owner access.' };
    }

    const payload: AllowedStaffMember = {
      name: cleanName,
      email: emailLower,
      role: 'staff',
      active: true,
      addedAt: new Date().toISOString(),
      addedBy: authorizedEmail || resolveActorEmail(user)
    };

    try {
      await setDoc(doc(db, 'allowed_staff', emailLower), cleanFirestoreData(payload), { merge: true });
      return { success: true };
    } catch (err: any) {
      handleFirestoreError(err, OperationType.WRITE, `allowed_staff/${emailLower}`);
      const msg = isFirestorePermissionError(err)
        ? 'Firestore Rules blocked saving allowed_staff. Please publish the updated Zero-Trust Firestore Rules in Firebase Console.'
        : err?.message || 'Failed to add staff member.';
      return { success: false, error: msg };
    }
  };

  const removeAllowedStaff = async (email: string): Promise<{ success: boolean; error?: string }> => {
    if (authRole !== 'owner' || !db || !user) {
      return { success: false, error: 'Only the Shivaji Mobile Owner can revoke staff access.' };
    }

    const emailLower = email.trim().toLowerCase().slice(0, 254);
    if (!emailLower) {
      return { success: false, error: 'Invalid staff email.' };
    }

    try {
      await deleteDoc(doc(db, 'allowed_staff', emailLower));
      return { success: true };
    } catch (err: any) {
      // Fallback: deactivate if delete fails
      try {
        await setDoc(
          doc(db, 'allowed_staff', emailLower),
          { active: false },
          { merge: true }
        );
        return { success: true };
      } catch (fallbackErr: any) {
        handleFirestoreError(fallbackErr, OperationType.DELETE, `allowed_staff/${emailLower}`);
        const msg = isFirestorePermissionError(fallbackErr)
          ? 'Firestore Rules blocked revoking staff access. Please publish the updated Zero-Trust Firestore Rules.'
          : fallbackErr?.message || 'Failed to remove staff member.';
        return { success: false, error: msg };
      }
    }
  };

  // --- Push Offline local state to Shared Shop Cloud Workspace (shopId: 'shivaji_mobile_main') ---
  const pushLocalToCloud = async (
    localCategories: Category[],
    localProducts: Product[],
    localTransactions: Transaction[],
    localFrpRecords?: FrpRecord[],
    localKhataParties?: KhataParty[],
    localKhataEntries?: KhataEntry[],
    localShopExpenses?: ShopExpense[],
    localGallaClosings?: GallaClosing[],
    localRepairJobs?: RepairJob[],
    localShopProfile?: ShopProfile,
    localBrandingSettings?: ShopBrandingSettings,
    isLocallyDeleted?: (collection: string, docId: string) => boolean,
    options?: { bypassTombstones?: boolean }
  ): Promise<PushSyncResult> => {
    const activeUser =
      user && !user.isAnonymous
        ? user
        : auth?.currentUser && !auth.currentUser.isAnonymous
        ? auth.currentUser
        : null;

    if (!db || !activeUser || !authRole) {
      return {
        pushedCount: 0,
        failedCollections: [],
        permissionDenied: false,
        errorMessage: 'Please sign in with an authorized Google account first to sync with Firebase.'
      };
    }

    const bypassTombstones = Boolean(options?.bypassTombstones);

    // Refresh cloud deleted_records tombstones before normal background pushes so deleted IDs do not resurrect.
    // Skip when the user explicitly imports a backup JSON file (`bypassTombstones: true`).
    if (!bypassTombstones && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        const delSnap = await getDocs(
          query(collection(db, 'deleted_records'), where('shopId', '==', SHARED_SHOP_ID), limit(2500))
        );
        const byCol: Record<string, Set<string>> = { ...fbDeletedByCollectionRef.current };
        const allIds = new Set<string>(fbDeletedIdSetRef.current);
        delSnap.forEach((d) => {
          const data = d.data() as Partial<CloudDeletedRecord>;
          const rawId = cleanStr(data?.id || d.id, 160);
          const strippedId = stripDocPrefix(rawId, activeUser.uid);
          const col = cleanStr(data?.collection, 64);
          if (col && rawId) {
            if (!byCol[col]) byCol[col] = new Set<string>();
            byCol[col].add(rawId);
            if (strippedId) byCol[col].add(strippedId);
            allIds.add(rawId);
            if (strippedId) allIds.add(strippedId);
          }
        });
        fbDeletedByCollectionRef.current = byCol;
        fbDeletedIdSetRef.current = allIds;
      } catch (tombErr: any) {
        if (!isTransientOfflineError(tombErr)) {
          console.warn(
            '[Shivaji Cloud Sync] Could not refresh deleted_records before push:',
            tombErr?.code || tombErr?.message
          );
          if (isFirestorePermissionError(tombErr) || isUnauthorizedDomainError(tombErr)) {
            handleFirestoreError(tombErr, OperationType.LIST, 'deleted_records');
            setSyncError('Permission denied (deleted_records) — publish Firestore Rules in Firebase Console.');
          }
        }
      }
    }

    const activeUserId = activeUser.uid;
    const isTombstoned = (colName: string, docId: string): boolean => {
      if (bypassTombstones) return false;
      if (!docId) return true;
      if (isLocallyDeleted?.(colName, docId)) return true;
      const stripped = stripDocPrefix(docId, activeUserId);
      const colSet = fbDeletedByCollectionRef.current[colName];
      if (
        colSet &&
        (colSet.has(docId) ||
          colSet.has(stripped) ||
          colSet.has(`${SHARED_SHOP_ID}_${stripped}`))
      ) {
        return true;
      }
      return false;
    };

    const actorEmail = authorizedEmail || resolveActorEmail(activeUser);
    type SyncOp = { ref: ReturnType<typeof doc>; data: Record<string, any>; label: string };
    const buckets: { name: string; ops: SyncOp[] }[] = [];

    const addBucket = (name: string, ops: SyncOp[]) => {
      if (ops.length > 0) buckets.push({ name, ops });
    };

    // 1. Categories (Owner-only write)
    if (authRole === 'owner') {
      addBucket(
        'categories',
        localCategories
          .filter((cat) => !isTombstoned('categories', cat.key))
          .map((cat) => {
            const data = sanitizeCategoryPayload(cat, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'categories', `${SHARED_SHOP_ID}_${data.key}`), data, label: data.key };
          })
          .filter((x): x is SyncOp => !!x)
      );

      // 2. Products (Owner-only bulk upsert; Staff only updates stock via live sales)
      addBucket(
        'products',
        localProducts
          .filter((prod) => !isTombstoned('products', prod.id))
          .map((prod) => {
            const data = sanitizeProductPayload(prod, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'products', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 3. Transactions
    addBucket(
      'transactions',
      localTransactions
        .filter((tx) => {
          if (isTombstoned('transactions', tx.id)) return false;
          const linkedFrpId =
            tx.frpRecordId || (tx.id.startsWith('tx_frp_') ? tx.id.slice('tx_frp_'.length) : '');
          if (linkedFrpId && isTombstoned('frp_records', linkedFrpId)) return false;
          return true;
        })
        .map((tx) => {
          const data = sanitizeTransactionPayload(tx, activeUserId, actorEmail);
          if (!data) return null;
          return { ref: doc(db, 'transactions', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
        })
        .filter((x): x is SyncOp => !!x)
    );

    // 4. FRP / Software Records
    if (localFrpRecords && localFrpRecords.length > 0) {
      addBucket(
        'frp_records',
        localFrpRecords
          .filter((frp) => !isTombstoned('frp_records', frp.id))
          .map((frp) => {
            const data = sanitizeFrpRecordPayload(frp, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'frp_records', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 5. Khata Parties
    if (localKhataParties && localKhataParties.length > 0) {
      addBucket(
        'khata_parties',
        localKhataParties
          .filter((party) => !isTombstoned('khata_parties', party.id))
          .map((party) => {
            const data = sanitizeKhataPartyPayload(party, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'khata_parties', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 6. Khata Entries
    if (localKhataEntries && localKhataEntries.length > 0) {
      addBucket(
        'khata_entries',
        localKhataEntries
          .filter(
            (entry) =>
              !isTombstoned('khata_entries', entry.id) &&
              !isTombstoned('khata_parties', entry.partyId)
          )
          .map((entry) => {
            const data = sanitizeKhataEntryPayload(entry, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'khata_entries', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 7. Shop Expenses
    if (localShopExpenses && localShopExpenses.length > 0) {
      addBucket(
        'shop_expenses',
        localShopExpenses
          .filter((exp) => !isTombstoned('shop_expenses', exp.id))
          .map((exp) => {
            const data = sanitizeShopExpensePayload(exp, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'shop_expenses', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 8. Galla Closings
    if (localGallaClosings && localGallaClosings.length > 0) {
      addBucket(
        'galla_closings',
        localGallaClosings
          .filter((gc) => !isTombstoned('galla_closings', gc.id))
          .map((gc) => {
            const data = sanitizeGallaClosingPayload(gc, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'galla_closings', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 9. Repair Jobs
    if (localRepairJobs && localRepairJobs.length > 0) {
      addBucket(
        'repair_jobs',
        localRepairJobs
          .filter((rj) => !isTombstoned('repair_jobs', rj.id))
          .map((rj) => {
            const data = sanitizeRepairJobPayload(rj, activeUserId, actorEmail);
            if (!data) return null;
            return { ref: doc(db, 'repair_jobs', `${SHARED_SHOP_ID}_${data.id}`), data, label: data.id };
          })
          .filter((x): x is SyncOp => !!x)
      );
    }

    // 10. Shared Shop Profile (Owner-only write)
    if (authRole === 'owner' && localShopProfile && localShopProfile.shopName?.trim()) {
      addBucket('shop_profiles', [
        {
          ref: doc(db, 'shop_profiles', SHARED_SHOP_ID),
          label: SHARED_SHOP_ID,
          data: cleanFirestoreData({
            shopName: cleanStr(localShopProfile.shopName, 120, 'Shivaji Mobile'),
            tagline: cleanStr(localShopProfile.tagline, 200),
            address: cleanStr(localShopProfile.address, 300),
            phone: cleanStr(localShopProfile.phone, 40),
            gstin: cleanStr(localShopProfile.gstin, 32),
            upiId: cleanStr(localShopProfile.upiId, 120),
            receiptFooter: cleanStr(localShopProfile.receiptFooter, 240),
            instagramHandle: cleanStr(localShopProfile.instagramHandle, 80),
            instagramUrl: cleanStr(localShopProfile.instagramUrl, 300),
            updatedAt: new Date().toISOString(),
            shopId: SHARED_SHOP_ID,
            userId: activeUserId,
            createdBy: cleanStr(localShopProfile.createdBy, 254, actorEmail)
          })
        }
      ]);
    }

    // 11. Shared Shop Branding Settings (Owner-only write -> shop_settings/shivaji_mobile_main)
    if (authRole === 'owner' && localBrandingSettings) {
      addBucket('shop_settings', [
        {
          ref: doc(db, 'shop_settings', SHARED_SHOP_ID),
          label: SHARED_SHOP_ID,
          data: cleanFirestoreData({
            customLogoDataUrl:
              typeof localBrandingSettings.customLogoDataUrl === 'string'
                ? localBrandingSettings.customLogoDataUrl.trim().slice(0, 180000)
                : '',
            upiQrImageDataUrl:
              typeof localBrandingSettings.upiQrImageDataUrl === 'string'
                ? localBrandingSettings.upiQrImageDataUrl.trim().slice(0, 260000)
                : '',
            authorizedSignatureName: cleanStr(
              localBrandingSettings.authorizedSignatureName,
              100,
              DEFAULT_SHOP_BRANDING.authorizedSignatureName
            ),
            ...(Array.isArray(localBrandingSettings.quickRepairItems)
              ? {
                  quickRepairItems: localBrandingSettings.quickRepairItems
                    .filter((item): item is string => typeof item === 'string')
                    .map((item) => item.trim().slice(0, 60))
                    .filter((item) => item.length > 0)
                    .slice(0, 40)
                }
              : {}),
            updatedAt: new Date().toISOString(),
            shopId: SHARED_SHOP_ID,
            userId: activeUserId,
            createdBy: cleanStr(localBrandingSettings.createdBy, 254, actorEmail)
          })
        }
      ]);
    }

    const CHUNK_SIZE = 400;
    let pushedCount = 0;
    const failedCollections: string[] = [];
    let permissionDenied = false;
    let hadTransientOfflineFailure = false;
    let firstErrorMsg: string | null = null;

    for (const bucket of buckets) {
      let bucketHadHardFailure = false;
      for (let i = 0; i < bucket.ops.length; i += CHUNK_SIZE) {
        const chunk = bucket.ops.slice(i, i + CHUNK_SIZE);
        try {
          const batch = writeBatch(db);
          chunk.forEach(({ ref, data }) => {
            if (bucket.name === 'frp_records') {
              batch.set(ref, data);
            } else {
              batch.set(ref, data, { merge: true });
            }
          });
          await batch.commit();
          pushedCount += chunk.length;
        } catch (batchErr: any) {
          if (isTransientOfflineError(batchErr)) {
            hadTransientOfflineFailure = true;
            setFbOfflineDegraded(true);
            continue;
          }
          handleFirestoreError(batchErr, OperationType.WRITE, `pushLocalToCloud/${bucket.name}`);
          if (isFirestorePermissionError(batchErr)) {
            permissionDenied = true;
          }
          if (!firstErrorMsg) {
            firstErrorMsg = batchErr?.message || String(batchErr);
          }

          let consecutivePermErrors = 0;
          for (const op of chunk) {
            try {
              if (bucket.name === 'frp_records') {
                await setDoc(op.ref, op.data);
              } else {
                await setDoc(op.ref, op.data, { merge: true });
              }
              pushedCount += 1;
              consecutivePermErrors = 0;
            } catch (docErr: any) {
              if (isTransientOfflineError(docErr)) {
                hadTransientOfflineFailure = true;
                setFbOfflineDegraded(true);
                break;
              }
              bucketHadHardFailure = true;
              handleFirestoreError(docErr, OperationType.WRITE, op.ref.path);
              if (isFirestorePermissionError(docErr)) {
                permissionDenied = true;
                consecutivePermErrors += 1;
                if (consecutivePermErrors >= 2) break;
              }
            }
          }
        }
      }
      if (bucketHadHardFailure && !failedCollections.includes(bucket.name)) {
        failedCollections.push(bucket.name);
      }
    }

    if (failedCollections.length > 0) {
      const msg = permissionDenied
        ? `Firebase Firestore Rules blocked: ${failedCollections.join(', ')}. Firebase Console (shivaji-20469) > Firestore Database > Rules publish karein.`
        : `Sync incomplete for: ${failedCollections.join(', ')} (${firstErrorMsg || 'network/validation error'})`;
      setSyncError(msg);
      return {
        pushedCount,
        failedCollections,
        permissionDenied,
        errorMessage: msg
      };
    }

    setSyncError(null);
    if (!hadTransientOfflineFailure) {
      setFbOfflineDegraded(false);
    }
    return {
      pushedCount,
      failedCollections: [],
      permissionDenied: false,
      errorMessage: null,
      offlineDeferred: hadTransientOfflineFailure
    };
  };

  return {
    user,
    authRole,
    staffProfile,
    authorizedEmail,
    allowedStaff,
    addAllowedStaff,
    removeAllowedStaff,
    authReady,
    isGoogleAuth,
    authError,
    syncError,
    clearSyncError: () => setSyncError(null),
    loading,
    syncCode,
    setSyncCode,
    syncId,
    fbCategories,
    fbCategoriesLoaded: loadedQueries.categories,
    fbProducts,
    fbTransactions,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs,
    fbShopProfile,
    fbShopBranding,
    fbDeletedRecords,
    fbRemovedEvents,
    dbLoaded,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    fbOfflineDegraded,
    login,
    logout,
    pushLocalToCloud,
    getCloudDocIds,
    isConfigured
  };
}
