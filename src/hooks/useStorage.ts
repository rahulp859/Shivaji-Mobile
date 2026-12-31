import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Product,
  Transaction,
  Category,
  DEFAULT_CATEGORIES,
  FrpRecord,
  KhataParty,
  KhataPartyType,
  KhataEntry,
  KhataPaymentMode,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile,
  DEFAULT_SHOP_PROFILE,
  ShopBrandingSettings,
  DEFAULT_SHOP_BRANDING,
  ZeroTrustRole
} from '../types';
import { doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, auth, cleanFirestoreData, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SHARED_SHOP_ID,
  LEGACY_OWNER_UID,
  SECONDARY_OWNER_UID,
  resolveActorEmail,
  CloudDeletedRecord,
  CloudRemovedEvent
} from './useFirebase';
import {
  createLocalSnapshot,
  getLocalSnapshots,
  deleteLocalSnapshot,
  loadRecycleBin,
  saveRecycleBin,
  LocalSnapshot,
  RecycleBinItem,
  RecycleBinCollection
} from '../lib/localDb';
import { DbRepository, AutoBackupConfig } from '../services/dbRepository';
import { sqliteDb, DatabaseStats } from '../services/sqliteDb';
import { maskImei } from '../utils/security';
import {
  buildFrpDriveFileName,
  flushFrpDriveQueue,
  FrpAttachmentPayload,
  getPendingFrpDriveJobs,
  getPendingFrpPreviewMap,
  isBase64ImageUrl,
  isRemoteHttpUrl,
  removeFrpDriveJob,
  saveCachedFrpSheetUrl,
  syncFrpRecordToDriveAndSheet
} from '../services/frpDriveSync';
import { deleteFrpLocalAssets } from '../services/frpLocalAssets';
import {
  ImportedSheetProduct,
  scheduleInventorySheetBackup,
  scheduleKhataSheetBackup
} from '../services/sheetBackupSync';
import type { UndoToastOptions } from '../components/AppDialogProvider';

export interface PendingDeleteEntry {
  collection: string;
  docId: string;
  deletedAt: string;
  candidateIds?: string[];
}

interface PendingWriteEntry {
  collection: string;
  docId: string;
  updatedAt: string;
}

interface PendingSheetSyncFlags {
  khata?: boolean;
  inventory?: boolean;
}

const PENDING_DELETES_STORAGE_KEY = 'pending_deletes';
const PENDING_WRITES_STORAGE_KEY = 'pending_writes';
const PENDING_SHEET_SYNCS_STORAGE_KEY = 'pending_sheet_syncs';

export { cleanFirestoreData };

const VALID_FRP_PAYMENT_MODES = new Set(['Cash', 'UPI', 'Card', 'Pending', 'Store Credit']);
const VALID_FRP_STATUSES = new Set(['Completed', 'In-Progress', 'Suspicious / Rejected']);
const VALID_FRP_DRIVE_STATUSES = new Set(['synced', 'pending', 'failed']);
const VALID_FRP_DOC_PROOF_TYPES = new Set([
  'Aadhaar Card',
  'Mobile Purchase Bill',
  'Both (Aadhaar + Bill)',
  'No'
]);

/**
 * Strictly sanitizes frp_records payloads to match firestore.rules 1-to-1:
 * - Zero base64 images ever written to Firestore (only lightweight HTTPS Drive fileUrl & sheetUrl).
 * - Strict key allowlist and maxLength truncation so updates never fail schema validation.
 */
function stripBase64FromFrpPayload(data: Record<string, any>, fallbackDocId?: string): Record<string, any> {
  const cleanStr = (val: unknown, maxLen: number, fallback = ''): string => {
    const s = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
    const chosen = s.length > 0 ? s : fallback;
    return chosen.length > maxLen ? chosen.slice(0, maxLen) : chosen;
  };
  const normalizeHttpsUrl = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    const cleaned = val.replace(/[\r\n\t]+/g, '').trim();
    if (!/^https:\/\/\S+$/i.test(cleaned)) return '';
    return `https://${cleaned.slice(8)}`.slice(0, 600);
  };

  const customerType = data.customerType === 'other_shop' ? 'other_shop' : 'direct_customer';
  const resolvedCustomerName = cleanStr(
    data.customerName || data.shopkeeperName || data.shopName,
    150,
    customerType === 'other_shop' ? 'Shop Dealer' : 'Walk-in Customer'
  );
  const chargeNum = Number(data.charge);
  const safeCharge = Number.isFinite(chargeNum)
    ? Math.min(10000000, Math.max(0, chargeNum))
    : 0;

  const fallbackId = fallbackDocId
    ? fallbackDocId.replace(new RegExp(`^${SHARED_SHOP_ID}_`), '')
    : `frp_${Date.now()}`;

  const sanitized: Record<string, any> = {
    id: cleanStr(data.id, 100, fallbackId),
    tokenNo: cleanStr(data.tokenNo, 64, `FRP-${Date.now()}`),
    date: cleanStr(data.date, 64, new Date().toISOString()),
    customerType,
    customerName: resolvedCustomerName,
    customerMobile: cleanStr(data.customerMobile, 40),
    customerAadhar: cleanStr(data.customerAadhar, 128),
    customerAddress: cleanStr(data.customerAddress, 400),
    idProofType: cleanStr(
      data.idProofType,
      64,
      customerType === 'other_shop' ? 'No ID (Shop Dealer)' : 'Aadhaar Card'
    ),
    idProofNumber: cleanStr(data.idProofNumber, 128),
    shopName: cleanStr(data.shopName, 150),
    shopkeeperName: cleanStr(data.shopkeeperName, 150),
    shopkeeperMobile: cleanStr(data.shopkeeperMobile, 40),
    mobileBrand: cleanStr(data.mobileBrand, 80, 'Mobile'),
    modelName: cleanStr(data.modelName, 120, 'Device'),
    basebandVersion: cleanStr(data.basebandVersion, 120),
    androidVersion: cleanStr(data.androidVersion, 64),
    imei1: cleanStr(data.imei1, 128),
    imei2: cleanStr(data.imei2, 128),
    serialNumber: cleanStr(data.serialNumber, 120),
    billStatus: cleanStr(data.billStatus, 64, 'other'),
    workType: cleanStr(data.workType, 120, 'FRP Unlock'),
    charge: safeCharge,
    paymentMode: VALID_FRP_PAYMENT_MODES.has(data.paymentMode) ? data.paymentMode : 'Cash',
    status: VALID_FRP_STATUSES.has(data.status) ? data.status : 'Completed',
    technicianNotes: cleanStr(data.technicianNotes, 1000),
    declarationAccepted: Boolean(data.declarationAccepted),
    verifiedBy: cleanStr(data.verifiedBy, 120, 'Counter')
  };

  if (typeof data.documentProofType === 'string' && VALID_FRP_DOC_PROOF_TYPES.has(data.documentProofType)) {
    sanitized.documentProofType = data.documentProofType;
  }

  if (data.createdBy) {
    sanitized.createdBy = cleanStr(data.createdBy, 254);
  }

  const validSlipDriveUrl = normalizeHttpsUrl(data.slipDriveUrl);
  const validDocDriveUrls = Array.isArray(data.docDriveUrls)
    ? data.docDriveUrls
        .map((u: unknown) => normalizeHttpsUrl(u))
        .filter((u: string) => Boolean(u))
        .slice(0, 2)
    : [];
  const validDocDriveUrl = normalizeHttpsUrl(data.docDriveUrl) || validDocDriveUrls[0] || '';
  const validFileUrl =
    normalizeHttpsUrl(data.fileUrl) ||
    validSlipDriveUrl ||
    validDocDriveUrl;
  const rawCustomerPhotoUrl = normalizeHttpsUrl(data.customerPhotoUrl);
  const validCustomerPhotoUrl =
    rawCustomerPhotoUrl &&
    rawCustomerPhotoUrl !== validSlipDriveUrl &&
    rawCustomerPhotoUrl !== validDocDriveUrl &&
    !validDocDriveUrls.includes(rawCustomerPhotoUrl)
      ? rawCustomerPhotoUrl
      : '';

  if (validSlipDriveUrl) {
    sanitized.slipDriveUrl = validSlipDriveUrl;
  }
  if (validDocDriveUrl) {
    sanitized.docDriveUrl = validDocDriveUrl;
  }
  if (validDocDriveUrls.length > 0) {
    sanitized.docDriveUrls = validDocDriveUrls;
  }
  if (validFileUrl) {
    sanitized.fileUrl = validFileUrl;
  }
  if (validCustomerPhotoUrl) {
    sanitized.customerPhotoUrl = validCustomerPhotoUrl;
  }

  const validSheetUrl = normalizeHttpsUrl(data.sheetUrl);
  if (validSheetUrl) {
    sanitized.sheetUrl = validSheetUrl;
  }

  if (typeof data.driveSyncStatus === 'string' && VALID_FRP_DRIVE_STATUSES.has(data.driveSyncStatus)) {
    sanitized.driveSyncStatus = data.driveSyncStatus;
  }

  const cleanSyncError = cleanStr(data.driveSyncError, 300);
  sanitized.driveSyncError = cleanSyncError;

  const cleanDriveFileName = cleanStr(data.driveFileName, 180);
  if (cleanDriveFileName) {
    sanitized.driveFileName = cleanDriveFileName;
  }

  return sanitized;
}

// Synchronous dual-mirror helpers (localStorage + sessionStorage) for zero data loss on F5
function mirrorLocalState(storageKey: string, data: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(data);
    try {
      window.localStorage?.setItem(storageKey, serialized);
    } catch {}
    try {
      window.sessionStorage?.setItem(`session_mirror_${storageKey}`, serialized);
    } catch {}
  } catch {}
}

function readMirroredArray<T>(storageKey: string): T[] {
  if (typeof window === 'undefined') return [];
  const sources = [
    () => window.localStorage?.getItem(storageKey),
    () => window.sessionStorage?.getItem(`session_mirror_${storageKey}`)
  ];
  for (const getRaw of sources) {
    try {
      const raw = getRaw();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as T[];
      }
    } catch {}
  }
  return [];
}

const QUICK_REPAIR_ITEMS_STORAGE_KEY = 'shivaji_quick_repair_items';

function sanitizeQuickRepairItems(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, 60);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= 40) break;
  }
  return cleaned;
}

function readMirroredQuickRepairItems(): string[] | undefined {
  if (typeof window === 'undefined') return undefined;
  const sources = [
    () => window.localStorage?.getItem(QUICK_REPAIR_ITEMS_STORAGE_KEY),
    () => window.sessionStorage?.getItem(`session_mirror_${QUICK_REPAIR_ITEMS_STORAGE_KEY}`)
  ];
  for (const getRaw of sources) {
    try {
      const raw = getRaw();
      if (raw !== null && raw !== undefined) {
        const parsed = JSON.parse(raw);
        const cleaned = sanitizeQuickRepairItems(parsed);
        if (cleaned !== undefined) return cleaned;
      }
    } catch {}
  }
  return undefined;
}

function readMirroredShopBranding(): ShopBrandingSettings {
  if (typeof window === 'undefined') return DEFAULT_SHOP_BRANDING;
  const dedicatedQuickItems = readMirroredQuickRepairItems();
  const sources = [
    () => window.localStorage?.getItem('shivaji_shop_branding_settings'),
    () => window.sessionStorage?.getItem('session_mirror_shivaji_shop_branding_settings')
  ];
  for (const getRaw of sources) {
    try {
      const raw = getRaw();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const resolvedQuickItems =
            dedicatedQuickItems !== undefined
              ? dedicatedQuickItems
              : sanitizeQuickRepairItems(parsed.quickRepairItems);
          return {
            ...DEFAULT_SHOP_BRANDING,
            customLogoDataUrl: typeof parsed.customLogoDataUrl === 'string' ? parsed.customLogoDataUrl : '',
            upiQrImageDataUrl: typeof parsed.upiQrImageDataUrl === 'string' ? parsed.upiQrImageDataUrl : '',
            authorizedSignatureName:
              typeof parsed.authorizedSignatureName === 'string' && parsed.authorizedSignatureName.trim()
                ? parsed.authorizedSignatureName.trim()
                : DEFAULT_SHOP_BRANDING.authorizedSignatureName,
            ...(resolvedQuickItems !== undefined ? { quickRepairItems: resolvedQuickItems } : {}),
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined
          };
        }
      }
    } catch {}
  }
  return dedicatedQuickItems !== undefined
    ? { ...DEFAULT_SHOP_BRANDING, quickRepairItems: dedicatedQuickItems }
    : DEFAULT_SHOP_BRANDING;
}

function readMirroredShopProfile(): ShopProfile {
  if (typeof window === 'undefined') return DEFAULT_SHOP_PROFILE;
  const sources = [
    () => window.localStorage?.getItem('accessories_shop_profile'),
    () => window.sessionStorage?.getItem('session_mirror_accessories_shop_profile')
  ];
  for (const getRaw of sources) {
    try {
      const raw = getRaw();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.shopName) {
          return { ...DEFAULT_SHOP_PROFILE, ...parsed };
        }
      }
    } catch {}
  }
  return DEFAULT_SHOP_PROFILE;
}

function parseTimestampMs(val?: string): number {
  if (!val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeRecordsById<T extends { id: string }>(
  primary: T[],
  secondary: T[],
  getTs: (item: T) => number,
  options?: {
    hasDiff?: (existing: T, incoming: T) => boolean;
    preferSecondaryOnEqualTs?: boolean;
  }
): { merged: T[]; addedOrUpdatedFromSecondary: T[] } {
  const map = new Map<string, T>();
  primary.forEach((item) => {
    if (item?.id) map.set(item.id, item);
  });
  const addedOrUpdatedFromSecondary: T[] = [];
  secondary.forEach((item) => {
    if (!item?.id) return;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      addedOrUpdatedFromSecondary.push(item);
    } else {
      const incomingTs = getTs(item);
      const existingTs = getTs(existing);
      if (incomingTs > existingTs) {
        map.set(item.id, item);
        addedOrUpdatedFromSecondary.push(item);
      } else if (
        incomingTs === existingTs &&
        options?.preferSecondaryOnEqualTs &&
        options?.hasDiff?.(existing, item)
      ) {
        map.set(item.id, item);
        addedOrUpdatedFromSecondary.push(item);
      }
    }
  });
  return { merged: Array.from(map.values()), addedOrUpdatedFromSecondary };
}

// Deduplicate products helper
export function deduplicateProducts(items: Product[]): Product[] {
  const map = new Map<string, Product>();
  items.forEach((p) => {
    const normName = p.name.trim().toLowerCase();
    const cat = (p.categoryKey || 'other').toLowerCase();
    const key = p.sku && p.sku.trim() && !p.sku.startsWith('SKU-') 
      ? `sku_${p.sku.trim().toLowerCase()}` 
      : `cat_${cat}_name_${normName}`;

    if (!map.has(key)) {
      map.set(key, { ...p });
    } else {
      const existing = map.get(key)!;
      existing.quantity += p.quantity;
      if (p.purchaseCost) existing.purchaseCost = p.purchaseCost;
      if (p.recommendedSellPrice) existing.recommendedSellPrice = p.recommendedSellPrice;
      if (p.minSellPrice !== undefined && p.minSellPrice !== null) existing.minSellPrice = p.minSellPrice;
      if (p.warrantyMonths !== undefined) existing.warrantyMonths = p.warrantyMonths;
      if (p.boxCode) existing.boxCode = p.boxCode;
      if (p.glassType) existing.glassType = p.glassType;
      if (p.compatibleModels) existing.compatibleModels = p.compatibleModels;
      if (p.compatibility && p.compatibility.length > 0 && (!existing.compatibility || existing.compatibility.length === 0)) {
        existing.compatibility = [...p.compatibility];
      }
      if (p.variants && p.variants.length > 0) {
        if (!existing.variants || existing.variants.length === 0) {
          existing.variants = [...p.variants];
        } else {
          p.variants.forEach((v) => {
            const ev = existing.variants!.find(x => x.quality === v.quality && x.color === v.color);
            if (ev) {
              ev.stock += v.stock;
            } else {
              existing.variants!.push({ ...v });
            }
          });
        }
      }
    }
  });
  return Array.from(map.values());
}

export function useStorage(
  userParam?: User | string | null,
  fbCategories?: Category[],
  fbProducts?: Product[],
  fbTransactions?: Transaction[],
  dbLoaded?: boolean,
  fbFrpRecords?: FrpRecord[],
  fbKhataParties?: KhataParty[],
  fbKhataEntries?: KhataEntry[],
  fbShopExpenses?: ShopExpense[],
  fbGallaClosings?: GallaClosing[],
  fbRepairJobs?: RepairJob[],
  fbShopProfile?: ShopProfile | null,
  fbCategoriesLoaded?: boolean,
  authRole?: ZeroTrustRole | null,
  fbShopBranding?: ShopBrandingSettings | null,
  fbFromCache?: boolean,
  fbHasPendingWrites?: boolean,
  isOnlineParam?: boolean,
  getCloudDocIds?: (colName: string, logicalId: string) => string[],
  notifyWithUndo?: (options: UndoToastOptions) => number,
  fbDeletedRecords?: CloudDeletedRecord[],
  fbRemovedEvents?: CloudRemovedEvent[]
) {
  const user = typeof userParam === 'string' ? null : userParam;
  const getActiveCloudUser = () => {
    if (user && !user.isAnonymous) return user;
    if (auth?.currentUser && !auth.currentUser.isAnonymous) return auth.currentUser;
    return null;
  };
  const isStaffRestricted = authRole === 'staff';
  const getActorEmail = () => resolveActorEmail(getActiveCloudUser());
  const isCloudAuthenticated = !!getActiveCloudUser() && !!authRole;
  const categoriesCloudLoaded = fbCategoriesLoaded !== undefined ? fbCategoriesLoaded : !!dbLoaded;
  const syncedCategoryKeysRef = useRef<Set<string>>(new Set());
  const getCloudDocIdsRef = useRef(getCloudDocIds);
  getCloudDocIdsRef.current = getCloudDocIds;
  const notifyWithUndoRef = useRef(notifyWithUndo);
  notifyWithUndoRef.current = notifyWithUndo;
  const isOnlineRef = useRef<boolean>(
    isOnlineParam !== false && (typeof navigator === 'undefined' || navigator.onLine)
  );
  isOnlineRef.current =
    isOnlineParam !== false && (typeof navigator === 'undefined' || navigator.onLine);

  const loadPendingDeletesFromStorage = (): PendingDeleteEntry[] => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(PENDING_DELETES_STORAGE_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) =>
          item &&
          typeof item.collection === 'string' &&
          typeof item.docId === 'string' &&
          item.collection.length > 0 &&
          item.docId.length > 0
      );
    } catch {
      return [];
    }
  };

  const loadPendingWritesFromStorage = (): PendingWriteEntry[] => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(PENDING_WRITES_STORAGE_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) =>
          item &&
          typeof item.collection === 'string' &&
          typeof item.docId === 'string' &&
          item.collection.length > 0 &&
          item.docId.length > 0
      );
    } catch {
      return [];
    }
  };

  const loadPendingSheetSyncs = (): PendingSheetSyncFlags => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(PENDING_SHEET_SYNCS_STORAGE_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };

  const [pendingDeletes, setPendingDeletes] = useState<PendingDeleteEntry[]>(() =>
    loadPendingDeletesFromStorage()
  );
  const pendingDeletesRef = useRef<PendingDeleteEntry[]>(pendingDeletes);
  pendingDeletesRef.current = pendingDeletes;

  const [recycleBin, setRecycleBin] = useState<RecycleBinItem[]>([]);
  const recycleBinRef = useRef<RecycleBinItem[]>([]);
  recycleBinRef.current = recycleBin;

  useEffect(() => {
    let active = true;
    loadRecycleBin().then((items) => {
      if (active && Array.isArray(items)) {
        recycleBinRef.current = items;
        setRecycleBin(items);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const archiveToRecycleBin = useCallback(
    (entry: Omit<RecycleBinItem, 'binId' | 'deletedAt'>) => {
      const nextItem: RecycleBinItem = {
        ...entry,
        binId: `bin_${entry.collection}_${entry.id}_${Date.now()}`,
        deletedAt: new Date().toISOString()
      };
      const filtered = recycleBinRef.current.filter(
        (existing) => !(existing.collection === entry.collection && existing.id === entry.id)
      );
      const nextList = [nextItem, ...filtered].slice(0, 200);
      recycleBinRef.current = nextList;
      setRecycleBin(nextList);
      saveRecycleBin(nextList).catch(console.error);
    },
    []
  );

  const [pendingWrites, setPendingWrites] = useState<PendingWriteEntry[]>(() =>
    loadPendingWritesFromStorage()
  );
  const pendingWritesRef = useRef<PendingWriteEntry[]>(pendingWrites);
  pendingWritesRef.current = pendingWrites;

  const pendingSheetSyncsRef = useRef<PendingSheetSyncFlags>(loadPendingSheetSyncs());
  const flushPendingDeletesInFlightRef = useRef<boolean>(false);

  const persistPendingDeletes = useCallback((next: PendingDeleteEntry[]) => {
    const trimmed = next.slice(-1500);
    pendingDeletesRef.current = trimmed;
    setPendingDeletes(trimmed);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PENDING_DELETES_STORAGE_KEY, JSON.stringify(trimmed));
      }
    } catch {}
  }, []);

  const persistPendingWrites = useCallback((next: PendingWriteEntry[]) => {
    const trimmed = next.slice(-1500);
    pendingWritesRef.current = trimmed;
    setPendingWrites(trimmed);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PENDING_WRITES_STORAGE_KEY, JSON.stringify(trimmed));
      }
    } catch {}
  }, []);

  const trackPendingWrite = useCallback(
    (collectionName: string, docId: string) => {
      if (!collectionName || !docId) return;
      const now = new Date().toISOString();
      const map = new Map<string, PendingWriteEntry>();
      pendingWritesRef.current.forEach((w) => map.set(`${w.collection}:${w.docId}`, w));
      map.set(`${collectionName}:${docId}`, { collection: collectionName, docId, updatedAt: now });
      persistPendingWrites(Array.from(map.values()));
    },
    [persistPendingWrites]
  );

  const untrackPendingWrite = useCallback(
    (collectionName: string, docId: string) => {
      const key = `${collectionName}:${docId}`;
      if (!pendingWritesRef.current.some((w) => `${w.collection}:${w.docId}` === key)) return;
      persistPendingWrites(
        pendingWritesRef.current.filter((w) => `${w.collection}:${w.docId}` !== key)
      );
    },
    [persistPendingWrites]
  );

  const clearPendingWrites = useCallback(() => {
    if (pendingWritesRef.current.length > 0) {
      persistPendingWrites([]);
    }
  }, [persistPendingWrites]);

  const persistPendingSheetSyncs = useCallback((next: PendingSheetSyncFlags) => {
    pendingSheetSyncsRef.current = next;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PENDING_SHEET_SYNCS_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {}
  }, []);

  const isQueuedForDelete = useCallback((collectionName: string, docId: string): boolean => {
    return pendingDeletesRef.current.some(
      (item) => item.collection === collectionName && item.docId === docId
    );
  }, []);

  // Non-blocking immediate Firestore helpers (queued immediately in IndexedDB offline cache)
  const syncToFirestore = (
    collectionName: string,
    docId: string,
    data: Record<string, any>,
    opType: OperationType = OperationType.WRITE,
    onError?: (err: any) => void
  ): Promise<void> | null => {
    const cloudUser = getActiveCloudUser();
    if (!db || !cloudUser || !authRole) return null;
    if ((collectionName === 'shop_profiles' || collectionName === 'shop_settings') && isStaffRestricted) return null;
    const fullDocId =
      collectionName === 'shop_profiles' || collectionName === 'shop_settings'
        ? SHARED_SHOP_ID
        : docId.startsWith(`${SHARED_SHOP_ID}_`)
          ? docId
          : `${SHARED_SHOP_ID}_${docId}`;
    const actorEmail = getActorEmail();
    const stripUnsafeBase64Fields = (obj: Record<string, any>): Record<string, any> => {
      const cleaned: Record<string, any> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(v.trim())) {
          cleaned[k] = '';
        } else {
          cleaned[k] = v;
        }
      }
      return cleaned;
    };
    const safeData =
      collectionName === 'frp_records'
        ? stripBase64FromFrpPayload(data, docId)
        : collectionName === 'shop_settings'
          ? data
          : stripUnsafeBase64Fields(data);
    const payload = cleanFirestoreData({
      ...safeData,
      shopId: SHARED_SHOP_ID,
      userId: cloudUser.uid,
      createdBy: safeData.createdBy || actorEmail
    });
    // For frp_records, always write the complete sanitized schema without merge so legacy/unknown fields
    // or legacy base64 customerPhotoUrl never linger on resource.data and trigger permission denials.
    trackPendingWrite(collectionName, fullDocId);
    const writePromise =
      collectionName === 'frp_records'
        ? setDoc(doc(db, collectionName, fullDocId), payload)
        : setDoc(doc(db, collectionName, fullDocId), payload, { merge: true });
    writePromise
      .then(() => {
        if (isOnlineRef.current) {
          untrackPendingWrite(collectionName, fullDocId);
        }
      })
      .catch((err) => {
        handleFirestoreError(err, opType, `${collectionName}/${fullDocId}`);
        onError?.(err);
      });
    return writePromise;
  };
  const syncToFirestoreRef = useRef(syncToFirestore);
  syncToFirestoreRef.current = syncToFirestore;

  const buildCandidateFirestoreDocIds = (
    collectionName: string,
    docId: string,
    activeUid: string
  ): { primaryDocId: string; rawId: string; candidateIds: string[] } => {
    const prefixes = [
      `${SHARED_SHOP_ID}_`,
      `${LEGACY_OWNER_UID}_`,
      `${SECONDARY_OWNER_UID}_`,
      activeUid ? `${activeUid}_` : ''
    ].filter(Boolean);
    let rawId = docId;
    for (const p of prefixes) {
      if (rawId.startsWith(p)) {
        rawId = rawId.slice(p.length);
        break;
      }
    }
    const primaryDocId = `${SHARED_SHOP_ID}_${rawId}`;
    const validIdRe = /^[A-Za-z0-9_-]{1,128}$/;
    const candidates = new Set<string>();
    const addCandidate = (id: string) => {
      if (id && validIdRe.test(id)) candidates.add(id);
    };
    addCandidate(primaryDocId);
    addCandidate(`${LEGACY_OWNER_UID}_${rawId}`);
    addCandidate(`${SECONDARY_OWNER_UID}_${rawId}`);
    if (activeUid) addCandidate(`${activeUid}_${rawId}`);
    addCandidate(rawId);
    addCandidate(docId);
    const trackedByRaw = getCloudDocIdsRef.current?.(collectionName, rawId) || [];
    trackedByRaw.forEach(addCandidate);
    if (docId !== rawId) {
      const trackedByFull = getCloudDocIdsRef.current?.(collectionName, docId) || [];
      trackedByFull.forEach(addCandidate);
    }
    return { primaryDocId, rawId, candidateIds: Array.from(candidates) };
  };

  const enqueuePendingDeletes = useCallback(
    (entries: PendingDeleteEntry[]) => {
      if (!entries.length) return;
      const cloudUser = getActiveCloudUser();
      const map = new Map<string, PendingDeleteEntry>();
      pendingDeletesRef.current.forEach((item) => {
        map.set(`${item.collection}:${item.docId}`, item);
      });
      entries.forEach((entry) => {
        if (!entry.collection || !entry.docId) return;
        const key = `${entry.collection}:${entry.docId}`;
        const existing = map.get(key);
        const { candidateIds } = buildCandidateFirestoreDocIds(
          entry.collection,
          entry.docId,
          cloudUser?.uid || ''
        );
        const mergedCandidates = Array.from(
          new Set([
            ...(existing?.candidateIds || []),
            ...(entry.candidateIds || []),
            ...candidateIds
          ])
        );
        map.set(key, {
          collection: entry.collection,
          docId: entry.docId,
          deletedAt: entry.deletedAt || new Date().toISOString(),
          candidateIds: mergedCandidates
        });
        untrackPendingWrite(entry.collection, `${SHARED_SHOP_ID}_${entry.docId}`);
        untrackPendingWrite(entry.collection, entry.docId);
      });
      persistPendingDeletes(Array.from(map.values()));
    },
    [persistPendingDeletes, untrackPendingWrite]
  );

  const flushPendingDeletes = useCallback(async (): Promise<{ flushed: number; remaining: number }> => {
    const queue = [...pendingDeletesRef.current];
    if (queue.length === 0) {
      return { flushed: 0, remaining: 0 };
    }
    const cloudUser = getActiveCloudUser();
    if (!db || !cloudUser || !authRole || isStaffRestricted || !isOnlineRef.current) {
      return { flushed: 0, remaining: queue.length };
    }
    if (flushPendingDeletesInFlightRef.current) {
      return { flushed: 0, remaining: queue.length };
    }
    flushPendingDeletesInFlightRef.current = true;
    let flushedCount = 0;
    const failedKeys = new Set<string>();

    try {
      for (const item of queue) {
        if (!isOnlineRef.current) {
          failedKeys.add(`${item.collection}:${item.docId}`);
          continue;
        }
        const { primaryDocId, rawId, candidateIds } = buildCandidateFirestoreDocIds(
          item.collection,
          item.docId,
          cloudUser.uid
        );
        const allIds = Array.from(new Set([...(item.candidateIds || []), ...candidateIds]));
        let primaryFailedTransient = false;

        await Promise.all(
          allIds.map(async (candId) => {
            try {
              await deleteDoc(doc(db, item.collection, candId));
            } catch (err: any) {
              const code = String(err?.code || err?.message || '').toLowerCase();
              const isOfflineErr =
                !isOnlineRef.current ||
                code.includes('unavailable') ||
                code.includes('network') ||
                code.includes('offline') ||
                code.includes('deadline');
              if (isOfflineErr) {
                primaryFailedTransient = true;
              } else if (candId === primaryDocId) {
                handleFirestoreError(err, OperationType.DELETE, `${item.collection}/${candId}`);
              } else {
                console.warn(
                  `Firestore cleanup delete skipped for ${item.collection}/${candId}:`,
                  err?.code || err?.message
                );
              }
            }
          })
        );

        // Write lightweight tombstone to central `deleted_records` collection for multi-device propagation
        const validTombstoneId = /^[a-zA-Z0-9_-]{1,150}$/.test(rawId)
          ? rawId
          : `${item.collection}_${rawId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
        if (validTombstoneId && !primaryFailedTransient) {
          try {
            await setDoc(
              doc(db, 'deleted_records', validTombstoneId),
              {
                id: rawId || validTombstoneId,
                collection: item.collection,
                shopId: SHARED_SHOP_ID,
                deletedAt: Date.parse(item.deletedAt) || Date.now()
              },
              { merge: true }
            );
          } catch (tombErr: any) {
            const tCode = String(tombErr?.code || tombErr?.message || '').toLowerCase();
            if (
              !isOnlineRef.current ||
              tCode.includes('unavailable') ||
              tCode.includes('network') ||
              tCode.includes('offline') ||
              tCode.includes('deadline')
            ) {
              primaryFailedTransient = true;
            } else if (tCode.includes('permission') || tCode.includes('unauthorized-domain')) {
              handleFirestoreError(tombErr, OperationType.WRITE, `deleted_records/${validTombstoneId}`);
            } else {
              console.warn(`deleted_records write skipped for ${validTombstoneId}:`, tombErr?.message);
            }
          }
        }

        if (primaryFailedTransient) {
          failedKeys.add(`${item.collection}:${item.docId}`);
        } else {
          flushedCount += 1;
        }
      }

      if (flushedCount > 0) {
        const nextRemaining = pendingDeletesRef.current.filter((item) => {
          const key = `${item.collection}:${item.docId}`;
          const wasInBatch = queue.some((q) => `${q.collection}:${q.docId}` === key);
          return !wasInBatch || failedKeys.has(key);
        });
        persistPendingDeletes(nextRemaining);
      }

      return { flushed: flushedCount, remaining: pendingDeletesRef.current.length };
    } finally {
      flushPendingDeletesInFlightRef.current = false;
    }
  }, [authRole, isStaffRestricted, persistPendingDeletes]);

  const removeFromFirestore = (collectionName: string, docId: string): Promise<void> | null => {
    if (isStaffRestricted || !docId) return null;
    const cloudUser = getActiveCloudUser();
    const { candidateIds } = buildCandidateFirestoreDocIds(
      collectionName,
      docId,
      cloudUser?.uid || ''
    );
    enqueuePendingDeletes([
      {
        collection: collectionName,
        docId,
        deletedAt: new Date().toISOString(),
        candidateIds
      }
    ]);
    if (!db || !cloudUser || !authRole || !isOnlineRef.current) {
      return null;
    }
    return flushPendingDeletes().then(() => undefined);
  };
  const removeFromFirestoreRef = useRef(removeFromFirestore);
  removeFromFirestoreRef.current = removeFromFirestore;

  const batchRemoveFromFirestore = (collectionName: string, docIds: string[], contextLabel: string) => {
    if (isStaffRestricted || !docIds.length) return;
    const cloudUser = getActiveCloudUser();
    const nowIso = new Date().toISOString();
    enqueuePendingDeletes(
      docIds.filter(Boolean).map((docId) => ({
        collection: collectionName,
        docId,
        deletedAt: nowIso,
        candidateIds: buildCandidateFirestoreDocIds(collectionName, docId, cloudUser?.uid || '').candidateIds
      }))
    );
    if (!db || !cloudUser || !authRole || !isOnlineRef.current) return;
    flushPendingDeletes().catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, contextLabel);
    });
  };

  const LEGACY_CATEGORY_NAME_MAP: Record<string, { oldName: string; newName: string }> = {
    folder: { oldName: 'folder', newName: 'Folder & Display' },
    charger: { oldName: 'charger', newName: 'Charger & Cables' },
    headphone: { oldName: 'headphone', newName: 'Bluetooth & Audio' },
    cover: { oldName: 'cover', newName: 'Cover & Cases' },
    other: { oldName: 'other', newName: 'Mobile Accessories' },
    repairing: { oldName: 'repairing', newName: 'Repairing & Parts' }
  };

  const isDeprecatedSoftwareDup = (c: Category): boolean => {
    if (!c?.key || c.key === 'software_frp') return false;
    const k = c.key.toLowerCase().trim();
    const n = (c.name || '').toLowerCase().trim();
    return (
      k === 'software' ||
      k === 'frp' ||
      k.startsWith('custom_software') ||
      k.startsWith('software_') ||
      n === 'software' ||
      n === 'frp' ||
      n === 'software & frp'
    );
  };

  const isDeprecatedLegacyCategory = (c: Category): boolean => {
    if (!c?.key) return false;
    const k = c.key.toLowerCase().trim();
    return k === 'cable' || isDeprecatedSoftwareDup(c);
  };

  const sanitizeCategoryForCloud = (cat: Category, uid: string) => {
    const payload: Record<string, any> = {
      name: String(cat.name || 'Category').trim().slice(0, 100) || 'Category',
      key: String(cat.key || '').trim().toLowerCase().slice(0, 80) || 'other',
      icon: String(cat.icon || 'Layers').trim().slice(0, 60) || 'Layers',
      gradientFrom: String(cat.gradientFrom || '#5B8DEF').trim().slice(0, 32) || '#5B8DEF',
      gradientTo: String(cat.gradientTo || '#2DD4BF').trim().slice(0, 32) || '#2DD4BF',
      shopId: SHARED_SHOP_ID,
      userId: String(uid).slice(0, 128),
      createdBy: String(cat.createdBy || getActorEmail()).slice(0, 254)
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
    return payload;
  };

  const ensureDefaultCategories = (cats: Category[], respectDeleted = false): Category[] => {
    let deletedKeys = new Set<string>();
    if (respectDeleted && typeof window !== 'undefined') {
      try {
        const rawDel = window.localStorage?.getItem('ap_deleted_category_keys');
        if (rawDel) {
          const parsed = JSON.parse(rawDel);
          if (Array.isArray(parsed)) deletedKeys = new Set(parsed);
        }
      } catch {}
    }

    const defaultMap = new Map(DEFAULT_CATEGORIES.map((dc) => [dc.key, dc]));
    const byKey = new Map<string, Category>();

    cats.forEach((rawCat) => {
      if (!rawCat?.key || !rawCat?.name) return;
      if (isDeprecatedLegacyCategory(rawCat)) return;
      if (respectDeleted && deletedKeys.has(rawCat.key)) return;

      const def = defaultMap.get(rawCat.key);
      const renameRule = LEGACY_CATEGORY_NAME_MAP[rawCat.key];
      const nextName =
        renameRule && rawCat.name.trim().toLowerCase() === renameRule.oldName
          ? renameRule.newName
          : rawCat.name;

      // Seed default subTags only when missing (preserve empty array if Owner explicitly cleared tags, or seed defaults when undefined)
      const nextSubTags =
        Array.isArray(rawCat.subTags) && rawCat.subTags.length > 0
          ? rawCat.subTags
          : rawCat.subTags === undefined && def?.subTags
          ? [...def.subTags]
          : Array.isArray(rawCat.subTags)
          ? rawCat.subTags
          : [];

      const nextIcon =
        rawCat.key === 'other' && rawCat.icon === 'Layers' && def?.icon
          ? def.icon
          : rawCat.icon || def?.icon || 'Layers';

      byKey.set(rawCat.key, {
        ...rawCat,
        name: nextName,
        icon: nextIcon,
        subTags: nextSubTags,
        isServiceOnly:
          rawCat.isServiceOnly !== undefined
            ? rawCat.isServiceOnly
            : Boolean(def?.isServiceOnly),
        sortOrder:
          typeof rawCat.sortOrder === 'number' && rawCat.sortOrder !== 99
            ? rawCat.sortOrder
            : def?.sortOrder ?? 99
      });
    });

    DEFAULT_CATEGORIES.forEach((defaultCat) => {
      if (!byKey.has(defaultCat.key) && !(respectDeleted && deletedKeys.has(defaultCat.key))) {
        byKey.set(defaultCat.key, { ...defaultCat, subTags: [...(defaultCat.subTags || [])] });
      }
    });

    return Array.from(byKey.values()).sort((a, b) => {
      const sa = typeof a.sortOrder === 'number' ? a.sortOrder : 99;
      const sb = typeof b.sortOrder === 'number' ? b.sortOrder : 99;
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name);
    });
  };

  const areCategoryListsEqual = (a: Category[], b: Category[]): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const ca = a[i];
      const cb = b[i];
      if (
        ca.key !== cb.key ||
        ca.name !== cb.name ||
        ca.icon !== cb.icon ||
        ca.gradientFrom !== cb.gradientFrom ||
        ca.gradientTo !== cb.gradientTo ||
        Boolean(ca.isServiceOnly) !== Boolean(cb.isServiceOnly) ||
        (ca.sortOrder ?? 99) !== (cb.sortOrder ?? 99) ||
        JSON.stringify(ca.subTags || []) !== JSON.stringify(cb.subTags || [])
      ) {
        return false;
      }
    }
    return true;
  };

  // 1. Core States (lazily seeded from localStorage/sessionStorage mirror so F5 never flashes empty or loses offline writes)
  const [categories, setCategories] = useState<Category[]>(() => {
    try {
      const cached = readMirroredArray<Category>('accessories_categories');
      const rawDeleted = typeof window !== 'undefined' ? window.localStorage?.getItem('ap_deleted_category_keys') : null;
      const deletedKeys = new Set<string>(rawDeleted ? JSON.parse(rawDeleted) : []);
      if (cached.length > 0) {
        const valid = cached.filter((c: any) => c?.key && c?.name && !deletedKeys.has(c.key));
        return ensureDefaultCategories(valid);
      }
    } catch {}
    return DEFAULT_CATEGORIES;
  });
  const categoriesRef = useRef<Category[]>(categories);
  categoriesRef.current = categories;
  const cleanedLegacyCategoryKeysRef = useRef<Set<string>>(new Set());
  const everSeenCloudCatKeysRef = useRef<Set<string>>(new Set());
  const [products, setProducts] = useState<Product[]>(() => readMirroredArray<Product>('accessories_products'));
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const [transactions, setTransactions] = useState<Transaction[]>(() => readMirroredArray<Transaction>('accessories_transactions'));
  const transactionsRef = useRef<Transaction[]>(transactions);
  transactionsRef.current = transactions;
  const loadIdSetFromStorage = (storageKey: string): Set<string> => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(storageKey) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set<string>(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x) : []);
    } catch {
      return new Set<string>();
    }
  };
  const persistIdSetToStorage = (
    ref: { current: Set<string> },
    storageKey: string,
    maxItems: number = 1000
  ) => {
    const trimmed = Array.from(ref.current).slice(-maxItems);
    ref.current = new Set(trimmed);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
      }
    } catch {}
  };

  const deletedProductIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_product_ids'));
  const deletedTxIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_tx_ids'));
  const deletedFrpIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_frp_ids'));
  const deletedKhataPartyIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_khata_party_ids'));
  const deletedKhataEntryIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_khata_entry_ids'));
  const deletedExpenseIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_expense_ids'));
  const deletedRepairJobIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_deleted_repair_job_ids'));

  const confirmedCloudProductIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_product_ids'));
  const confirmedCloudTxIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_tx_ids'));
  const confirmedCloudFrpIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_frp_ids'));
  const confirmedCloudKhataPartyIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_khata_party_ids'));
  const confirmedCloudKhataEntryIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_khata_entry_ids'));
  const confirmedCloudExpenseIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_expense_ids'));
  const confirmedCloudRepairJobIdsRef = useRef<Set<string>>(loadIdSetFromStorage('ap_confirmed_cloud_repair_job_ids'));

  // Temporary suppression during the 5-second Undo window (never touches Firestore/SQLite until committed)
  const stagingDeletedProductIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedTxIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedFrpIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedKhataPartyIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedKhataEntryIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedExpenseIdsRef = useRef<Set<string>>(new Set());
  const stagingDeletedRepairJobIdsRef = useRef<Set<string>>(new Set());

  const stagedUndoJobsRef = useRef<
    Map<string, { timerId: number; commit: () => void; undo: () => void }>
  >(new Map());

  const retriedCloudDeletesRef = useRef<Set<string>>(new Set());

  const mapTombstoneStorageKeyToCollection = (storageKey: string): string => {
    switch (storageKey) {
      case 'ap_deleted_product_ids':
        return 'products';
      case 'ap_deleted_tx_ids':
        return 'transactions';
      case 'ap_deleted_frp_ids':
        return 'frp_records';
      case 'ap_deleted_khata_party_ids':
        return 'khata_parties';
      case 'ap_deleted_khata_entry_ids':
        return 'khata_entries';
      case 'ap_deleted_expense_ids':
        return 'shop_expenses';
      case 'ap_deleted_repair_job_ids':
        return 'repair_jobs';
      default:
        return storageKey;
    }
  };

  const markDeletedIds = (
    ref: { current: Set<string> },
    storageKey: string,
    ids: string[],
    confirmedRef?: { current: Set<string> },
    confirmedStorageKey?: string
  ) => {
    if (!ids.length) return;
    const cleanIds: string[] = [];
    ids.forEach((id) => {
      if (id) {
        ref.current.add(id);
        confirmedRef?.current.delete(id);
        cleanIds.push(id);
      }
    });
    persistIdSetToStorage(ref, storageKey, 3000);
    if (confirmedRef && confirmedStorageKey) {
      persistIdSetToStorage(confirmedRef, confirmedStorageKey, 3000);
    }
    if (cleanIds.length > 0) {
      const colName = mapTombstoneStorageKeyToCollection(storageKey);
      const nowMs = Date.now();
      DbRepository.recordDeletedIds(
        cleanIds.map((docId) => ({ collection: colName, docId, deletedAt: nowMs }))
      ).catch(console.error);
    }
  };

  const unmarkDeletedIds = (
    ref: { current: Set<string> },
    storageKey: string,
    ids: string[]
  ) => {
    if (!ids.length) return;
    let changed = false;
    const removedIds: string[] = [];
    ids.forEach((id) => {
      if (id && ref.current.delete(id)) {
        changed = true;
        removedIds.push(id);
      }
    });
    if (changed) {
      persistIdSetToStorage(ref, storageKey, 3000);
      const colName = mapTombstoneStorageKeyToCollection(storageKey);
      DbRepository.removeDeletedIds(
        removedIds.map((docId) => ({ collection: colName, docId }))
      ).catch(console.error);
    }
  };

  const cloudTombstonesByColRef = useRef<Record<string, Set<string>>>({});
  {
    const nextMap: Record<string, Set<string>> = {};
    (fbDeletedRecords || []).forEach((rec) => {
      if (!rec?.collection || !rec?.id) return;
      if (!nextMap[rec.collection]) nextMap[rec.collection] = new Set<string>();
      nextMap[rec.collection].add(rec.id);
    });
    cloudTombstonesByColRef.current = nextMap;
  }

  const isRecordDeleted = useCallback(
    (collectionName: string, docId: string): boolean => {
      if (!docId) return false;
      if (isQueuedForDelete(collectionName, docId)) return true;
      if (cloudTombstonesByColRef.current[collectionName]?.has(docId)) return true;
      switch (collectionName) {
        case 'products':
          return deletedProductIdsRef.current.has(docId) || stagingDeletedProductIdsRef.current.has(docId);
        case 'transactions':
          return deletedTxIdsRef.current.has(docId) || stagingDeletedTxIdsRef.current.has(docId);
        case 'frp_records':
          return deletedFrpIdsRef.current.has(docId) || stagingDeletedFrpIdsRef.current.has(docId);
        case 'khata_parties':
          return deletedKhataPartyIdsRef.current.has(docId) || stagingDeletedKhataPartyIdsRef.current.has(docId);
        case 'khata_entries':
          return deletedKhataEntryIdsRef.current.has(docId) || stagingDeletedKhataEntryIdsRef.current.has(docId);
        case 'shop_expenses':
          return deletedExpenseIdsRef.current.has(docId) || stagingDeletedExpenseIdsRef.current.has(docId);
        case 'repair_jobs':
          return deletedRepairJobIdsRef.current.has(docId) || stagingDeletedRepairJobIdsRef.current.has(docId);
        default:
          return false;
      }
    },
    [isQueuedForDelete]
  );
  // FRP records contain sensitive Aadhaar/IMEI and stay encrypted in SQLite + Firestore only (NEVER localStorage)
  const [frpRecords, setFrpRecords] = useState<FrpRecord[]>([]);
  const frpRecordsRef = useRef<FrpRecord[]>(frpRecords);
  frpRecordsRef.current = frpRecords;
  const [pendingFrpDriveCount, setPendingFrpDriveCount] = useState<number>(0);
  const [pendingFrpPreviews, setPendingFrpPreviews] = useState<Record<string, string>>({});
  const [khataParties, setKhataParties] = useState<KhataParty[]>(() => readMirroredArray<KhataParty>('accessories_khata_parties'));
  const khataPartiesRef = useRef<KhataParty[]>(khataParties);
  khataPartiesRef.current = khataParties;
  const [khataEntries, setKhataEntries] = useState<KhataEntry[]>(() => readMirroredArray<KhataEntry>('accessories_khata_entries'));
  const khataEntriesRef = useRef<KhataEntry[]>(khataEntries);
  khataEntriesRef.current = khataEntries;
  const [shopExpenses, setShopExpenses] = useState<ShopExpense[]>(() => readMirroredArray<ShopExpense>('accessories_shop_expenses'));
  const shopExpensesRef = useRef<ShopExpense[]>(shopExpenses);
  shopExpensesRef.current = shopExpenses;
  const [gallaClosings, setGallaClosings] = useState<GallaClosing[]>(() => readMirroredArray<GallaClosing>('accessories_galla_closings'));
  const [repairJobs, setRepairJobs] = useState<RepairJob[]>(() => readMirroredArray<RepairJob>('accessories_repair_jobs'));
  const repairJobsRef = useRef<RepairJob[]>(repairJobs);
  repairJobsRef.current = repairJobs;
  const [shopProfile, setShopProfileState] = useState<ShopProfile>(() => readMirroredShopProfile());
  const [shopUpiId, setShopUpiIdState] = useState<string>(() => readMirroredShopProfile().upiId || '');
  const [brandingSettings, setBrandingSettingsState] = useState<ShopBrandingSettings>(() =>
    readMirroredShopBranding()
  );
  const [isDbInitialized, setIsDbInitialized] = useState<boolean>(false);
  const [isSqliteActive, setIsSqliteActive] = useState<boolean>(true);

  // 2. Database Stats & Snapshots
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [dbStats, setDbStats] = useState<DatabaseStats>({
    storageType: 'SQLite (shop.db)',
    dbPath: 'shop.db (Encrypted Local Storage)',
    databaseSizeKb: 15,
    productsCount: 0,
    categoriesCount: DEFAULT_CATEGORIES.length,
    salesCount: 0,
    purchasesCount: 0,
    customersCount: 0,
    frpRecordsCount: 0,
    ledgerCount: 0,
    isIntegrityOk: true
  });

  const [autoBackupConfig, setAutoBackupConfigState] = useState<AutoBackupConfig>({
    frequency: 'daily',
    backupDirectory: '%APPDATA%/AccessoryPro/backups',
    retentionCount: 10
  });

  // Check sync state
  const [isSynced, setIsSynced] = useState(true);
  const markAsSynced = () => setIsSynced(true);

  // Refresh database stats
  const refreshDbStats = useCallback(async () => {
    try {
      const stats = await sqliteDb.getStats();
      setDbStats(stats);
      const snaps = await getLocalSnapshots();
      setSnapshots(snaps);
    } catch (e) {
      console.warn('Failed to refresh stats:', e);
    }
  }, []);

  // --- INITIAL SQLITE HYDRATION & MIGRATION ON MOUNT ---
  useEffect(() => {
    let isMounted = true;

    async function initializeSQLiteEngine() {
      try {
        console.log('📦 Starting AccessoryPro SQLite Engine...');
        await sqliteDb.init();
        const sqliteReady = sqliteDb.isAvailable();
        if (isMounted) {
          setIsSqliteActive(sqliteReady);
        }

        // If SQLite/WASM fell back, skip migrations/queries and hydrate directly from local mirror + Firestore
        if (!sqliteReady) {
          console.warn('⚠️ SQLite unavailable in this runtime — continuing seamlessly with Firestore + local mirror.');
          if (isMounted) {
            setIsDbInitialized(true);
            refreshDbStats();
          }
          return;
        }

        // 1. Run migration from legacy LocalStorage if needed
        await DbRepository.migrateFromLocalStorageIfFirstRun();
        // Purge any legacy plaintext FRP records containing Aadhaar/IMEI from localStorage now that encrypted SQLite holds them
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem('accessories_frp_records');
          }
        } catch {}

        // 2. Fetch data & local tombstones from SQLite shop.db
        const dbDeletedIds = await DbRepository.getDeletedIds();
        dbDeletedIds.forEach((row) => {
          if (!row?.docId) return;
          switch (row.collection) {
            case 'products':
              deletedProductIdsRef.current.add(row.docId);
              break;
            case 'transactions':
              deletedTxIdsRef.current.add(row.docId);
              break;
            case 'frp_records':
              deletedFrpIdsRef.current.add(row.docId);
              break;
            case 'khata_parties':
              deletedKhataPartyIdsRef.current.add(row.docId);
              break;
            case 'khata_entries':
              deletedKhataEntryIdsRef.current.add(row.docId);
              break;
            case 'shop_expenses':
              deletedExpenseIdsRef.current.add(row.docId);
              break;
            case 'repair_jobs':
              deletedRepairJobIdsRef.current.add(row.docId);
              break;
          }
        });

        const dbCats = await DbRepository.getCategories();
        const dbProds = await DbRepository.getProducts();
        const dbTxs = await DbRepository.getTransactions();
        const dbFrp = await DbRepository.getFrpRecords();
        const dbKhataParties = await DbRepository.getKhataParties();
        const dbKhataEntries = await DbRepository.getKhataEntries();
        const dbExpenses = await DbRepository.getShopExpenses();
        const dbClosings = await DbRepository.getGallaClosings();
        const dbRepairJobs = await DbRepository.getRepairJobs();
        const dbProfile = await DbRepository.getShopProfile();
        const autoCfg = await DbRepository.getAutoBackupConfig();

        if (isMounted) {
          const cachedCats = readMirroredArray<Category>('accessories_categories');
          let deletedKeys = new Set<string>();
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              const rawDeleted = window.localStorage.getItem('ap_deleted_category_keys');
              if (rawDeleted) {
                const parsedDel = JSON.parse(rawDeleted);
                if (Array.isArray(parsedDel)) deletedKeys = new Set(parsedDel);
              }
            }
          } catch {}

          // Start from SQLite categories, recover any unsaved localStorage custom categories, then merge with current React state + defaults
          const combined = [...dbCats];
          cachedCats.forEach((c) => {
            if (c?.key && c?.name && !deletedKeys.has(c.key) && !combined.some((x) => x.key === c.key)) {
              combined.push(c);
            }
          });
          setCategories((prev) => {
            const merged = [...combined];
            prev.forEach((pCat) => {
              if (pCat?.key && pCat?.name && !deletedKeys.has(pCat.key) && !merged.some((x) => x.key === pCat.key)) {
                merged.push(pCat);
              }
            });
            const finalCats = ensureDefaultCategories(merged);
            mirrorLocalState('accessories_categories', finalCats);
            finalCats.forEach((c) => {
              if (!dbCats.some((existing) => existing.key === c.key)) {
                DbRepository.saveCategory(c).catch(console.error);
              }
            });
            return finalCats;
          });

          // Recover any mirrored localStorage items missing/newer than SQLite while enforcing deleted_ids
          const isDeletedProd = (p: Product) =>
            deletedProductIdsRef.current.has(p.id) || isQueuedForDelete('products', p.id);
          const cachedProds = readMirroredArray<Product>('accessories_products').filter(
            (p) => !isDeletedProd(p)
          );
          dbProds.forEach((p) => {
            if (isDeletedProd(p)) DbRepository.deleteProduct(p.id).catch(console.error);
          });
          setProducts((prev) => {
            const safeDbProds = dbProds.filter((p) => !isDeletedProd(p));
            const safePrevProds = prev.filter((p) => !isDeletedProd(p));
            const { merged: m1 } = mergeRecordsById(safeDbProds, cachedProds, (p) => parseTimestampMs(p.lastUpdated));
            const { merged: finalProds } = mergeRecordsById(m1, safePrevProds, (p) => parseTimestampMs(p.lastUpdated));
            const dbMap = new Map(safeDbProds.map((p) => [p.id, p]));
            finalProds.forEach((p) => {
              const existing = dbMap.get(p.id);
              if (!existing || parseTimestampMs(p.lastUpdated) > parseTimestampMs(existing.lastUpdated)) {
                DbRepository.saveProduct(p).catch(console.error);
              }
            });
            productsRef.current = finalProds;
            mirrorLocalState('accessories_products', finalProds);
            return finalProds;
          });

          const isDeletedTx = (t: Transaction) => {
            if (deletedTxIdsRef.current.has(t.id) || isQueuedForDelete('transactions', t.id)) return true;
            const linkedFrpId = t.frpRecordId || (t.id.startsWith('tx_frp_') ? t.id.slice('tx_frp_'.length) : '');
            return Boolean(
              linkedFrpId &&
                (deletedFrpIdsRef.current.has(linkedFrpId) || isQueuedForDelete('frp_records', linkedFrpId))
            );
          };
          const cachedTxs = readMirroredArray<Transaction>('accessories_transactions').filter(
            (t) => !isDeletedTx(t)
          );
          dbTxs.forEach((t) => {
            if (isDeletedTx(t)) {
              DbRepository.deleteTransaction(t.id, t.type).catch(console.error);
            }
          });
          setTransactions((prev) => {
            const safeDbTxs = dbTxs.filter((t) => !isDeletedTx(t));
            const safePrev = prev.filter((t) => !isDeletedTx(t));
            const { merged: m1 } = mergeRecordsById(safeDbTxs, cachedTxs, (t) => parseTimestampMs(t.date));
            const { merged: finalTxs } = mergeRecordsById(m1, safePrev, (t) => parseTimestampMs(t.date));
            finalTxs.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(safeDbTxs.map((t) => t.id));
            finalTxs.forEach((t) => {
              if (!dbIds.has(t.id)) {
                if (t.type === 'sale' || t.type === 'warranty_claim') {
                  DbRepository.recordSaleTransaction(t, undefined, false).catch(console.error);
                } else {
                  DbRepository.recordProcurementTransaction(t, false).catch(console.error);
                }
              }
            });
            transactionsRef.current = finalTxs;
            mirrorLocalState('accessories_transactions', finalTxs);
            return finalTxs;
          });

          const isDeletedFrp = (r: FrpRecord) =>
            deletedFrpIdsRef.current.has(r.id) || isQueuedForDelete('frp_records', r.id);
          dbFrp.forEach((r) => {
            if (isDeletedFrp(r)) {
              DbRepository.deleteFrpRecord(r.id).catch(console.error);
            }
          });
          setFrpRecords((prev) => {
            const safeDbFrp = dbFrp.filter((r) => !isDeletedFrp(r));
            const safePrevFrp = prev.filter((r) => !isDeletedFrp(r));
            const { merged } = mergeRecordsById(safeDbFrp, safePrevFrp, (r) => parseTimestampMs(r.date));
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            frpRecordsRef.current = merged;
            return merged;
          });

          const isDeletedKhataParty = (p: KhataParty) =>
            deletedKhataPartyIdsRef.current.has(p.id) || isQueuedForDelete('khata_parties', p.id);
          const cachedParties = readMirroredArray<KhataParty>('accessories_khata_parties').filter(
            (p) => !isDeletedKhataParty(p)
          );
          dbKhataParties.forEach((p) => {
            if (isDeletedKhataParty(p)) {
              DbRepository.deleteKhataParty(p.id).catch(console.error);
            }
          });
          setKhataParties((prev) => {
            const safeDbParties = dbKhataParties.filter((p) => !isDeletedKhataParty(p));
            const safePrevParties = prev.filter((p) => !isDeletedKhataParty(p));
            const { merged: m1 } = mergeRecordsById(safeDbParties, cachedParties, (p) => parseTimestampMs(p.updatedAt));
            const { merged: finalParties } = mergeRecordsById(m1, safePrevParties, (p) => parseTimestampMs(p.updatedAt));
            finalParties.sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
            const dbMap = new Map(safeDbParties.map((p) => [p.id, p]));
            finalParties.forEach((p) => {
              const ex = dbMap.get(p.id);
              if (!ex || parseTimestampMs(p.updatedAt) > parseTimestampMs(ex.updatedAt)) {
                DbRepository.saveKhataParty(p).catch(console.error);
              }
            });
            khataPartiesRef.current = finalParties;
            mirrorLocalState('accessories_khata_parties', finalParties);
            return finalParties;
          });

          const isDeletedKhataEntry = (e: KhataEntry) =>
            deletedKhataEntryIdsRef.current.has(e.id) ||
            deletedKhataPartyIdsRef.current.has(e.partyId) ||
            isQueuedForDelete('khata_entries', e.id) ||
            isQueuedForDelete('khata_parties', e.partyId);
          const cachedEntries = readMirroredArray<KhataEntry>('accessories_khata_entries').filter(
            (e) => !isDeletedKhataEntry(e)
          );
          dbKhataEntries.forEach((e) => {
            if (isDeletedKhataEntry(e)) {
              DbRepository.deleteKhataEntry(e.id).catch(console.error);
            }
          });
          setKhataEntries((prev) => {
            const safeDbEntries = dbKhataEntries.filter((e) => !isDeletedKhataEntry(e));
            const safePrevEntries = prev.filter((e) => !isDeletedKhataEntry(e));
            const { merged: m1 } = mergeRecordsById(safeDbEntries, cachedEntries, (e) => parseTimestampMs(e.date));
            const { merged: finalEntries } = mergeRecordsById(m1, safePrevEntries, (e) => parseTimestampMs(e.date));
            finalEntries.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(safeDbEntries.map((e) => e.id));
            finalEntries.forEach((e) => {
              if (!dbIds.has(e.id)) DbRepository.saveKhataEntry(e).catch(console.error);
            });
            khataEntriesRef.current = finalEntries;
            mirrorLocalState('accessories_khata_entries', finalEntries);
            return finalEntries;
          });

          const isDeletedExpense = (e: ShopExpense) =>
            deletedExpenseIdsRef.current.has(e.id) || isQueuedForDelete('shop_expenses', e.id);
          const cachedExpenses = readMirroredArray<ShopExpense>('accessories_shop_expenses').filter(
            (e) => !isDeletedExpense(e)
          );
          dbExpenses.forEach((e) => {
            if (isDeletedExpense(e)) DbRepository.deleteShopExpense(e.id).catch(console.error);
          });
          setShopExpenses((prev) => {
            const safeDbExpenses = dbExpenses.filter((e) => !isDeletedExpense(e));
            const safePrevExpenses = prev.filter((e) => !isDeletedExpense(e));
            const { merged: m1 } = mergeRecordsById(safeDbExpenses, cachedExpenses, (e) => parseTimestampMs(e.date));
            const { merged: finalExpenses } = mergeRecordsById(m1, safePrevExpenses, (e) => parseTimestampMs(e.date));
            finalExpenses.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(safeDbExpenses.map((e) => e.id));
            finalExpenses.forEach((e) => {
              if (!dbIds.has(e.id)) DbRepository.saveShopExpense(e).catch(console.error);
            });
            shopExpensesRef.current = finalExpenses;
            mirrorLocalState('accessories_shop_expenses', finalExpenses);
            return finalExpenses;
          });

          const cachedClosings = readMirroredArray<GallaClosing>('accessories_galla_closings');
          setGallaClosings((prev) => {
            const { merged: m1 } = mergeRecordsById(dbClosings, cachedClosings, (c) => parseTimestampMs(c.closedAt));
            const { merged: finalClosings } = mergeRecordsById(m1, prev, (c) => parseTimestampMs(c.closedAt));
            finalClosings.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
            const dbMap = new Map(dbClosings.map((c) => [c.id, c]));
            finalClosings.forEach((c) => {
              const ex = dbMap.get(c.id);
              if (!ex || parseTimestampMs(c.closedAt) > parseTimestampMs(ex.closedAt)) {
                DbRepository.saveGallaClosing(c).catch(console.error);
              }
            });
            mirrorLocalState('accessories_galla_closings', finalClosings);
            return finalClosings;
          });

          const isDeletedRepairJob = (j: RepairJob) =>
            deletedRepairJobIdsRef.current.has(j.id) || isQueuedForDelete('repair_jobs', j.id);
          const cachedJobs = readMirroredArray<RepairJob>('accessories_repair_jobs').filter(
            (j) => !isDeletedRepairJob(j)
          );
          dbRepairJobs.forEach((j) => {
            if (isDeletedRepairJob(j)) DbRepository.deleteRepairJob(j.id).catch(console.error);
          });
          setRepairJobs((prev) => {
            const safeDbJobs = dbRepairJobs.filter((j) => !isDeletedRepairJob(j));
            const safePrevJobs = prev.filter((j) => !isDeletedRepairJob(j));
            const { merged: m1 } = mergeRecordsById(safeDbJobs, cachedJobs, (j) => parseTimestampMs(j.updatedAt || j.createdAt));
            const { merged: finalJobs } = mergeRecordsById(m1, safePrevJobs, (j) => parseTimestampMs(j.updatedAt || j.createdAt));
            finalJobs.sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
            const dbMap = new Map(safeDbJobs.map((j) => [j.id, j]));
            finalJobs.forEach((j) => {
              const ex = dbMap.get(j.id);
              if (!ex || parseTimestampMs(j.updatedAt || j.createdAt) > parseTimestampMs(ex.updatedAt || ex.createdAt)) {
                DbRepository.saveRepairJob(j).catch(console.error);
              }
            });
            repairJobsRef.current = finalJobs;
            mirrorLocalState('accessories_repair_jobs', finalJobs);
            return finalJobs;
          });

          const mirroredProfile = readMirroredShopProfile();
          const isDbProfileDefault =
            dbProfile.shopName === DEFAULT_SHOP_PROFILE.shopName &&
            !dbProfile.upiId &&
            dbProfile.phone === DEFAULT_SHOP_PROFILE.phone;
          const isMirroredCustom =
            mirroredProfile.shopName !== DEFAULT_SHOP_PROFILE.shopName ||
            !!mirroredProfile.upiId ||
            mirroredProfile.phone !== DEFAULT_SHOP_PROFILE.phone;
          const resolvedProfile = isDbProfileDefault && isMirroredCustom ? mirroredProfile : dbProfile;
          setShopProfileState(resolvedProfile);
          setShopUpiIdState(resolvedProfile.upiId || '');
          mirrorLocalState('accessories_shop_profile', resolvedProfile);
          if (isDbProfileDefault && isMirroredCustom) {
            DbRepository.setShopProfile(resolvedProfile).catch(console.error);
          }

          setAutoBackupConfigState(autoCfg);
          setIsDbInitialized(true);

          await refreshDbStats();
          console.log(`✅ SQLite shop.db Ready: ${dbProds.length} Products, ${dbTxs.length} Transactions, ${dbFrp.length} FRP, ${dbKhataParties.length} Khata Parties, ${dbRepairJobs.length} Repair Jobs.`);
        }
      } catch (err) {
        console.error('SQLite initialization failed:', err);
        if (isMounted) {
          setIsSqliteActive(false);
          setIsDbInitialized(true);
        }
      }
    }

    initializeSQLiteEngine();

    return () => {
      isMounted = false;
    };
  }, [refreshDbStats]);

  // Mirror non-sensitive catalog/ledger cache immediately to LocalStorage & SessionStorage (FRP stays encrypted in SQLite only)
  useEffect(() => {
    if (!isDbInitialized) return;
    mirrorLocalState('accessories_categories', categories);
    mirrorLocalState('accessories_products', products);
    mirrorLocalState('accessories_transactions', transactions);
    mirrorLocalState('accessories_khata_parties', khataParties);
    mirrorLocalState('accessories_khata_entries', khataEntries);
    mirrorLocalState('accessories_shop_expenses', shopExpenses);
    mirrorLocalState('accessories_galla_closings', gallaClosings);
    mirrorLocalState('accessories_repair_jobs', repairJobs);
    mirrorLocalState('accessories_shop_profile', shopProfile);
  }, [
    categories,
    products,
    transactions,
    khataParties,
    khataEntries,
    shopExpenses,
    gallaClosings,
    repairJobs,
    shopProfile,
    isDbInitialized
  ]);

  // Sync Firestore in background ONLY if user is genuinely logged into Firebase Auth
  useEffect(() => {
    if (!isCloudAuthenticated || !user || !dbLoaded) return;
    if (!fbCategories || !fbProducts || !fbTransactions) return;

    const hasCloudData =
      fbCategories.length > 0 ||
      fbProducts.length > 0 ||
      fbTransactions.length > 0 ||
      (fbFrpRecords && fbFrpRecords.length > 0) ||
      (fbKhataParties && fbKhataParties.length > 0) ||
      (fbShopExpenses && fbShopExpenses.length > 0);

    if (!hasCloudData && !isStaffRestricted) {
      const alreadyUploadedKey = `auto_uploaded_sqlite_v2_${SHARED_SHOP_ID}_${user.uid}`;
      const alreadyUploaded = localStorage.getItem(alreadyUploadedKey) === 'true';

      if (!alreadyUploaded && (products.length > 0 || transactions.length > 0 || frpRecords.length > 0 || khataParties.length > 0 || shopExpenses.length > 0)) {
        localStorage.setItem(alreadyUploadedKey, 'true');

        if (db && auth?.currentUser) {
          const actorEmail = getActorEmail();
          const ops: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];
          categories.forEach((cat) => {
            ops.push({
              ref: doc(db, 'categories', `${SHARED_SHOP_ID}_${cat.key}`),
              data: sanitizeCategoryForCloud(cat, user.uid)
            });
          });
          products.filter((p) => !isRecordDeleted('products', p.id)).forEach((prod) => {
            ops.push({
              ref: doc(db, 'products', `${SHARED_SHOP_ID}_${prod.id}`),
              data: cleanFirestoreData({ ...prod, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: prod.createdBy || actorEmail })
            });
          });
          transactions.filter((t) => !isRecordDeleted('transactions', t.id)).forEach((tx) => {
            ops.push({
              ref: doc(db, 'transactions', `${SHARED_SHOP_ID}_${tx.id}`),
              data: cleanFirestoreData({ ...tx, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: tx.createdBy || actorEmail })
            });
          });
          frpRecords.filter((f) => !isRecordDeleted('frp_records', f.id)).forEach((frp) => {
            ops.push({
              ref: doc(db, 'frp_records', `${SHARED_SHOP_ID}_${frp.id}`),
              data: cleanFirestoreData({
                ...stripBase64FromFrpPayload(frp, frp.id),
                shopId: SHARED_SHOP_ID,
                userId: user.uid,
                createdBy: frp.createdBy || actorEmail
              })
            });
          });
          khataParties.filter((p) => !isRecordDeleted('khata_parties', p.id)).forEach((party) => {
            ops.push({
              ref: doc(db, 'khata_parties', `${SHARED_SHOP_ID}_${party.id}`),
              data: cleanFirestoreData({ ...party, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: party.createdBy || actorEmail })
            });
          });
          khataEntries
            .filter((e) => !isRecordDeleted('khata_entries', e.id) && !isRecordDeleted('khata_parties', e.partyId))
            .forEach((entry) => {
              ops.push({
                ref: doc(db, 'khata_entries', `${SHARED_SHOP_ID}_${entry.id}`),
                data: cleanFirestoreData({ ...entry, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: entry.createdBy || actorEmail })
              });
            });
          shopExpenses.filter((e) => !isRecordDeleted('shop_expenses', e.id)).forEach((exp) => {
            ops.push({
              ref: doc(db, 'shop_expenses', `${SHARED_SHOP_ID}_${exp.id}`),
              data: cleanFirestoreData({ ...exp, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: exp.createdBy || actorEmail })
            });
          });
          gallaClosings.forEach((gc) => {
            ops.push({
              ref: doc(db, 'galla_closings', `${SHARED_SHOP_ID}_${gc.id}`),
              data: cleanFirestoreData({ ...gc, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: gc.createdBy || actorEmail })
            });
          });
          repairJobs.filter((j) => !isRecordDeleted('repair_jobs', j.id)).forEach((rj) => {
            ops.push({
              ref: doc(db, 'repair_jobs', `${SHARED_SHOP_ID}_${rj.id}`),
              data: cleanFirestoreData({ ...rj, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: rj.createdBy || actorEmail })
            });
          });
          if (shopProfile && shopProfile.shopName?.trim()) {
            ops.push({
              ref: doc(db, 'shop_profiles', SHARED_SHOP_ID),
              data: cleanFirestoreData({
                shopName: shopProfile.shopName.trim().slice(0, 120),
                tagline: (shopProfile.tagline || '').trim().slice(0, 200),
                address: (shopProfile.address || '').trim().slice(0, 300),
                phone: (shopProfile.phone || '').trim().slice(0, 40),
                gstin: (shopProfile.gstin || '').trim().slice(0, 32),
                upiId: (shopProfile.upiId || '').trim().slice(0, 120),
                receiptFooter: (shopProfile.receiptFooter || '').trim().slice(0, 240),
                instagramHandle: (shopProfile.instagramHandle || '').trim().slice(0, 80),
                instagramUrl: (shopProfile.instagramUrl || '').trim().slice(0, 300),
                updatedAt: new Date().toISOString(),
                shopId: SHARED_SHOP_ID,
                userId: user.uid,
                createdBy: shopProfile.createdBy || actorEmail
              })
            });
          }

          (async () => {
            try {
              const CHUNK_SIZE = 450;
              for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
                const batch = writeBatch(db);
                ops.slice(i, i + CHUNK_SIZE).forEach(({ ref, data }) => {
                  if (ref.parent?.id === 'frp_records') {
                    batch.set(ref, data);
                  } else {
                    batch.set(ref, data, { merge: true });
                  }
                });
                await batch.commit();
              }
            } catch (e) {
              handleFirestoreError(e, OperationType.WRITE, 'batch_sync');
            }
          })();
        }
      }
    }
  }, [
    isCloudAuthenticated,
    user?.uid,
    dbLoaded,
    fbCategories,
    fbProducts,
    fbTransactions,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    categories,
    products,
    transactions,
    frpRecords,
    khataParties,
    khataEntries,
    shopExpenses,
    gallaClosings
  ]);

  // Dedicated real-time Categories merge & sync with Firestore (runs immediately when categories snapshot arrives)
  useEffect(() => {
    const cloudUser = getActiveCloudUser();
    if (!cloudUser || !db || !categoriesCloudLoaded) return;

    let deletedKeys = new Set<string>();
    try {
      const rawDel = localStorage.getItem('ap_deleted_category_keys');
      if (rawDel) {
        const parsed = JSON.parse(rawDel);
        if (Array.isArray(parsed)) deletedKeys = new Set(parsed);
      }
    } catch {}

    const cloudCats = Array.isArray(fbCategories) ? fbCategories : [];

    // 1. Merge all saved Firestore categories with local & default categories so custom categories never vanish on reload.
    // Never auto-delete local categories based on missing keys in a snapshot; deletions happen only on explicit user Delete clicks.
    if (cloudCats.length > 0) {
      cloudCats.forEach((fc) => {
        if (fc?.key && fc?.name && !isDeprecatedLegacyCategory(fc)) {
          everSeenCloudCatKeysRef.current.add(fc.key);
        }
      });

      const catsToSaveLocally: Category[] = [];
      setCategories((prev) => {
        let changed = false;
        let nextCategories = [...prev];

        cloudCats.forEach((fc) => {
          if (!fc?.key || !fc?.name || deletedKeys.has(fc.key) || isDeprecatedLegacyCategory(fc)) return;
          const def = DEFAULT_CATEGORIES.find((d) => d.key === fc.key);
          const renameRule = LEGACY_CATEGORY_NAME_MAP[fc.key];
          const normalizedName =
            renameRule && fc.name.trim().toLowerCase() === renameRule.oldName
              ? renameRule.newName
              : fc.name;
          const normalizedIcon =
            fc.key === 'other' && fc.icon === 'Layers' && def?.icon
              ? def.icon
              : fc.icon || def?.icon || 'Layers';
          const normalizedSortOrder =
            typeof fc.sortOrder === 'number' && fc.sortOrder !== 99
              ? fc.sortOrder
              : def?.sortOrder ?? 99;
          const cleanCloudCat: Category = {
            key: fc.key,
            name: normalizedName,
            icon: normalizedIcon,
            gradientFrom: fc.gradientFrom || def?.gradientFrom || '#5B8DEF',
            gradientTo: fc.gradientTo || def?.gradientTo || '#2DD4BF',
            subTags: Array.isArray(fc.subTags)
              ? fc.subTags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
              : def?.subTags
              ? [...def.subTags]
              : [],
            isServiceOnly: fc.isServiceOnly !== undefined ? Boolean(fc.isServiceOnly) : Boolean(def?.isServiceOnly),
            sortOrder: normalizedSortOrder,
            userId: fc.userId || cloudUser.uid
          };
          const existingIdx = nextCategories.findIndex((lc) => lc.key === fc.key);
          if (existingIdx === -1) {
            nextCategories.push(cleanCloudCat);
            catsToSaveLocally.push(cleanCloudCat);
            changed = true;
          } else {
            const existing = nextCategories[existingIdx];
            const prevTags = JSON.stringify(existing.subTags || []);
            const nextTags = JSON.stringify(cleanCloudCat.subTags || []);
            if (
              existing.name !== cleanCloudCat.name ||
              existing.icon !== cleanCloudCat.icon ||
              existing.gradientFrom !== cleanCloudCat.gradientFrom ||
              existing.gradientTo !== cleanCloudCat.gradientTo ||
              prevTags !== nextTags ||
              Boolean(existing.isServiceOnly) !== Boolean(cleanCloudCat.isServiceOnly) ||
              (existing.sortOrder ?? 99) !== (cleanCloudCat.sortOrder ?? 99)
            ) {
              nextCategories[existingIdx] = cleanCloudCat;
              catsToSaveLocally.push(cleanCloudCat);
              changed = true;
            }
          }
        });

        if (!changed) return prev;
        const finalCats = ensureDefaultCategories(nextCategories, true);
        if (areCategoryListsEqual(prev, finalCats)) return prev;
        try {
          window.localStorage.setItem('accessories_categories', JSON.stringify(finalCats));
        } catch {}
        return finalCats;
      });

      catsToSaveLocally.forEach((c) => DbRepository.saveCategory(c).catch(console.error));
    }

    // 2. Backfill any local categories (Owner-only) missing from Firestore & clean deprecated duplicates
    if (isDbInitialized && !isStaffRestricted) {
      const cloudKeySet = new Set(cloudCats.map((c) => c.key));
      // Clean up legacy 'cable' or duplicate 'software' categories from Firestore once migrated
      cloudCats.forEach((fc) => {
        if (isDeprecatedLegacyCategory(fc) && !cleanedLegacyCategoryKeysRef.current.has(fc.key)) {
          cleanedLegacyCategoryKeysRef.current.add(fc.key);
          removeFromFirestore('categories', fc.key);
          DbRepository.deleteCategory(fc.key, fc.key === 'cable' ? 'charger' : 'software_frp').catch(console.error);
        }
      });

      categoriesRef.current.forEach((localCat) => {
        if (!localCat?.key || !localCat?.name || deletedKeys.has(localCat.key) || isDeprecatedLegacyCategory(localCat)) return;
        const syncTag = `${SHARED_SHOP_ID}:${localCat.key}`;
        if (!cloudKeySet.has(localCat.key) && !syncedCategoryKeysRef.current.has(syncTag)) {
          syncedCategoryKeysRef.current.add(syncTag);
          const docId = `${SHARED_SHOP_ID}_${localCat.key}`;
          (async () => {
            try {
              await setDoc(
                doc(db, 'categories', docId),
                sanitizeCategoryForCloud(localCat, cloudUser.uid),
                { merge: true }
              );
            } catch (err) {
              syncedCategoryKeysRef.current.delete(syncTag);
              handleFirestoreError(err, OperationType.CREATE, `categories/${docId}`);
            }
          })();
        }
      });
    }
  }, [
    isCloudAuthenticated,
    user?.uid,
    categoriesCloudLoaded,
    isDbInitialized,
    isStaffRestricted,
    fbCategories
  ]);

  // Auto-hydrate Khata/Expenses/Galla/RepairJobs/ShopProfile from Firestore if local SQLite is empty
  useEffect(() => {
    const cloudUser = getActiveCloudUser();
    if (!cloudUser || !db || !dbLoaded || !isDbInitialized) return;

    if (khataParties.length === 0 && fbKhataParties && fbKhataParties.length > 0) {
      const filteredFbParties = fbKhataParties.filter(
        (p) =>
          !deletedKhataPartyIdsRef.current.has(p.id) &&
          !stagingDeletedKhataPartyIdsRef.current.has(p.id) &&
          !isQueuedForDelete('khata_parties', p.id)
      );
      if (filteredFbParties.length > 0) {
        khataPartiesRef.current = filteredFbParties;
        mirrorLocalState('accessories_khata_parties', filteredFbParties);
        setKhataParties(filteredFbParties);
        filteredFbParties.forEach((p) => DbRepository.saveKhataParty(p).catch(console.error));
      }
    }
    if (khataEntries.length === 0 && fbKhataEntries && fbKhataEntries.length > 0) {
      const filteredFbEntries = fbKhataEntries.filter(
        (e) =>
          !deletedKhataEntryIdsRef.current.has(e.id) &&
          !deletedKhataPartyIdsRef.current.has(e.partyId) &&
          !stagingDeletedKhataEntryIdsRef.current.has(e.id) &&
          !stagingDeletedKhataPartyIdsRef.current.has(e.partyId) &&
          !isQueuedForDelete('khata_entries', e.id) &&
          !isQueuedForDelete('khata_parties', e.partyId)
      );
      if (filteredFbEntries.length > 0) {
        khataEntriesRef.current = filteredFbEntries;
        mirrorLocalState('accessories_khata_entries', filteredFbEntries);
        setKhataEntries(filteredFbEntries);
        filteredFbEntries.forEach((e) => DbRepository.saveKhataEntry(e).catch(console.error));
      }
    }
    if (shopExpenses.length === 0 && fbShopExpenses && fbShopExpenses.length > 0) {
      const filteredFbExpenses = fbShopExpenses.filter(
        (ex) =>
          !deletedExpenseIdsRef.current.has(ex.id) &&
          !stagingDeletedExpenseIdsRef.current.has(ex.id) &&
          !isQueuedForDelete('shop_expenses', ex.id)
      );
      if (filteredFbExpenses.length > 0) {
        shopExpensesRef.current = filteredFbExpenses;
        mirrorLocalState('accessories_shop_expenses', filteredFbExpenses);
        setShopExpenses(filteredFbExpenses);
        filteredFbExpenses.forEach((ex) => DbRepository.saveShopExpense(ex).catch(console.error));
      }
    }
    if (gallaClosings.length === 0 && fbGallaClosings && fbGallaClosings.length > 0) {
      setGallaClosings(fbGallaClosings);
      fbGallaClosings.forEach((gc) => DbRepository.saveGallaClosing(gc).catch(console.error));
    }
    if (repairJobs.length === 0 && fbRepairJobs && fbRepairJobs.length > 0) {
      const filteredFbJobs = fbRepairJobs.filter(
        (rj) =>
          !deletedRepairJobIdsRef.current.has(rj.id) &&
          !stagingDeletedRepairJobIdsRef.current.has(rj.id) &&
          !isQueuedForDelete('repair_jobs', rj.id)
      );
      if (filteredFbJobs.length > 0) {
        repairJobsRef.current = filteredFbJobs;
        mirrorLocalState('accessories_repair_jobs', filteredFbJobs);
        setRepairJobs(filteredFbJobs);
        filteredFbJobs.forEach((rj) => DbRepository.saveRepairJob(rj).catch(console.error));
      }
    }
    if (fbShopProfile && fbShopProfile.shopName?.trim()) {
      const mergedCloudProfile: ShopProfile = {
        shopName: fbShopProfile.shopName.trim().slice(0, 100),
        tagline: (fbShopProfile.tagline || '').trim().slice(0, 140),
        address: (fbShopProfile.address || '').trim().slice(0, 240) || DEFAULT_SHOP_PROFILE.address,
        phone: (fbShopProfile.phone || '').trim().slice(0, 40) || DEFAULT_SHOP_PROFILE.phone,
        gstin: (fbShopProfile.gstin || '').trim().toUpperCase().slice(0, 30),
        upiId: (fbShopProfile.upiId || '').trim().slice(0, 100),
        receiptFooter: (fbShopProfile.receiptFooter || DEFAULT_SHOP_PROFILE.receiptFooter).trim().slice(0, 160),
        instagramHandle: (fbShopProfile.instagramHandle || '').trim().slice(0, 80) || DEFAULT_SHOP_PROFILE.instagramHandle,
        instagramUrl: (fbShopProfile.instagramUrl || '').trim().slice(0, 300) || DEFAULT_SHOP_PROFILE.instagramUrl
      };
      const isDifferent =
        mergedCloudProfile.shopName !== shopProfile.shopName ||
        mergedCloudProfile.tagline !== shopProfile.tagline ||
        mergedCloudProfile.address !== shopProfile.address ||
        mergedCloudProfile.phone !== shopProfile.phone ||
        mergedCloudProfile.gstin !== shopProfile.gstin ||
        mergedCloudProfile.upiId !== shopProfile.upiId ||
        mergedCloudProfile.receiptFooter !== shopProfile.receiptFooter ||
        mergedCloudProfile.instagramHandle !== shopProfile.instagramHandle ||
        mergedCloudProfile.instagramUrl !== shopProfile.instagramUrl;

      if (isDifferent) {
        setShopProfileState(mergedCloudProfile);
        setShopUpiIdState(mergedCloudProfile.upiId);
        DbRepository.setShopProfile(mergedCloudProfile).catch(console.error);
      }
    }

    if (fbShopBranding) {
      const cloudQuickItems = sanitizeQuickRepairItems(fbShopBranding.quickRepairItems);
      const localQuickItems = brandingSettings.quickRepairItems;
      const cloudTs = Date.parse(fbShopBranding.updatedAt || '') || 0;
      const localTs = Date.parse(brandingSettings.updatedAt || '') || 0;
      const shouldAdoptCloudQuick =
        cloudQuickItems !== undefined &&
        (localQuickItems === undefined || cloudTs >= localTs);
      const mergedQuickItems = shouldAdoptCloudQuick ? cloudQuickItems : localQuickItems;
      const mergedCloudBranding: ShopBrandingSettings = {
        customLogoDataUrl: (fbShopBranding.customLogoDataUrl || '').trim(),
        upiQrImageDataUrl: (fbShopBranding.upiQrImageDataUrl || '').trim(),
        authorizedSignatureName:
          (fbShopBranding.authorizedSignatureName || '').trim() ||
          DEFAULT_SHOP_BRANDING.authorizedSignatureName,
        ...(mergedQuickItems !== undefined ? { quickRepairItems: mergedQuickItems } : {}),
        updatedAt: shouldAdoptCloudQuick || cloudTs >= localTs ? fbShopBranding.updatedAt : brandingSettings.updatedAt,
        shopId: SHARED_SHOP_ID,
        createdBy: fbShopBranding.createdBy
      };
      const isQuickItemsDifferent =
        shouldAdoptCloudQuick &&
        JSON.stringify(cloudQuickItems) !== JSON.stringify(localQuickItems);
      const isBrandingDifferent =
        mergedCloudBranding.customLogoDataUrl !== brandingSettings.customLogoDataUrl ||
        mergedCloudBranding.upiQrImageDataUrl !== brandingSettings.upiQrImageDataUrl ||
        mergedCloudBranding.authorizedSignatureName !== brandingSettings.authorizedSignatureName ||
        isQuickItemsDifferent;

      if (isBrandingDifferent) {
        setBrandingSettingsState(mergedCloudBranding);
        mirrorLocalState('shivaji_shop_branding_settings', mergedCloudBranding);
        if (shouldAdoptCloudQuick && cloudQuickItems !== undefined) {
          mirrorLocalState(QUICK_REPAIR_ITEMS_STORAGE_KEY, cloudQuickItems);
        }
      }
    }
  }, [
    isCloudAuthenticated,
    user?.uid,
    dbLoaded,
    isDbInitialized,
    khataParties.length,
    khataEntries.length,
    fbShopProfile,
    fbShopBranding,
    shopExpenses.length,
    gallaClosings.length,
    repairJobs.length,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs
  ]);

  const triggerOrQueueSheetBackup = useCallback(
    (type: 'khata' | 'inventory') => {
      if (isOnlineRef.current) {
        if (type === 'khata') {
          scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);
        } else {
          scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);
        }
        if (pendingSheetSyncsRef.current[type]) {
          persistPendingSheetSyncs({ ...pendingSheetSyncsRef.current, [type]: false });
        }
      } else {
        persistPendingSheetSyncs({ ...pendingSheetSyncsRef.current, [type]: true });
      }
    },
    [persistPendingSheetSyncs]
  );

  const flushPendingOfflineWork = useCallback(async () => {
    if (!isOnlineRef.current) return;
    await flushPendingDeletes();
    const sheetFlags = pendingSheetSyncsRef.current;
    if (sheetFlags.khata) {
      scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);
    }
    if (sheetFlags.inventory) {
      scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);
    }
    if (sheetFlags.khata || sheetFlags.inventory) {
      persistPendingSheetSyncs({});
    }
  }, [flushPendingDeletes, persistPendingSheetSyncs]);

  // Flush queued deletes & deferred Google Sheets backups immediately when browser returns 'online'
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      isOnlineRef.current = true;
      flushPendingOfflineWork().catch(console.error);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [flushPendingOfflineWork]);

  // Flush any still-staged 5-second undo deletes if the user closes/refreshes the tab before the timer fires
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const commitAllStaged = () => {
      const jobs: Array<{ timerId: number; commit: () => void; undo: () => void }> = [];
      stagedUndoJobsRef.current.forEach((job) => jobs.push(job));
      stagedUndoJobsRef.current.clear();
      jobs.forEach((job) => {
        window.clearTimeout(job.timerId);
        try {
          job.commit();
        } catch {}
      });
    };
    window.addEventListener('beforeunload', commitAllStaged);
    window.addEventListener('pagehide', commitAllStaged);
    return () => {
      window.removeEventListener('beforeunload', commitAllStaged);
      window.removeEventListener('pagehide', commitAllStaged);
    };
  }, []);

  const scheduleUndoableDelete = (options: {
    message: string;
    commit: () => void;
    undo: () => void;
  }) => {
    const jobId = `deljob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const runCommit = () => {
      const existing = stagedUndoJobsRef.current.get(jobId);
      if (!existing) return;
      stagedUndoJobsRef.current.delete(jobId);
      window.clearTimeout(existing.timerId);
      options.commit();
    };
    const runUndo = () => {
      const existing = stagedUndoJobsRef.current.get(jobId);
      if (!existing) return;
      stagedUndoJobsRef.current.delete(jobId);
      window.clearTimeout(existing.timerId);
      options.undo();
    };

    if (!notifyWithUndoRef.current) {
      options.commit();
      return;
    }

    const timerId = window.setTimeout(runCommit, 5000);
    stagedUndoJobsRef.current.set(jobId, { timerId, commit: runCommit, undo: runUndo });
    notifyWithUndoRef.current({
      message: options.message,
      durationMs: 5000,
      undoLabel: 'Undo',
      onUndo: runUndo
    });
  };

  // Flush ONLY explicit user-initiated pending deletes & queued Google Sheets syncs when online.
  // NO automatic background tombstone creation or missing-ID local/cloud wipes are ever performed here.
  useEffect(() => {
    const cloudUser = getActiveCloudUser();
    const online = isOnlineParam !== false && (typeof navigator === 'undefined' || navigator.onLine);
    if (!cloudUser || !db || !dbLoaded || !isDbInitialized || !online) return;

    if (
      !isStaffRestricted &&
      (pendingDeletesRef.current.length > 0 ||
        pendingSheetSyncsRef.current.khata ||
        pendingSheetSyncsRef.current.inventory)
    ) {
      flushPendingOfflineWork().catch(console.error);
    }
  }, [
    user?.uid,
    dbLoaded,
    isDbInitialized,
    isStaffRestricted,
    isOnlineParam,
    flushPendingOfflineWork
  ]);

  // 3. Apply explicit multi-device tombstones created by a manual user Delete click on another device.
  // Never writes to `deleted_records` and never reacts to empty snapshots or listener errors.
  useEffect(() => {
    if (!isDbInitialized) return;
    if (!fbDeletedRecords || fbDeletedRecords.length === 0) return;
    const byCol = new Map<string, Set<string>>();
    const addTarget = (col: string, id: string) => {
      if (!col || !id) return;
      let set = byCol.get(col);
      if (!set) {
        set = new Set<string>();
        byCol.set(col, set);
      }
      set.add(id);
    };

    fbDeletedRecords.forEach((rec) => {
      if (rec?.collection && rec?.id) {
        addTarget(rec.collection, rec.id);
      }
    });

    if (byCol.size === 0) return;

    const prodIds = Array.from(byCol.get('products') || []);
    if (prodIds.length > 0) {
      const prodSet = new Set(prodIds);
      const newProdIds = prodIds.filter((id) => !deletedProductIdsRef.current.has(id));
      if (newProdIds.length > 0) {
        markDeletedIds(
          deletedProductIdsRef,
          'ap_deleted_product_ids',
          newProdIds,
          confirmedCloudProductIdsRef,
          'ap_confirmed_cloud_product_ids'
        );
      }
      const nextProds = productsRef.current.filter((p) => !prodSet.has(p.id));
      if (nextProds.length !== productsRef.current.length) {
        productsRef.current = nextProds;
        mirrorLocalState('accessories_products', nextProds);
        setProducts(nextProds);
      }
      prodIds.forEach((pid) => DbRepository.deleteProduct(pid).catch(console.error));
    }

    const frpIds = Array.from(byCol.get('frp_records') || []);
    if (frpIds.length > 0) {
      const frpSet = new Set(frpIds);
      const newFrpIds = frpIds.filter((id) => !deletedFrpIdsRef.current.has(id));
      if (newFrpIds.length > 0) {
        markDeletedIds(
          deletedFrpIdsRef,
          'ap_deleted_frp_ids',
          newFrpIds,
          confirmedCloudFrpIdsRef,
          'ap_confirmed_cloud_frp_ids'
        );
      }
      const nextFrps = frpRecordsRef.current.filter((r) => !frpSet.has(r.id));
      if (nextFrps.length !== frpRecordsRef.current.length) {
        frpRecordsRef.current = nextFrps;
        setFrpRecords(nextFrps);
      }
      frpIds.forEach((fid) => {
        DbRepository.deleteFrpRecord(fid).catch(console.error);
        deleteFrpLocalAssets(fid).catch(() => {});
        addTarget('transactions', `tx_frp_${fid}`);
      });
      transactionsRef.current.forEach((t) => {
        if (t.frpRecordId && frpSet.has(t.frpRecordId)) {
          addTarget('transactions', t.id);
        }
      });
    }

    const txIds = Array.from(byCol.get('transactions') || []);
    if (txIds.length > 0) {
      const txSet = new Set(txIds);
      const newTxIds = txIds.filter((id) => !deletedTxIdsRef.current.has(id));
      if (newTxIds.length > 0) {
        markDeletedIds(
          deletedTxIdsRef,
          'ap_deleted_tx_ids',
          newTxIds,
          confirmedCloudTxIdsRef,
          'ap_confirmed_cloud_tx_ids'
        );
      }
      const nextTxs = transactionsRef.current.filter((t) => !txSet.has(t.id));
      if (nextTxs.length !== transactionsRef.current.length) {
        transactionsRef.current = nextTxs;
        mirrorLocalState('accessories_transactions', nextTxs);
        setTransactions(nextTxs);
      }
      txIds.forEach((tid) => DbRepository.deleteTransaction(tid).catch(console.error));
      khataEntriesRef.current.forEach((e) => {
        if (e.referenceTxId && (txSet.has(e.referenceTxId) || frpIds.includes(e.referenceTxId))) {
          addTarget('khata_entries', e.id);
        }
      });
    }

    const partyIds = Array.from(byCol.get('khata_parties') || []);
    if (partyIds.length > 0) {
      const partySet = new Set(partyIds);
      const newPartyIds = partyIds.filter((id) => !deletedKhataPartyIdsRef.current.has(id));
      if (newPartyIds.length > 0) {
        markDeletedIds(
          deletedKhataPartyIdsRef,
          'ap_deleted_khata_party_ids',
          newPartyIds,
          confirmedCloudKhataPartyIdsRef,
          'ap_confirmed_cloud_khata_party_ids'
        );
      }
      const nextParties = khataPartiesRef.current.filter((p) => !partySet.has(p.id));
      if (nextParties.length !== khataPartiesRef.current.length) {
        khataPartiesRef.current = nextParties;
        mirrorLocalState('accessories_khata_parties', nextParties);
        setKhataParties(nextParties);
      }
      partyIds.forEach((pid) => DbRepository.deleteKhataParty(pid).catch(console.error));
      khataEntriesRef.current.forEach((e) => {
        if (partySet.has(e.partyId)) addTarget('khata_entries', e.id);
      });
    }

    const entryIds = Array.from(byCol.get('khata_entries') || []);
    if (entryIds.length > 0) {
      const entrySet = new Set(entryIds);
      const newEntryIds = entryIds.filter((id) => !deletedKhataEntryIdsRef.current.has(id));
      if (newEntryIds.length > 0) {
        markDeletedIds(
          deletedKhataEntryIdsRef,
          'ap_deleted_khata_entry_ids',
          newEntryIds,
          confirmedCloudKhataEntryIdsRef,
          'ap_confirmed_cloud_khata_entry_ids'
        );
      }
      const nextEntries = khataEntriesRef.current.filter((e) => !entrySet.has(e.id));
      if (nextEntries.length !== khataEntriesRef.current.length) {
        khataEntriesRef.current = nextEntries;
        mirrorLocalState('accessories_khata_entries', nextEntries);
        setKhataEntries(nextEntries);
      }
      entryIds.forEach((eid) => DbRepository.deleteKhataEntry(eid).catch(console.error));
    }

    const expIds = Array.from(byCol.get('shop_expenses') || []);
    if (expIds.length > 0) {
      const expSet = new Set(expIds);
      const newExpIds = expIds.filter((id) => !deletedExpenseIdsRef.current.has(id));
      if (newExpIds.length > 0) {
        markDeletedIds(
          deletedExpenseIdsRef,
          'ap_deleted_expense_ids',
          newExpIds,
          confirmedCloudExpenseIdsRef,
          'ap_confirmed_cloud_expense_ids'
        );
      }
      const nextExps = shopExpensesRef.current.filter((e) => !expSet.has(e.id));
      if (nextExps.length !== shopExpensesRef.current.length) {
        shopExpensesRef.current = nextExps;
        mirrorLocalState('accessories_shop_expenses', nextExps);
        setShopExpenses(nextExps);
      }
      expIds.forEach((eid) => DbRepository.deleteShopExpense(eid).catch(console.error));
    }

    const jobIds = Array.from(byCol.get('repair_jobs') || []);
    if (jobIds.length > 0) {
      const jobSet = new Set(jobIds);
      const newJobIds = jobIds.filter((id) => !deletedRepairJobIdsRef.current.has(id));
      if (newJobIds.length > 0) {
        markDeletedIds(
          deletedRepairJobIdsRef,
          'ap_deleted_repair_job_ids',
          newJobIds,
          confirmedCloudRepairJobIdsRef,
          'ap_confirmed_cloud_repair_job_ids'
        );
      }
      const nextJobs = repairJobsRef.current.filter((j) => !jobSet.has(j.id));
      if (nextJobs.length !== repairJobsRef.current.length) {
        repairJobsRef.current = nextJobs;
        mirrorLocalState('accessories_repair_jobs', nextJobs);
        setRepairJobs(nextJobs);
      }
      jobIds.forEach((jid) => DbRepository.deleteRepairJob(jid).catch(console.error));
    }

    const gallaIds = Array.from(byCol.get('galla_closings') || []);
    if (gallaIds.length > 0) {
      const gallaSet = new Set(gallaIds);
      setGallaClosings((prev) => {
        const next = prev.filter((g) => !gallaSet.has(g.id));
        if (next.length !== prev.length) {
          mirrorLocalState('accessories_galla_closings', next);
          return next;
        }
        return prev;
      });
      gallaIds.forEach((gid) => DbRepository.deleteGallaClosing(gid).catch(console.error));
    }
  }, [isDbInitialized, fbDeletedRecords, fbRemovedEvents]);

  // =========================================================================
  // ACTIONS: PRODUCTS
  // =========================================================================

  const sanitizeProductForCloud = (prod: Product, uid: string) => {
    const safeNum = (val: unknown, fallback = 0) => {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    };
    const payload: Record<string, any> = {
      id: String(prod.id).slice(0, 100),
      name: (prod.name || 'Unnamed Product').trim().slice(0, 200) || 'Unnamed Product',
      sku: (prod.sku || '').trim().slice(0, 80),
      categoryKey: (prod.categoryKey || 'other').trim().slice(0, 80) || 'other',
      quantity: Math.min(1000000, Math.max(-100000, Math.round(safeNum(prod.quantity, 0)))),
      purchaseCost: Math.min(100000000, Math.max(0, safeNum(prod.purchaseCost, 0))),
      minSellPrice: prod.minSellPrice !== undefined && prod.minSellPrice !== null && Number.isFinite(Number(prod.minSellPrice))
        ? Math.max(0, Number(prod.minSellPrice))
        : null,
      recommendedSellPrice: Math.min(100000000, Math.max(0, safeNum(prod.recommendedSellPrice, 0))),
      lastUpdated: (prod.lastUpdated || new Date().toISOString()).slice(0, 64),
      warrantyMonths: Math.max(0, Math.round(safeNum(prod.warrantyMonths, 0) * 100) / 100),
      defectiveQuantity: Math.max(0, Math.round(safeNum(prod.defectiveQuantity, 0))),
      isFolder: !!prod.isFolder,
      shopId: SHARED_SHOP_ID,
      userId: uid,
      createdBy: String(prod.createdBy || getActorEmail()).slice(0, 254)
    };

    if (prod.boxCode && prod.boxCode.trim()) {
      payload.boxCode = prod.boxCode.trim().slice(0, 40);
    }
    if (prod.glassType && prod.glassType.trim()) {
      payload.glassType = prod.glassType.trim().slice(0, 80);
    }
    if (prod.compatibleModels && prod.compatibleModels.trim()) {
      payload.compatibleModels = prod.compatibleModels.trim().slice(0, 2000);
    }
    if (prod.subTag && prod.subTag.trim()) {
      payload.subTag = prod.subTag.trim().slice(0, 80);
    }
    if (Array.isArray(prod.compatibility) && prod.compatibility.length > 0) {
      payload.compatibility = prod.compatibility.map((c) => String(c).trim()).filter(Boolean).slice(0, 100);
    }

    if (prod.isFolder || prod.categoryKey === 'folder') {
      if (prod.brand) payload.brand = prod.brand.trim().slice(0, 80);
      if (prod.primaryModel) payload.primaryModel = prod.primaryModel.trim().slice(0, 120);
      if (Array.isArray(prod.variants)) {
        payload.variants = prod.variants.slice(0, 50).map((v) => ({
          quality: String(v.quality || 'Standard').trim().slice(0, 60) || 'Standard',
          color: String(v.color || '').trim().slice(0, 40),
          costPrice: Math.max(0, safeNum(v.costPrice, 0)),
          sellingPrice: Math.max(0, safeNum(v.sellingPrice, 0)),
          stock: Math.max(0, Math.round(safeNum(v.stock, 0)))
        }));
      }
    }

    return cleanFirestoreData(payload);
  };

  const writeProductToFirestore = (
    prod: Product,
    opType: OperationType
  ) => {
    const cloudUser = getActiveCloudUser();
    if (!db || !cloudUser || !authRole) return;
    const docId = prod.id.startsWith(`${SHARED_SHOP_ID}_`) ? prod.id : `${SHARED_SHOP_ID}_${prod.id}`;
    const fullPayload = sanitizeProductForCloud(prod, cloudUser.uid);
    const ref = doc(db, 'products', docId);
    trackPendingWrite('products', docId);
    setDoc(ref, fullPayload, { merge: true })
      .then(() => {
        if (isOnlineRef.current) untrackPendingWrite('products', docId);
      })
      .catch((err: any) => {
        const code = String(err?.code || err?.message || '').toLowerCase();
        const hasExtendedGlassFields =
          'boxCode' in fullPayload || 'glassType' in fullPayload || 'compatibleModels' in fullPayload;
        if (hasExtendedGlassFields && (code.includes('permission-denied') || code.includes('permission'))) {
          const legacyPayload = { ...fullPayload };
          delete legacyPayload.boxCode;
          delete legacyPayload.glassType;
          delete legacyPayload.compatibleModels;
          setDoc(ref, legacyPayload, { merge: true })
            .then(() => {
              if (isOnlineRef.current) untrackPendingWrite('products', docId);
            })
            .catch((retryErr) => handleFirestoreError(retryErr, opType, `products/${docId}`));
        } else {
          handleFirestoreError(err, opType, `products/${docId}`);
        }
      });
  };

  const addProduct = (product: Omit<Product, 'id' | 'lastUpdated'>): Product => {
    const trimmedName = product.name.trim().toLowerCase();
    const trimmedSku = product.sku ? product.sku.trim().toLowerCase() : '';
    const cat = (product.categoryKey || 'other').toLowerCase();

    const existingIndex = products.findIndex((p) => {
      const matchName = p.name.trim().toLowerCase() === trimmedName && (p.categoryKey || 'other').toLowerCase() === cat;
      const matchSku = trimmedSku !== '' && !trimmedSku.startsWith('sku-') && p.sku && p.sku.trim().toLowerCase() === trimmedSku;
      return matchName || matchSku;
    });

    if (existingIndex !== -1) {
      const existing = products[existingIndex];
      const addedQty = product.quantity || 0;
      const updatedQuantity = existing.quantity + addedQty;
      const updatedCost = product.purchaseCost || existing.purchaseCost;
      const updatedRecPrice = product.recommendedSellPrice || existing.recommendedSellPrice;
      const updatedMinPrice = product.minSellPrice !== undefined ? product.minSellPrice : existing.minSellPrice;

      const mergedProduct: Product = {
        ...existing,
        name: product.name.trim(),
        categoryKey: product.categoryKey || existing.categoryKey,
        quantity: updatedQuantity,
        purchaseCost: updatedCost,
        recommendedSellPrice: updatedRecPrice,
        minSellPrice: updatedMinPrice,
        warrantyMonths: product.warrantyMonths !== undefined ? product.warrantyMonths : existing.warrantyMonths,
        isFolder: product.isFolder !== undefined ? product.isFolder : existing.isFolder,
        brand: product.brand || existing.brand,
        primaryModel: product.primaryModel || existing.primaryModel,
        compatibility: product.compatibility || existing.compatibility,
        variants: product.variants || existing.variants,
        boxCode: product.boxCode !== undefined ? product.boxCode : existing.boxCode,
        glassType: product.glassType !== undefined ? product.glassType : existing.glassType,
        compatibleModels: product.compatibleModels !== undefined ? product.compatibleModels : existing.compatibleModels,
        lastUpdated: new Date().toISOString()
      };

      const nextMergedProducts = productsRef.current.map((p) =>
        p.id === existing.id ? mergedProduct : p
      );
      productsRef.current = nextMergedProducts;
      mirrorLocalState('accessories_products', nextMergedProducts);
      setProducts(nextMergedProducts);
      scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);

      // Save to SQLite immediately
      DbRepository.saveProduct(mergedProduct).catch(console.error);

      if (addedQty > 0) {
        const actorEmail = getActorEmail();
        const newTx: Transaction = {
          id: `tx_${Math.random().toString(36).substring(2, 9)}`,
          type: 'procurement',
          productId: existing.id,
          productName: mergedProduct.name,
          categoryKey: mergedProduct.categoryKey,
          quantity: addedQty,
          unitPrice: updatedCost,
          date: new Date().toISOString(),
          notes: `Restock / merged stock addition for ${mergedProduct.name}`,
          shopId: SHARED_SHOP_ID,
          createdBy: actorEmail
        };
        setTransactions((prev) => {
          const next = [newTx, ...prev];
          mirrorLocalState('accessories_transactions', next);
          return next;
        });
        DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
        syncToFirestore('transactions', newTx.id, newTx, OperationType.CREATE);
      }

      writeProductToFirestore({ ...mergedProduct, id: existing.id }, OperationType.UPDATE);

      refreshDbStats();
      return mergedProduct;
    }

    const actorEmail = getActorEmail();
    const newProduct: Product = {
      ...product,
      id: `prod_${Math.random().toString(36).substring(2, 9)}`,
      lastUpdated: new Date().toISOString(),
      shopId: SHARED_SHOP_ID,
      createdBy: actorEmail
    };

    const nextCreatedProducts = [newProduct, ...productsRef.current];
    productsRef.current = nextCreatedProducts;
    mirrorLocalState('accessories_products', nextCreatedProducts);
    setProducts(nextCreatedProducts);
    scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);
    DbRepository.saveProduct(newProduct).catch(console.error);

    if (product.quantity > 0) {
      const newTx: Transaction = {
        id: `tx_${Math.random().toString(36).substring(2, 9)}`,
        type: 'procurement',
        productId: newProduct.id,
        productName: newProduct.name,
        categoryKey: newProduct.categoryKey,
        quantity: product.quantity,
        unitPrice: product.purchaseCost,
        date: new Date().toISOString(),
        notes: `Initial stock procurement for ${newProduct.name}`,
        shopId: SHARED_SHOP_ID,
        createdBy: actorEmail
      };
      setTransactions((prev) => {
        const next = [newTx, ...prev];
        mirrorLocalState('accessories_transactions', next);
        return next;
      });
      DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
      syncToFirestore('transactions', newTx.id, newTx, OperationType.CREATE);
    }

    writeProductToFirestore(newProduct, OperationType.CREATE);

    refreshDbStats();
    return newProduct;
  };

  const updateProduct = (id: string, updatedFields: Partial<Product>) => {
    if (!id) return;
    const existing = products.find((p) => p.id === id);
    if (!existing) return;

    const finalProduct: Product = {
      ...existing,
      ...updatedFields,
      id,
      name: (updatedFields.name !== undefined ? updatedFields.name : existing.name).trim().slice(0, 200) || existing.name,
      sku: (updatedFields.sku !== undefined ? updatedFields.sku : existing.sku).trim().slice(0, 80),
      lastUpdated: new Date().toISOString()
    };

    if (updatedFields.isFolder === false) {
      finalProduct.brand = undefined;
      finalProduct.primaryModel = undefined;
      finalProduct.variants = undefined;
      if (updatedFields.compatibility === undefined) {
        finalProduct.compatibility = undefined;
      }
    }

    const nextUpdatedProducts = productsRef.current.map((p) =>
      p.id === id ? finalProduct : p
    );
    productsRef.current = nextUpdatedProducts;
    mirrorLocalState('accessories_products', nextUpdatedProducts);
    setProducts(nextUpdatedProducts);
    scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);

    // Use UPSERT (saveProduct) so SQLite updates even if row wasn't previously persisted
    DbRepository.saveProduct(finalProduct).catch(console.error);
    writeProductToFirestore(finalProduct, OperationType.UPDATE);

    if (updatedFields.quantity !== undefined && updatedFields.quantity > existing.quantity) {
      const addedQty = updatedFields.quantity - existing.quantity;
      const newTx: Transaction = {
        id: `tx_${Math.random().toString(36).substring(2, 9)}`,
        type: 'procurement',
        productId: id,
        productName: finalProduct.name,
        categoryKey: finalProduct.categoryKey,
        quantity: addedQty,
        unitPrice: finalProduct.purchaseCost,
        date: new Date().toISOString(),
        notes: `Manual stock level adjustment / procurement`,
        shopId: SHARED_SHOP_ID,
        createdBy: getActorEmail()
      };
      setTransactions((t) => {
        const next = [newTx, ...t];
        mirrorLocalState('accessories_transactions', next);
        return next;
      });
      DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
      syncToFirestore('transactions', newTx.id, newTx, OperationType.CREATE);
    }

    refreshDbStats();
  };

  const deleteProduct = (id: string) => {
    if (isStaffRestricted || !id) return;
    const prodToDelete = productsRef.current.find((p) => p.id === id) || null;
    if (!prodToDelete && deletedProductIdsRef.current.has(id)) return;
    const relatedTxs = transactionsRef.current.filter((t) => t.productId === id);
    const relatedTxIds = relatedTxs.map((t) => t.id);

    stagingDeletedProductIdsRef.current.add(id);
    relatedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.add(txId));

    const nextAfterDelete = productsRef.current.filter((p) => p.id !== id);
    productsRef.current = nextAfterDelete;
    mirrorLocalState('accessories_products', nextAfterDelete);
    setProducts(nextAfterDelete);

    const nextTxs = transactionsRef.current.filter((t) => t.productId !== id);
    transactionsRef.current = nextTxs;
    mirrorLocalState('accessories_transactions', nextTxs);
    setTransactions(nextTxs);

    scheduleUndoableDelete({
      message: `Deleted product ${prodToDelete?.name || ''}`.trim(),
      undo: () => {
        stagingDeletedProductIdsRef.current.delete(id);
        relatedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.delete(txId));

        if (prodToDelete && !productsRef.current.some((p) => p.id === prodToDelete.id)) {
          const restoredProds = [prodToDelete, ...productsRef.current];
          productsRef.current = restoredProds;
          mirrorLocalState('accessories_products', restoredProds);
          setProducts(restoredProds);
        }

        if (relatedTxs.length > 0) {
          const existingTxIds = new Set(transactionsRef.current.map((t) => t.id));
          const toRestoreTxs = relatedTxs.filter((t) => !existingTxIds.has(t.id));
          if (toRestoreTxs.length > 0) {
            const restoredTxs = [...toRestoreTxs, ...transactionsRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            transactionsRef.current = restoredTxs;
            mirrorLocalState('accessories_transactions', restoredTxs);
            setTransactions(restoredTxs);
          }
        }
      },
      commit: () => {
        stagingDeletedProductIdsRef.current.delete(id);
        relatedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.delete(txId));

        if (prodToDelete) {
          archiveToRecycleBin({
            collection: 'products',
            id: prodToDelete.id,
            label: prodToDelete.name || 'Stock Item',
            subLabel: `Qty ${prodToDelete.quantity} • ₹${prodToDelete.recommendedSellPrice}`,
            data: prodToDelete,
            relatedTransactions: relatedTxs
          });
        }

        markDeletedIds(
          deletedProductIdsRef,
          'ap_deleted_product_ids',
          [id],
          confirmedCloudProductIdsRef,
          'ap_confirmed_cloud_product_ids'
        );
        markDeletedIds(
          deletedTxIdsRef,
          'ap_deleted_tx_ids',
          relatedTxIds,
          confirmedCloudTxIdsRef,
          'ap_confirmed_cloud_tx_ids'
        );

        DbRepository.deleteProduct(id).catch(console.error);
        removeFromFirestore('products', id);
        batchRemoveFromFirestore('transactions', relatedTxIds, `transactions/product_${id}`);
        triggerOrQueueSheetBackup('inventory');
        refreshDbStats();
      }
    });
  };

  const upsertProductsFromSheet = async (
    importedList: ImportedSheetProduct[]
  ): Promise<{ createdCount: number; updatedCount: number; totalProcessed: number }> => {
    if (isStaffRestricted || !Array.isArray(importedList) || importedList.length === 0) {
      return { createdCount: 0, updatedCount: 0, totalProcessed: 0 };
    }

    const nowIso = new Date().toISOString();
    const actorEmail = getActorEmail();
    const currentList: Product[] = [...productsRef.current];
    const indexById = new Map<string, number>();
    const indexByCatName = new Map<string, number>();

    currentList.forEach((p, idx) => {
      if (p.id) indexById.set(p.id, idx);
      const catKey = (p.categoryKey || '').trim().toLowerCase();
      const normName = (p.name || '').trim().toLowerCase();
      if (catKey && normName) {
        indexByCatName.set(`${catKey}::${normName}`, idx);
      }
    });

    const touchedProducts: Product[] = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (const item of importedList) {
      const cleanName = (item.name || '').trim();
      const cleanCategoryKey = (item.categoryKey || '').trim() || 'other';
      if (!cleanName) continue;

      const rawId = (item.id || '').trim();
      const validId = /^[a-zA-Z0-9_-]{3,100}$/.test(rawId) ? rawId : '';
      const compositeKey = `${cleanCategoryKey.toLowerCase()}::${cleanName.toLowerCase()}`;

      let matchIdx: number | undefined = validId ? indexById.get(validId) : undefined;
      if (matchIdx === undefined) {
        matchIdx = indexByCatName.get(compositeKey);
      }

      const incomingVariants =
        item.isFolder && Array.isArray(item.variants) && item.variants.length > 0
          ? item.variants.map((v) => ({
              quality: (v.quality || 'Standard').trim() || 'Standard',
              color: (v.color || '').trim(),
              costPrice: Math.max(0, Number(v.costPrice) || 0),
              sellingPrice: Math.max(0, Number(v.sellingPrice) || 0),
              stock: Math.max(0, Math.round(Number(v.stock) || 0))
            }))
          : undefined;

      const computedQty = incomingVariants
        ? incomingVariants.reduce((sum, v) => sum + v.stock, 0)
        : Math.max(0, Math.round(Number(item.quantity) || 0));

      const computedCost = incomingVariants
        ? (incomingVariants.find((v) => v.costPrice > 0)?.costPrice ?? Math.max(0, Number(item.purchaseCost) || 0))
        : Math.max(0, Number(item.purchaseCost) || 0);

      const computedSell = incomingVariants
        ? (incomingVariants.find((v) => v.sellingPrice > 0)?.sellingPrice ?? Math.max(0, Number(item.recommendedSellPrice) || 0))
        : Math.max(0, Number(item.recommendedSellPrice) || 0);

      if (matchIdx !== undefined && currentList[matchIdx]) {
        const existing = currentList[matchIdx];
        const merged: Product = {
          ...existing,
          name: cleanName,
          categoryKey: cleanCategoryKey,
          subTag: item.subTag !== undefined ? (item.subTag || undefined) : existing.subTag,
          purchaseCost: computedCost,
          recommendedSellPrice: computedSell,
          minSellPrice: existing.minSellPrice ?? computedSell,
          quantity: computedQty,
          variants: incomingVariants ?? existing.variants,
          lastUpdated: nowIso,
          shopId: SHARED_SHOP_ID,
          createdBy: existing.createdBy || actorEmail
        };
        currentList[matchIdx] = merged;
        touchedProducts.push(merged);
        updatedCount += 1;
      } else {
        const newId = validId || `prod_${Math.random().toString(36).substring(2, 9)}${Date.now().toString(36).slice(-3)}`;
        const skuPrefix = cleanCategoryKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'ITEM';
        const generatedSku = `SKU-${skuPrefix}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

        const created: Product = {
          id: newId,
          sku: generatedSku,
          name: cleanName,
          categoryKey: cleanCategoryKey,
          subTag: item.subTag ? item.subTag.trim() : undefined,
          purchaseCost: computedCost,
          minSellPrice: computedSell,
          recommendedSellPrice: computedSell,
          quantity: computedQty,
          variants: incomingVariants,
          lastUpdated: nowIso,
          shopId: SHARED_SHOP_ID,
          createdBy: actorEmail
        };
        currentList.unshift(created);
        // Re-index since unshift shifted positions
        indexById.clear();
        indexByCatName.clear();
        currentList.forEach((p, idx) => {
          if (p.id) indexById.set(p.id, idx);
          const ck = (p.categoryKey || '').trim().toLowerCase();
          const nm = (p.name || '').trim().toLowerCase();
          if (ck && nm) indexByCatName.set(`${ck}::${nm}`, idx);
        });
        touchedProducts.push(created);
        createdCount += 1;
      }
    }

    if (touchedProducts.length === 0) {
      return { createdCount: 0, updatedCount: 0, totalProcessed: 0 };
    }

    productsRef.current = currentList;
    mirrorLocalState('accessories_products', currentList);
    setProducts(currentList);

    for (const prod of touchedProducts) {
      DbRepository.saveProduct(prod).catch(console.error);
    }

    const cloudUser = getActiveCloudUser();
    if (cloudUser && db) {
      try {
        const CHUNK_SIZE = 450;
        for (let i = 0; i < touchedProducts.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          touchedProducts.slice(i, i + CHUNK_SIZE).forEach((prod) => {
            const docId = prod.id.startsWith(`${SHARED_SHOP_ID}_`) ? prod.id : `${SHARED_SHOP_ID}_${prod.id}`;
            const payload = sanitizeProductForCloud(prod, cloudUser.uid);
            batch.set(doc(db, 'products', docId), payload, { merge: true });
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'products/sheet_import_batch');
      }
    }

    refreshDbStats();
    return {
      createdCount,
      updatedCount,
      totalProcessed: touchedProducts.length
    };
  };

  // =========================================================================
  // ACTIONS: CATEGORIES
  // =========================================================================

  // Safe Non-Destructive 9-Category Migration (Cable -> Charger & Cables [Data Cable], duplicate Software -> Software & FRP)
  const categoryMigrationDoneRef = useRef(false);
  useEffect(() => {
    if (!isDbInitialized || categoryMigrationDoneRef.current) return;

    const needsProductMigration = products.some((p) => {
      const ck = (p.categoryKey || '').toLowerCase();
      return (
        ck === 'cable' ||
        ck === 'software' ||
        ck === 'frp' ||
        ck.startsWith('custom_software')
      );
    });

    const needsCategoryMigration =
      categories.some((c) => isDeprecatedLegacyCategory(c)) ||
      categories.some((c) => {
        const r = LEGACY_CATEGORY_NAME_MAP[c.key];
        return r && c.name.trim().toLowerCase() === r.oldName;
      }) ||
      !categories.some((c) => c.key === 'battery') ||
      !categories.some((c) => c.key === 'software_frp') ||
      categories.some((c) => {
        const def = DEFAULT_CATEGORIES.find((d) => d.key === c.key);
        return def && (def.subTags?.length || 0) > 0 && c.subTags === undefined;
      });

    if (!needsProductMigration && !needsCategoryMigration) {
      categoryMigrationDoneRef.current = true;
      return;
    }

    categoryMigrationDoneRef.current = true;
    const nowIso = new Date().toISOString();
    const migratedProducts: Product[] = [];

    if (needsProductMigration) {
      products.forEach((p) => {
        const ck = (p.categoryKey || '').toLowerCase();
        if (ck === 'cable') {
          migratedProducts.push({
            ...p,
            categoryKey: 'charger',
            subTag: p.subTag?.trim() ? p.subTag : 'Data Cable',
            lastUpdated: nowIso
          });
        } else if (ck === 'software' || ck === 'frp' || ck.startsWith('custom_software')) {
          migratedProducts.push({
            ...p,
            categoryKey: 'software_frp',
            lastUpdated: nowIso
          });
        }
      });

      const migratedById = new Map(migratedProducts.map((mp) => [mp.id, mp]));
      setProducts((prev) => {
        const next = prev.map((p) => migratedById.get(p.id) || p);
        mirrorLocalState('accessories_products', next);
        return next;
      });

      migratedProducts.forEach((mp) => {
        DbRepository.saveProduct(mp).catch(console.error);
        if (!isStaffRestricted) {
          writeProductToFirestore(mp, OperationType.UPDATE);
        }
      });
    }

    const removedLegacyKeys = categories
      .filter((c) => isDeprecatedLegacyCategory(c))
      .map((c) => c.key);

    const normalizedCategories = ensureDefaultCategories(categories, true);
    setCategories((prev) =>
      areCategoryListsEqual(prev, normalizedCategories) ? prev : normalizedCategories
    );
    mirrorLocalState('accessories_categories', normalizedCategories);

    normalizedCategories.forEach((cat) => {
      DbRepository.saveCategory(cat).catch(console.error);
      if (!isStaffRestricted) {
        const cloudUser = getActiveCloudUser();
        if (cloudUser && db) {
          syncToFirestore(
            'categories',
            cat.key,
            sanitizeCategoryForCloud(cat, cloudUser.uid),
            OperationType.UPDATE
          );
        }
      }
    });

    removedLegacyKeys.forEach((oldKey) => {
      DbRepository.deleteCategory(oldKey, oldKey === 'cable' ? 'charger' : 'software_frp').catch(console.error);
      if (!isStaffRestricted) {
        removeFromFirestore('categories', oldKey);
      }
    });
  }, [isDbInitialized, products, categories, isStaffRestricted]);

  const addNewCategory = async (
    name: string,
    icon: string,
    gradientFrom: string,
    gradientTo: string,
    onCloudError?: (errorMessage: string) => void,
    options?: { subTags?: string[]; isServiceOnly?: boolean }
  ): Promise<{ category: Category; cloudSynced: boolean; queuedOffline: boolean; cloudError?: string } | null> => {
    const trimmed = name.trim().slice(0, 100);
    if (!trimmed) return null;

    const baseSlug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40);
    let key = baseSlug || `cat_${Math.random().toString(36).substring(2, 6)}`;
    if (categories.some((c) => c.key === key)) {
      const randHash = Math.random().toString(36).substring(2, 6);
      key = `${key.slice(0, 35)}_${randHash}`;
    }

    const cloudUser = getActiveCloudUser();
    const maxSort = categories.reduce((m, c) => Math.max(m, typeof c.sortOrder === 'number' ? c.sortOrder : 10), 10);
    const newCat: Category = {
      key,
      name: trimmed,
      icon: (icon || 'Layers').slice(0, 60),
      gradientFrom: (gradientFrom || '#5B8DEF').slice(0, 32),
      gradientTo: (gradientTo || '#2DD4BF').slice(0, 32),
      subTags: Array.isArray(options?.subTags)
        ? options!.subTags.map((t) => t.trim()).filter(Boolean).slice(0, 40)
        : [],
      isServiceOnly: Boolean(options?.isServiceOnly),
      sortOrder: maxSort + 1,
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail(),
      ...(cloudUser ? { userId: cloudUser.uid } : {})
    };

    try {
      const rawDel = window.localStorage.getItem('ap_deleted_category_keys');
      if (rawDel) {
        const parsed: string[] = JSON.parse(rawDel);
        if (Array.isArray(parsed) && parsed.includes(key)) {
          window.localStorage.setItem('ap_deleted_category_keys', JSON.stringify(parsed.filter((k) => k !== key)));
        }
      }
    } catch {}

    setCategories((prev) => {
      const next = [...prev, newCat];
      mirrorLocalState('accessories_categories', next);
      return next;
    });

    try {
      await DbRepository.saveCategory(newCat);
    } catch (localErr) {
      console.error('Failed to persist category locally in SQLite:', localErr);
    }

    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    let cloudSynced = false;
    let queuedOffline = false;
    let cloudError: string | undefined;

    if (cloudUser && db) {
      const payload = sanitizeCategoryForCloud(newCat, cloudUser.uid);
      syncedCategoryKeysRef.current.add(`${SHARED_SHOP_ID}:${newCat.key}`);

      const writePromise = syncToFirestore('categories', newCat.key, payload, OperationType.CREATE, (err) => {
        syncedCategoryKeysRef.current.delete(`${SHARED_SHOP_ID}:${newCat.key}`);
        const errMsg = err?.message || err?.code || 'Unable to save category to Firestore.';
        onCloudError?.(errMsg);
      });

      if (writePromise) {
        if (isCurrentlyOffline) {
          queuedOffline = true;
          cloudSynced = true;
        } else {
          const outcome = await Promise.race([
            writePromise.then(() => ({ status: 'synced' as const })).catch((err: any) => ({
              status: 'error' as const,
              message: err?.message || err?.code || 'Unable to save category to Firestore.'
            })),
            new Promise<{ status: 'queued' }>((resolve) => setTimeout(() => resolve({ status: 'queued' }), 1200))
          ]);
          if (outcome.status === 'synced') {
            cloudSynced = true;
          } else if (outcome.status === 'queued') {
            cloudSynced = true;
            queuedOffline = true;
          } else {
            cloudError = outcome.message;
          }
        }
      }
    }

    refreshDbStats();
    return { category: newCat, cloudSynced, queuedOffline, cloudError };
  };

  const updateCategory = async (
    key: string,
    updatedFields: Partial<Category>,
    onCloudError?: (errorMessage: string) => void
  ): Promise<{ cloudSynced: boolean; queuedOffline: boolean; cloudError?: string }> => {
    const cloudUser = getActiveCloudUser();
    const existing = categories.find((c) => c.key === key);
    const finalCat: Category | null = existing
      ? {
          ...existing,
          ...updatedFields,
          key,
          name: (updatedFields.name !== undefined ? updatedFields.name : existing.name).trim().slice(0, 100),
          icon: (updatedFields.icon !== undefined ? updatedFields.icon : existing.icon).slice(0, 60),
          gradientFrom: (updatedFields.gradientFrom !== undefined ? updatedFields.gradientFrom : existing.gradientFrom).slice(0, 32),
          gradientTo: (updatedFields.gradientTo !== undefined ? updatedFields.gradientTo : existing.gradientTo).slice(0, 32),
          subTags:
            updatedFields.subTags !== undefined
              ? updatedFields.subTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 40)
              : existing.subTags || [],
          isServiceOnly:
            updatedFields.isServiceOnly !== undefined
              ? Boolean(updatedFields.isServiceOnly)
              : Boolean(existing.isServiceOnly)
        }
      : null;

    setCategories((prev) => {
      const next = prev.map((c) => (c.key === key && finalCat ? finalCat : c));
      mirrorLocalState('accessories_categories', next);
      return next;
    });

    try {
      await DbRepository.updateCategory(key, finalCat || updatedFields);
    } catch (localErr) {
      console.error('Failed to update category locally in SQLite:', localErr);
    }

    const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    let cloudSynced = false;
    let queuedOffline = false;
    let cloudError: string | undefined;

    if (cloudUser && db && finalCat) {
      const payload = sanitizeCategoryForCloud(finalCat, cloudUser.uid);
      const writePromise = syncToFirestore('categories', key, payload, OperationType.UPDATE, (err) => {
        const errMsg = err?.message || err?.code || 'Unable to update category in Firestore.';
        onCloudError?.(errMsg);
      });

      if (writePromise) {
        if (isCurrentlyOffline) {
          queuedOffline = true;
          cloudSynced = true;
        } else {
          const outcome = await Promise.race([
            writePromise.then(() => ({ status: 'synced' as const })).catch((err: any) => ({
              status: 'error' as const,
              message: err?.message || err?.code || 'Unable to update category in Firestore.'
            })),
            new Promise<{ status: 'queued' }>((resolve) => setTimeout(() => resolve({ status: 'queued' }), 1200))
          ]);
          if (outcome.status === 'synced') {
            cloudSynced = true;
          } else if (outcome.status === 'queued') {
            cloudSynced = true;
            queuedOffline = true;
          } else {
            cloudError = outcome.message;
          }
        }
      }
    }

    return { cloudSynced, queuedOffline, cloudError };
  };

  const deleteCategory = (key: string, moveTargetKey: string = 'other') => {
    if (isStaffRestricted) return;
    const safeTarget =
      moveTargetKey && moveTargetKey !== key && categories.some((c) => c.key === moveTargetKey)
        ? moveTargetKey
        : categories.find((c) => c.key !== key)?.key || 'other';

    try {
      const rawDel = window.localStorage.getItem('ap_deleted_category_keys');
      const parsed: string[] = rawDel ? JSON.parse(rawDel) : [];
      if (!parsed.includes(key)) {
        window.localStorage.setItem('ap_deleted_category_keys', JSON.stringify([...parsed, key]));
      }
    } catch {}

    const nowIso = new Date().toISOString();
    const affectedProducts = products
      .filter((p) => p.categoryKey === key)
      .map((p) => ({ ...p, categoryKey: safeTarget, lastUpdated: nowIso }));

    setCategories((prev) => {
      const next = prev.filter((c) => c.key !== key);
      mirrorLocalState('accessories_categories', next);
      return next;
    });
    if (affectedProducts.length > 0) {
      setProducts((prevProducts) => {
        const next = prevProducts.map((p) =>
          p.categoryKey === key ? { ...p, categoryKey: safeTarget, lastUpdated: nowIso } : p
        );
        mirrorLocalState('accessories_products', next);
        return next;
      });
    }

    DbRepository.deleteCategory(key, safeTarget).catch(console.error);

    syncedCategoryKeysRef.current.delete(`${SHARED_SHOP_ID}:${key}`);
    removeFromFirestore('categories', key);
    affectedProducts.forEach((p) => writeProductToFirestore(p, OperationType.UPDATE));
  };

  // =========================================================================
  // ACTIONS: CATEGORY SUB-TAGS / TYPES (OWNER ONLY — AUTO-UPDATES PRODUCTS)
  // =========================================================================

  const addCategorySubTag = async (categoryKey: string, rawTag: string): Promise<boolean> => {
    if (isStaffRestricted) return false;
    const cleanTag = rawTag.trim().slice(0, 80);
    if (!cleanTag) return false;
    const cat = categories.find((c) => c.key === categoryKey);
    if (!cat) return false;
    const existingTags = Array.isArray(cat.subTags) ? cat.subTags : [];
    if (existingTags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())) {
      return false;
    }
    const nextTags = [...existingTags, cleanTag].slice(0, 40);
    await updateCategory(categoryKey, { subTags: nextTags });
    return true;
  };

  const renameCategorySubTag = async (
    categoryKey: string,
    oldTag: string,
    rawNewTag: string
  ): Promise<number> => {
    if (isStaffRestricted) return 0;
    const cleanNew = rawNewTag.trim().slice(0, 80);
    if (!cleanNew || oldTag === cleanNew) return 0;
    const cat = categories.find((c) => c.key === categoryKey);
    if (!cat) return 0;

    const existingTags = Array.isArray(cat.subTags) ? cat.subTags : [];
    const dedupedNextTags: string[] = [];
    existingTags.forEach((t) => {
      const candidate = t === oldTag ? cleanNew : t;
      if (!dedupedNextTags.some((x) => x.toLowerCase() === candidate.toLowerCase())) {
        dedupedNextTags.push(candidate);
      }
    });
    if (!dedupedNextTags.some((x) => x.toLowerCase() === cleanNew.toLowerCase())) {
      dedupedNextTags.push(cleanNew);
    }

    await updateCategory(categoryKey, { subTags: dedupedNextTags.slice(0, 40) });

    const nowIso = new Date().toISOString();
    const updatedProducts: Product[] = products
      .filter((p) => p.categoryKey === categoryKey && (p.subTag || '').toLowerCase() === oldTag.toLowerCase())
      .map((p) => ({ ...p, subTag: cleanNew, lastUpdated: nowIso }));

    if (updatedProducts.length > 0) {
      const updatedMap = new Map(updatedProducts.map((u) => [u.id, u]));
      setProducts((prev) => {
        const next = prev.map((p) => updatedMap.get(p.id) || p);
        mirrorLocalState('accessories_products', next);
        return next;
      });
      updatedProducts.forEach((up) => {
        DbRepository.updateProductFields(up.id, { subTag: cleanNew }).catch(console.error);
        writeProductToFirestore(up, OperationType.UPDATE);
      });
    }

    return updatedProducts.length;
  };

  const deleteCategorySubTag = async (categoryKey: string, tagToRemove: string): Promise<number> => {
    if (isStaffRestricted) return 0;
    const cat = categories.find((c) => c.key === categoryKey);
    if (!cat) return 0;

    const nextTags = (cat.subTags || []).filter(
      (t) => t.toLowerCase() !== tagToRemove.toLowerCase()
    );
    await updateCategory(categoryKey, { subTags: nextTags });

    const nowIso = new Date().toISOString();
    const clearedProducts: Product[] = products
      .filter((p) => p.categoryKey === categoryKey && (p.subTag || '').toLowerCase() === tagToRemove.toLowerCase())
      .map((p) => ({ ...p, subTag: '', lastUpdated: nowIso }));

    if (clearedProducts.length > 0) {
      const clearedMap = new Map(clearedProducts.map((c) => [c.id, c]));
      setProducts((prev) => {
        const next = prev.map((p) => clearedMap.get(p.id) || p);
        mirrorLocalState('accessories_products', next);
        return next;
      });
      clearedProducts.forEach((cp) => {
        DbRepository.updateProductFields(cp.id, { subTag: '' }).catch(console.error);
        writeProductToFirestore(cp, OperationType.UPDATE);
      });
    }

    return clearedProducts.length;
  };

  // =========================================================================
  // ACTIONS: TRANSACTIONS & POS ATOMIC WRITES
  // =========================================================================

  const addTransaction = (
    tx: Omit<Transaction, 'id'> & {
      date?: string;
      skipProductQuantityUpdate?: boolean;
      folderVariantIndex?: number;
      folderBrandName?: string;
    }
  ) => {
    const { skipProductQuantityUpdate, folderVariantIndex, folderBrandName, ...txData } = tx;
    const newTx: Transaction = {
      ...txData,
      id: `tx_${Math.random().toString(36).substring(2, 9)}`,
      date: txData.date || new Date().toISOString(),
      shopId: SHARED_SHOP_ID,
      createdBy: txData.createdBy || getActorEmail()
    } as Transaction;

    setTransactions((prev) => {
      const next = [newTx, ...prev];
      mirrorLocalState('accessories_transactions', next);
      return next;
    });

    // Compute updated product synchronously via productsRef so sequential multi-brand
    // checkouts for the same Folder model in one bill never overwrite each other
    let updatedProductForCloud: Product | null = null;
    let updatedFolderVariantsInSqlite = false;
    if (!skipProductQuantityUpdate) {
      const existingProd = productsRef.current.find((p) => p.id === tx.productId);
      if (existingProd) {
        let newQty = existingProd.quantity;
        let newDefectiveQty = existingProd.defectiveQuantity || 0;
        let nextVariants = existingProd.variants;

        const hasFolderBrandTarget =
          tx.type === 'sale' &&
          (existingProd.isFolder || existingProd.categoryKey === 'folder') &&
          Array.isArray(existingProd.variants) &&
          existingProd.variants.length > 0 &&
          (typeof folderVariantIndex === 'number' || Boolean(folderBrandName));

        if (hasFolderBrandTarget && existingProd.variants) {
          let targetIdx =
            typeof folderVariantIndex === 'number' &&
            folderVariantIndex >= 0 &&
            folderVariantIndex < existingProd.variants.length
              ? folderVariantIndex
              : -1;
          if (targetIdx === -1 && folderBrandName) {
            const normTarget = folderBrandName.trim().toLowerCase();
            targetIdx = existingProd.variants.findIndex(
              (v) => (v.quality || '').trim().toLowerCase() === normTarget
            );
          }
          if (targetIdx !== -1) {
            nextVariants = existingProd.variants.map((v, idx) =>
              idx === targetIdx
                ? { ...v, stock: Math.max(0, (Number(v.stock) || 0) - tx.quantity) }
                : v
            );
            newQty = nextVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
            updatedFolderVariantsInSqlite = true;
          } else {
            newQty = Math.max(0, existingProd.quantity - tx.quantity);
          }
        } else if (tx.type === 'sale') {
          newQty = Math.max(0, existingProd.quantity - tx.quantity);
        } else if (tx.type === 'warranty_claim') {
          newQty = Math.max(0, existingProd.quantity - tx.quantity);
          newDefectiveQty = (existingProd.defectiveQuantity || 0) + tx.quantity;
        } else {
          newQty = existingProd.quantity + tx.quantity;
        }

        updatedProductForCloud = {
          ...existingProd,
          quantity: newQty,
          defectiveQuantity: newDefectiveQty,
          variants: nextVariants,
          lastUpdated: new Date().toISOString()
        };

        // Keep ref synchronously up to date for multi-item bills in a single loop
        productsRef.current = productsRef.current.map((p) =>
          p.id === tx.productId ? updatedProductForCloud! : p
        );
      }

      if (updatedProductForCloud) {
        const finalProd = updatedProductForCloud;
        setProducts((prevProducts) => {
          const next = prevProducts.map((p) => (p.id === tx.productId ? finalProd : p));
          mirrorLocalState('accessories_products', next);
          return next;
        });
      }
    }

    // Atomic write to SQLite
    if (newTx.type === 'sale' || newTx.type === 'warranty_claim') {
      DbRepository.recordSaleTransaction(
        newTx,
        undefined,
        !skipProductQuantityUpdate && !updatedFolderVariantsInSqlite
      ).catch(console.error);
      if (updatedFolderVariantsInSqlite && updatedProductForCloud) {
        DbRepository.saveProduct(updatedProductForCloud).catch(console.error);
      }
    } else {
      DbRepository.recordProcurementTransaction(newTx, !skipProductQuantityUpdate).catch(console.error);
    }

    syncToFirestore('transactions', newTx.id, newTx, OperationType.CREATE);
    if (!skipProductQuantityUpdate && updatedProductForCloud) {
      writeProductToFirestore(updatedProductForCloud, OperationType.UPDATE);
      scheduleInventorySheetBackup(productsRef.current, categoriesRef.current);
    }

    refreshDbStats();
    return newTx;
  };

  const deleteTransaction = (id: string) => {
    if (isStaffRestricted || !id) return;
    const txToDelete = transactionsRef.current.find((t) => t.id === id);
    if (!txToDelete && deletedTxIdsRef.current.has(id)) return;

    const linkedFrpId =
      txToDelete?.frpRecordId || (id.startsWith('tx_frp_') ? id.slice('tx_frp_'.length) : '');
    const linkedFrpRecord = linkedFrpId
      ? frpRecordsRef.current.find((r) => r.id === linkedFrpId) || null
      : null;

    const previousProduct = txToDelete
      ? productsRef.current.find((p) => p.id === txToDelete.productId) || null
      : null;
    let revertedProductForCloud: Product | null = null;
    if (txToDelete && previousProduct) {
      let newQty = previousProduct.quantity;
      let newDefectiveQty = previousProduct.defectiveQuantity || 0;
      if (txToDelete.type === 'sale' || txToDelete.type === 'warranty_claim') {
        newQty = previousProduct.quantity + txToDelete.quantity;
        if (txToDelete.type === 'warranty_claim') {
          newDefectiveQty = Math.max(0, (previousProduct.defectiveQuantity || 0) - txToDelete.quantity);
        }
      } else if (txToDelete.type === 'procurement') {
        newQty = Math.max(0, previousProduct.quantity - txToDelete.quantity);
      }
      revertedProductForCloud = {
        ...previousProduct,
        quantity: newQty,
        defectiveQuantity: newDefectiveQty,
        lastUpdated: new Date().toISOString()
      };
    }

    const linkedKhataEntries = khataEntriesRef.current.filter(
      (e) => e.referenceTxId === id || (linkedFrpId && e.referenceTxId === linkedFrpId)
    );
    const linkedKhataIds = linkedKhataEntries.map((e) => e.id);
    const affectedPartyIds = new Set(linkedKhataEntries.map((e) => e.partyId));
    const previousPartiesById = new Map<string, KhataParty>();
    khataPartiesRef.current.forEach((p) => {
      if (affectedPartyIds.has(p.id)) {
        previousPartiesById.set(p.id, p);
      }
    });

    // Stage suppression flags so onSnapshot doesn't resurrect during 5s undo window
    stagingDeletedTxIdsRef.current.add(id);
    if (linkedFrpId) stagingDeletedFrpIdsRef.current.add(linkedFrpId);
    linkedKhataIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.add(eid));

    // Apply optimistic UI update immediately
    if (revertedProductForCloud && txToDelete) {
      const nextReverted = productsRef.current.map((p) =>
        p.id === txToDelete.productId ? revertedProductForCloud! : p
      );
      productsRef.current = nextReverted;
      mirrorLocalState('accessories_products', nextReverted);
      setProducts(nextReverted);
    }

    const nextTransactions = transactionsRef.current.filter((t) => t.id !== id);
    transactionsRef.current = nextTransactions;
    mirrorLocalState('accessories_transactions', nextTransactions);
    setTransactions(nextTransactions);

    if (linkedFrpId) {
      const nextFrps = frpRecordsRef.current.filter((r) => r.id !== linkedFrpId);
      frpRecordsRef.current = nextFrps;
      setFrpRecords(nextFrps);
    }

    let updatedPartiesForSync: KhataParty[] = [];
    if (linkedKhataEntries.length > 0) {
      const linkedEntryIdSet = new Set(linkedKhataIds);
      const nextEntries = khataEntriesRef.current.filter((e) => !linkedEntryIdSet.has(e.id));
      khataEntriesRef.current = nextEntries;
      mirrorLocalState('accessories_khata_entries', nextEntries);
      setKhataEntries(nextEntries);

      const now = new Date().toISOString();
      const nextParties = khataPartiesRef.current
        .map((p) => {
          if (affectedPartyIds.has(p.id)) {
            const up = { ...p, updatedAt: now };
            updatedPartiesForSync.push(up);
            return up;
          }
          return p;
        })
        .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
      khataPartiesRef.current = nextParties;
      mirrorLocalState('accessories_khata_parties', nextParties);
      setKhataParties(nextParties);
    }

    const label =
      txToDelete?.productName ||
      txToDelete?.customerName ||
      (linkedFrpRecord ? `${linkedFrpRecord.customerName} (${linkedFrpRecord.modelName})` : 'Transaction');

    scheduleUndoableDelete({
      message: `Deleted ${label}`,
      undo: () => {
        stagingDeletedTxIdsRef.current.delete(id);
        if (linkedFrpId) stagingDeletedFrpIdsRef.current.delete(linkedFrpId);
        linkedKhataIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.delete(eid));

        if (previousProduct) {
          const restoredProds = productsRef.current.map((p) =>
            p.id === previousProduct.id ? previousProduct : p
          );
          productsRef.current = restoredProds;
          mirrorLocalState('accessories_products', restoredProds);
          setProducts(restoredProds);
        }

        if (txToDelete && !transactionsRef.current.some((t) => t.id === txToDelete.id)) {
          const restoredTxs = [txToDelete, ...transactionsRef.current].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          transactionsRef.current = restoredTxs;
          mirrorLocalState('accessories_transactions', restoredTxs);
          setTransactions(restoredTxs);
        }

        if (linkedFrpRecord && !frpRecordsRef.current.some((r) => r.id === linkedFrpRecord.id)) {
          const restoredFrps = [linkedFrpRecord, ...frpRecordsRef.current].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          frpRecordsRef.current = restoredFrps;
          setFrpRecords(restoredFrps);
        }

        if (linkedKhataEntries.length > 0) {
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toRestore = linkedKhataEntries.filter((e) => !existingIds.has(e.id));
          if (toRestore.length > 0) {
            const restoredEntries = [...toRestore, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = restoredEntries;
            mirrorLocalState('accessories_khata_entries', restoredEntries);
            setKhataEntries(restoredEntries);
          }

          if (previousPartiesById.size > 0) {
            const restoredParties = khataPartiesRef.current
              .map((p) => previousPartiesById.get(p.id) || p)
              .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
            khataPartiesRef.current = restoredParties;
            mirrorLocalState('accessories_khata_parties', restoredParties);
            setKhataParties(restoredParties);
          }
        }
      },
      commit: () => {
        stagingDeletedTxIdsRef.current.delete(id);
        if (linkedFrpId) stagingDeletedFrpIdsRef.current.delete(linkedFrpId);
        linkedKhataIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.delete(eid));

        if (txToDelete) {
          archiveToRecycleBin({
            collection: 'transactions',
            id: txToDelete.id,
            label: txToDelete.productName || txToDelete.customerName || 'Quick Bill',
            subLabel: `₹${(Number(txToDelete.unitPrice) || 0) * (Number(txToDelete.quantity) || 1)} • ${txToDelete.paymentMode || 'Cash'}`,
            data: txToDelete,
            linkedFrpRecord: linkedFrpRecord || undefined,
            relatedKhataEntries: linkedKhataEntries.length > 0 ? linkedKhataEntries : undefined
          });
        }

        markDeletedIds(
          deletedTxIdsRef,
          'ap_deleted_tx_ids',
          [id],
          confirmedCloudTxIdsRef,
          'ap_confirmed_cloud_tx_ids'
        );

        DbRepository.deleteTransaction(id, txToDelete?.type).catch(console.error);
        removeFromFirestore('transactions', id);

        if (revertedProductForCloud) {
          DbRepository.saveProduct(revertedProductForCloud).catch(console.error);
          writeProductToFirestore(revertedProductForCloud, OperationType.UPDATE);
          triggerOrQueueSheetBackup('inventory');
        }

        if (linkedFrpId) {
          markDeletedIds(
            deletedFrpIdsRef,
            'ap_deleted_frp_ids',
            [linkedFrpId],
            confirmedCloudFrpIdsRef,
            'ap_confirmed_cloud_frp_ids'
          );
          removeFrpDriveJob(linkedFrpId).then(() => refreshFrpDriveQueueState()).catch(() => {});
          deleteFrpLocalAssets(linkedFrpId).catch(() => {});
          DbRepository.deleteFrpRecord(linkedFrpId).catch(console.error);
          removeFromFirestore('frp_records', linkedFrpId);
        }

        if (linkedKhataIds.length > 0) {
          markDeletedIds(
            deletedKhataEntryIdsRef,
            'ap_deleted_khata_entry_ids',
            linkedKhataIds,
            confirmedCloudKhataEntryIdsRef,
            'ap_confirmed_cloud_khata_entry_ids'
          );
          linkedKhataIds.forEach((entryId) => {
            DbRepository.deleteKhataEntry(entryId).catch(console.error);
          });
          batchRemoveFromFirestore('khata_entries', linkedKhataIds, `khata_entries/tx_${id}`);
          updatedPartiesForSync.forEach((up) => {
            DbRepository.saveKhataParty(up).catch(console.error);
            syncToFirestore('khata_parties', up.id, up, OperationType.UPDATE);
          });
          triggerOrQueueSheetBackup('khata');
        } else if (
          khataPartiesRef.current.length > 0 &&
          txToDelete &&
          (txToDelete.id.startsWith('tx_frp_') ||
            Boolean(txToDelete.frpRecordId) ||
            (txToDelete.paymentMode || '').toLowerCase().includes('credit') ||
            txToDelete.paymentMode === 'Pending')
        ) {
          triggerOrQueueSheetBackup('khata');
        }

        refreshDbStats();
      }
    });
  };

  const clearAllTransactions = async () => {
    if (isStaffRestricted) return;
    const existingIds = transactionsRef.current.map((t) => t.id);
    markDeletedIds(
      deletedTxIdsRef,
      'ap_deleted_tx_ids',
      existingIds,
      confirmedCloudTxIdsRef,
      'ap_confirmed_cloud_tx_ids'
    );
    transactionsRef.current = [];
    setTransactions([]);
    mirrorLocalState('accessories_transactions', []);

    try {
      await DbRepository.clearAllTransactions();
    } catch (err) {
      console.error('Failed to clear SQLite transactions:', err);
    }

    batchRemoveFromFirestore('transactions', existingIds, 'transactions/clear_all');
    refreshDbStats();
  };

  // =========================================================================
  // ACTIONS: FRP POLICE REGISTER (GOOGLE DRIVE + SHEET SYNC + OFFLINE QUEUE)
  // =========================================================================

  const refreshFrpDriveQueueState = useCallback(async () => {
    try {
      const [jobs, previews] = await Promise.all([
        getPendingFrpDriveJobs(),
        getPendingFrpPreviewMap()
      ]);
      setPendingFrpDriveCount(jobs.length);
      setPendingFrpPreviews(previews);
    } catch {
      // ignore IndexedDB read errors
    }
  }, []);

  const applyFrpDriveSyncResult = useCallback(
    (
      recordId: string,
      result: {
        fileUrl?: string;
        slipDriveUrl?: string;
        docDriveUrl?: string;
        docDriveUrls?: string[];
        sheetUrl?: string;
        fileName: string;
        mode?: 'cors' | 'no-cors';
      }
    ) => {
      if (result.sheetUrl) {
        saveCachedFrpSheetUrl(result.sheetUrl);
      }

      const currentItem = frpRecordsRef.current.find((item) => item.id === recordId);
      if (!currentItem) {
        refreshFrpDriveQueueState();
        return;
      }

      const nextSlipDriveUrl = result.slipDriveUrl || currentItem.slipDriveUrl;
      const mergedDocUrls = Array.from(
        new Set([
          ...(Array.isArray(result.docDriveUrls) ? result.docDriveUrls : []),
          ...(result.docDriveUrl ? [result.docDriveUrl] : []),
          ...(Array.isArray(currentItem.docDriveUrls) ? currentItem.docDriveUrls : [])
        ])
      )
        .filter((u) => isRemoteHttpUrl(u))
        .slice(0, 2);
      const nextDocDriveUrl = result.docDriveUrl || mergedDocUrls[0] || currentItem.docDriveUrl;
      const nextFileUrl =
        result.fileUrl || nextSlipDriveUrl || nextDocDriveUrl || currentItem.fileUrl;
      const nextSheetUrl = result.sheetUrl || currentItem.sheetUrl;
      // Never overwrite customerPhotoUrl with document proof URLs; clear temporary local base64 once synced
      const existingRemotePhoto = isRemoteHttpUrl(currentItem.customerPhotoUrl)
        ? currentItem.customerPhotoUrl
        : undefined;
      const nextPhotoUrl =
        existingRemotePhoto &&
        existingRemotePhoto !== nextSlipDriveUrl &&
        existingRemotePhoto !== nextDocDriveUrl &&
        !mergedDocUrls.includes(existingRemotePhoto)
          ? existingRemotePhoto
          : undefined;

      const updated: FrpRecord = {
        ...currentItem,
        fileUrl: nextFileUrl,
        slipDriveUrl: nextSlipDriveUrl,
        docDriveUrl: nextDocDriveUrl,
        ...(mergedDocUrls.length > 0 ? { docDriveUrls: mergedDocUrls } : {}),
        sheetUrl: nextSheetUrl,
        customerPhotoUrl: nextPhotoUrl,
        driveSyncStatus: 'synced',
        driveSyncError: '',
        driveFileName: result.fileName || currentItem.driveFileName
      };

      setFrpRecords((prev) =>
        prev.map((item) => (item.id === recordId ? updated : item))
      );
      DbRepository.saveFrpRecord(updated, false).catch(console.error);
      syncToFirestoreRef.current('frp_records', recordId, updated, OperationType.UPDATE);
      refreshFrpDriveQueueState();
    },
    [refreshFrpDriveQueueState]
  );

  const applyFrpDriveSyncError = useCallback(
    (recordId: string, errorMessage: string) => {
      const cleanErr = String(errorMessage || 'Network/Apps Script error').trim().slice(0, 280);
      const currentItem = frpRecordsRef.current.find((item) => item.id === recordId);
      if (!currentItem) {
        refreshFrpDriveQueueState();
        return;
      }

      const updated: FrpRecord = {
        ...currentItem,
        driveSyncStatus: 'failed',
        driveSyncError: cleanErr
      };

      setFrpRecords((prev) =>
        prev.map((item) => (item.id === recordId ? updated : item))
      );
      DbRepository.saveFrpRecord(updated, false).catch(console.error);
      syncToFirestoreRef.current('frp_records', recordId, updated, OperationType.UPDATE);
      refreshFrpDriveQueueState();
    },
    [refreshFrpDriveQueueState]
  );

  const retryFrpDriveSync = useCallback(
    async (
      recordId?: string
    ): Promise<{ syncedCount: number; remainingCount: number; lastError?: string }> => {
      const flushResult = await flushFrpDriveQueue(
        applyFrpDriveSyncResult,
        recordId,
        applyFrpDriveSyncError
      );

      // If a specific record was requested and wasn't in the IndexedDB queue, sync it fresh now
      if (recordId && flushResult.syncedCount === 0 && !flushResult.lastError) {
        const target = frpRecordsRef.current.find((r) => r.id === recordId);
        if (target && target.driveSyncStatus !== 'synced') {
          const localPreview = isBase64ImageUrl(target.customerPhotoUrl)
            ? target.customerPhotoUrl
            : pendingFrpPreviews[recordId];
          const outcome = await syncFrpRecordToDriveAndSheet(
            target,
            { docBase64: localPreview },
            target.verifiedBy || getActorEmail()
          );
          if (outcome.status === 'synced') {
            applyFrpDriveSyncResult(recordId, {
              fileUrl: outcome.fileUrl,
              slipDriveUrl: outcome.slipDriveUrl,
              docDriveUrl: outcome.docDriveUrl,
              docDriveUrls: outcome.docDriveUrls,
              sheetUrl: outcome.sheetUrl,
              fileName: outcome.fileName,
              mode: outcome.mode
            });
            return { syncedCount: 1, remainingCount: Math.max(0, flushResult.remainingCount) };
          }
          if (outcome.status === 'failed') {
            const errText = outcome.error || 'Sync failed';
            applyFrpDriveSyncError(recordId, errText);
            return {
              syncedCount: 0,
              remainingCount: Math.max(1, flushResult.remainingCount),
              lastError: errText
            };
          }
        }
      }

      await refreshFrpDriveQueueState();
      return flushResult;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyFrpDriveSyncResult, applyFrpDriveSyncError, pendingFrpPreviews, refreshFrpDriveQueueState]
  );

  const uploadFrpSlipToDrive = useCallback(
    async (
      record: FrpRecord,
      slipImageBase64?: string,
      docImageBase64?: string,
      attachments?: FrpAttachmentPayload[]
    ): Promise<{
      status: 'synced' | 'pending' | 'failed';
      fileUrl?: string;
      slipDriveUrl?: string;
      docDriveUrl?: string;
      docDriveUrls?: string[];
      sheetUrl?: string;
      error?: string;
    }> => {
      const outcome = await syncFrpRecordToDriveAndSheet(
        record,
        {
          slipBase64: slipImageBase64 || '',
          docBase64: docImageBase64 || '',
          attachments
        },
        record.verifiedBy || getActorEmail()
      );
      if (outcome.status === 'synced') {
        applyFrpDriveSyncResult(record.id, {
          fileUrl: outcome.fileUrl,
          slipDriveUrl: outcome.slipDriveUrl,
          docDriveUrl: outcome.docDriveUrl,
          docDriveUrls: outcome.docDriveUrls,
          sheetUrl: outcome.sheetUrl,
          fileName: outcome.fileName,
          mode: outcome.mode
        });
      } else if (outcome.status === 'failed') {
        applyFrpDriveSyncError(record.id, outcome.error || 'Sync failed');
      } else {
        await refreshFrpDriveQueueState();
      }
      return {
        status: outcome.status,
        fileUrl: outcome.fileUrl,
        slipDriveUrl: outcome.slipDriveUrl,
        docDriveUrl: outcome.docDriveUrl,
        docDriveUrls: outcome.docDriveUrls,
        sheetUrl: outcome.sheetUrl,
        error: outcome.error
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyFrpDriveSyncResult, applyFrpDriveSyncError, refreshFrpDriveQueueState]
  );

  // Automatically hydrate offline Drive/Sheet queue and flush whenever internet reconnects
  useEffect(() => {
    if (!isDbInitialized) return;
    let cancelled = false;

    const runAutoFlush = async () => {
      await refreshFrpDriveQueueState();
      if (cancelled) return;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await flushFrpDriveQueue(applyFrpDriveSyncResult, undefined, applyFrpDriveSyncError);
        if (!cancelled) {
          await refreshFrpDriveQueueState();
        }
      }
    };

    runAutoFlush();

    const handleBackOnline = () => {
      flushFrpDriveQueue(applyFrpDriveSyncResult, undefined, applyFrpDriveSyncError).then(() => {
        if (!cancelled) {
          refreshFrpDriveQueueState();
        }
      });
    };

    window.addEventListener('online', handleBackOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', handleBackOnline);
    };
  }, [isDbInitialized, applyFrpDriveSyncResult, applyFrpDriveSyncError, refreshFrpDriveQueueState]);

  const generateUniqueFrpToken = (existingRecords: FrpRecord[], preferredToken?: string): string => {
    const usedTokens = new Set(
      existingRecords.map((r) => (r.tokenNo || '').trim().toUpperCase()).filter(Boolean)
    );
    const cleanPreferred = (preferredToken || '').trim();
    if (cleanPreferred && !usedTokens.has(cleanPreferred.toUpperCase())) {
      return cleanPreferred;
    }

    let candidate = `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`;
    let guard = 0;
    while (usedTokens.has(candidate.toUpperCase()) && guard < 25) {
      guard += 1;
      candidate = `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}${guard > 5 ? `-${guard}` : ''}`;
    }
    return candidate;
  };

  const addFrpRecord = (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string; tokenNo?: string },
    addToLedger: boolean = true,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => {
    const currentRecords = frpRecordsRef.current;
    const uniqueTokenNo = generateUniqueFrpToken(currentRecords, record.tokenNo);
    const actorEmail = getActorEmail();
    const recordDate = record.date || new Date().toISOString();
    const hasExplicitDocOpt = Boolean(options && 'docImageBase64' in options);
    const rawDocBase64 = isBase64ImageUrl(options?.docImageBase64)
      ? options?.docImageBase64
      : !hasExplicitDocOpt && isBase64ImageUrl(record.customerPhotoUrl)
        ? record.customerPhotoUrl
        : undefined;
    const driveFileName = buildFrpDriveFileName(
      record.customerName,
      record.customerMobile || record.shopkeeperMobile || '',
      recordDate
    );

    const newFrp: FrpRecord = {
      ...record,
      id: `frp_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`,
      tokenNo: uniqueTokenNo,
      date: recordDate,
      driveSyncStatus: 'pending',
      driveSyncError: undefined,
      driveFileName,
      shopId: SHARED_SHOP_ID,
      createdBy: actorEmail
    };

    frpRecordsRef.current = [newFrp, ...currentRecords];
    setFrpRecords((prev) => [newFrp, ...prev]);

    // Save lightweight record to SQLite (base64 is never persisted into Firestore or bloated in SQLite)
    DbRepository.saveFrpRecord(newFrp, addToLedger)
      .then((savedTokenNo) => {
        if (savedTokenNo && savedTokenNo !== newFrp.tokenNo) {
          const reconciled: FrpRecord = { ...newFrp, tokenNo: savedTokenNo };
          frpRecordsRef.current = frpRecordsRef.current.map((item) =>
            item.id === newFrp.id ? { ...item, tokenNo: savedTokenNo } : item
          );
          setFrpRecords((prev) =>
            prev.map((item) => (item.id === newFrp.id ? { ...item, tokenNo: savedTokenNo } : item))
          );
          syncToFirestoreRef.current('frp_records', newFrp.id, reconciled, OperationType.UPDATE);
        }
      })
      .catch(console.error);
    syncToFirestore('frp_records', newFrp.id, newFrp, OperationType.CREATE);

    // Offload attachments/JPEG to Google Drive + append row to Shivaji_Mobile_FRP_Register Google Sheet in background
    // (When deferDriveSync is true, FrpRegisterView captures Legal Undertaking Slip + attachments and sends all in 1 POST)
    if (!options?.deferDriveSync) {
      syncFrpRecordToDriveAndSheet(
        newFrp,
        {
          slipBase64: '',
          docBase64: rawDocBase64 || '',
          attachments: options?.attachments
        },
        newFrp.verifiedBy || actorEmail
      )
        .then((outcome) => {
          if (outcome.status === 'synced') {
            applyFrpDriveSyncResult(newFrp.id, {
              fileUrl: outcome.fileUrl,
              slipDriveUrl: outcome.slipDriveUrl,
              docDriveUrl: outcome.docDriveUrl,
              docDriveUrls: outcome.docDriveUrls,
              sheetUrl: outcome.sheetUrl,
              fileName: outcome.fileName,
              mode: outcome.mode
            });
          } else if (outcome.status === 'failed') {
            applyFrpDriveSyncError(newFrp.id, outcome.error || 'Sync failed');
          } else {
            refreshFrpDriveQueueState();
          }
        })
        .catch((err: any) => {
          applyFrpDriveSyncError(newFrp.id, err?.message || 'Unexpected sync error');
        });
    }

    if (addToLedger && newFrp.charge > 0) {
      const displayCustomerName =
        newFrp.customerType === 'other_shop'
          ? newFrp.shopName &&
            newFrp.customerName &&
            newFrp.shopName.trim().toLowerCase() !== newFrp.customerName.trim().toLowerCase()
            ? `${newFrp.shopName} (${newFrp.customerName})`
            : newFrp.shopName || newFrp.customerName
          : newFrp.customerName;
      const displayCustomerPhone = newFrp.customerMobile || newFrp.shopkeeperMobile || '';
      const isPendingUdhaar =
        newFrp.paymentMode === 'Pending' || (newFrp.paymentMode as string) === 'Store Credit';

      const repairTx: Transaction = {
        id: `tx_frp_${newFrp.id}`,
        type: 'sale',
        productId: 'repairing_frp_service',
        productName: `FRP/Unlock: ${newFrp.mobileBrand} ${newFrp.modelName} (${newFrp.workType})`,
        categoryKey: 'repairing',
        quantity: 1,
        unitPrice: newFrp.charge,
        date: newFrp.date,
        customerName: displayCustomerName,
        customerPhone: displayCustomerPhone,
        paymentMode: isPendingUdhaar ? 'Store Credit' : newFrp.paymentMode,
        notes: `IMEI: ${maskImei(newFrp.imei1)}${newFrp.imei2 ? ' / ' + maskImei(newFrp.imei2) : ''} • Token: ${newFrp.tokenNo} • Baseband: ${newFrp.basebandVersion || 'N/A'}${isPendingUdhaar ? ` | Full Udhaar: ₹${newFrp.charge}` : ''}`,
        frpRecordId: newFrp.id,
        frpTokenNo: newFrp.tokenNo,
        shopId: SHARED_SHOP_ID,
        createdBy: actorEmail
      };
      setTransactions((prev) => {
        const next = [repairTx, ...prev];
        mirrorLocalState('accessories_transactions', next);
        return next;
      });
      syncToFirestore('transactions', repairTx.id, repairTx, OperationType.CREATE);

      // Record into Khata / Udhaar ONLY when Payment Status is Pending / Udhaar (Pending Due > 0).
      // Paid entries (Cash / UPI / Card) stay strictly in Sales / Cash Galla with ZERO fake Khata Vasooli.
      if (isPendingUdhaar) {
        if (newFrp.customerType === 'other_shop') {
          const dealerPartyName =
            newFrp.shopName?.trim() ||
            newFrp.shopkeeperName?.trim() ||
            displayCustomerName ||
            'Shop Dealer';
          const dealerPartyPhone = newFrp.shopkeeperMobile || newFrp.customerMobile || '';

          recordCreditSaleToKhata({
            customerName: dealerPartyName,
            customerPhone: dealerPartyPhone,
            partyType: 'dealer',
            amount: newFrp.charge,
            description: `Software / FRP (${newFrp.tokenNo}): ${newFrp.mobileBrand} ${newFrp.modelName} - ${newFrp.workType}`,
            referenceTxId: repairTx.id,
            recordedBy: newFrp.verifiedBy || 'Counter',
            paidNow: 0
          });
        } else {
          recordCreditSaleToKhata({
            customerName: displayCustomerName || 'Walk-in Credit Customer',
            customerPhone: displayCustomerPhone,
            partyType: 'customer',
            amount: newFrp.charge,
            description: `Software / FRP (${newFrp.tokenNo}): ${newFrp.mobileBrand} ${newFrp.modelName} - ${newFrp.workType}`,
            referenceTxId: repairTx.id,
            recordedBy: newFrp.verifiedBy || 'Counter',
            paidNow: 0
          });
        }
      }
    }

    refreshDbStats();
    return newFrp;
  };

  const updateFrpRecord = (
    id: string,
    updates: Partial<FrpRecord>,
    options?: { deferDriveSync?: boolean; docImageBase64?: string; attachments?: FrpAttachmentPayload[] }
  ) => {
    if (!id) return;
    const existing = frpRecordsRef.current.find((item) => item.id === id) || frpRecords.find((item) => item.id === id);
    const hasExplicitDocOpt = Boolean(options && 'docImageBase64' in options);
    const newDocBase64 = isBase64ImageUrl(options?.docImageBase64)
      ? options?.docImageBase64
      : !hasExplicitDocOpt && isBase64ImageUrl(updates.customerPhotoUrl)
        ? updates.customerPhotoUrl
        : undefined;
    const hasAttachments = Array.isArray(options?.attachments) && options.attachments.length > 0;
    const hasNewBase64Photo = Boolean(newDocBase64 || hasAttachments);
    const nextUpdates: Partial<FrpRecord> = hasNewBase64Photo || options?.deferDriveSync
      ? {
          ...updates,
          driveSyncStatus: 'pending',
          driveFileName: buildFrpDriveFileName(
            updates.customerName || existing?.customerName || 'Customer',
            updates.customerMobile || existing?.customerMobile || '',
            existing?.date
          )
        }
      : updates;
    const updatedFrp: FrpRecord | null = existing ? { ...existing, ...nextUpdates } : null;

    setFrpRecords((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const updated = { ...item, ...nextUpdates };
          DbRepository.saveFrpRecord(updated, false).catch(console.error);
          return updated;
        }
        return item;
      })
    );

    if (updatedFrp) {
      setTransactions((prev) => {
        const next = prev.map((tx) => {
          if (tx.frpRecordId === id || tx.id === `tx_frp_${id}`) {
            const updatedTx: Transaction = {
              ...tx,
              unitPrice: updates.charge !== undefined ? Number(updates.charge) || 0 : tx.unitPrice,
              productName: `FRP/Unlock: ${updatedFrp.mobileBrand} ${updatedFrp.modelName} (${updatedFrp.workType})`,
              customerName: updatedFrp.customerName || tx.customerName,
              customerPhone: updatedFrp.customerMobile || tx.customerPhone
            };
            syncToFirestore('transactions', updatedTx.id, updatedTx, OperationType.UPDATE);
            return updatedTx;
          }
          return tx;
        });
        mirrorLocalState('accessories_transactions', next);
        return next;
      });

      if (!options?.deferDriveSync && (newDocBase64 || hasAttachments)) {
        syncFrpRecordToDriveAndSheet(
          updatedFrp,
          {
            slipBase64: '',
            docBase64: newDocBase64 || '',
            attachments: options?.attachments
          },
          updatedFrp.verifiedBy || getActorEmail()
        )
          .then((outcome) => {
            if (outcome.status === 'synced') {
              applyFrpDriveSyncResult(id, {
                fileUrl: outcome.fileUrl,
                slipDriveUrl: outcome.slipDriveUrl,
                docDriveUrl: outcome.docDriveUrl,
                docDriveUrls: outcome.docDriveUrls,
                sheetUrl: outcome.sheetUrl,
                fileName: outcome.fileName,
                mode: outcome.mode
              });
            } else if (outcome.status === 'failed') {
              applyFrpDriveSyncError(id, outcome.error || 'Sync failed');
            } else {
              refreshFrpDriveQueueState();
            }
          })
          .catch((err: any) => {
            applyFrpDriveSyncError(id, err?.message || 'Unexpected sync error');
          });
      }
    }

    if (updatedFrp) {
      syncToFirestore('frp_records', id, updatedFrp, OperationType.UPDATE);
    }
    refreshDbStats();
  };

  const deleteFrpRecord = (id: string) => {
    if (isStaffRestricted || !id) return;
    const frpToDelete = frpRecordsRef.current.find((r) => r.id === id) || null;
    if (!frpToDelete && deletedFrpIdsRef.current.has(id)) return;

    const frpTxId = `tx_frp_${id}`;
    const linkedTxs = transactionsRef.current.filter(
      (t) => t.frpRecordId === id || t.id === frpTxId
    );
    const linkedTxIds = Array.from(
      new Set([frpTxId, ...linkedTxs.map((t) => t.id)])
    );
    const linkedTxIdSet = new Set(linkedTxIds);

    const linkedKhataEntries = khataEntriesRef.current.filter(
      (e) => e.referenceTxId && (linkedTxIdSet.has(e.referenceTxId) || e.referenceTxId === id)
    );
    const linkedKhataIds = linkedKhataEntries.map((e) => e.id);
    const affectedPartyIds = new Set(linkedKhataEntries.map((e) => e.partyId));
    const previousPartiesById = new Map<string, KhataParty>();
    khataPartiesRef.current.forEach((p) => {
      if (affectedPartyIds.has(p.id)) {
        previousPartiesById.set(p.id, p);
      }
    });

    stagingDeletedFrpIdsRef.current.add(id);
    linkedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.add(txId));
    linkedKhataIds.forEach((entryId) => stagingDeletedKhataEntryIdsRef.current.add(entryId));

    const nextFrps = frpRecordsRef.current.filter((r) => r.id !== id);
    frpRecordsRef.current = nextFrps;
    setFrpRecords(nextFrps);

    const nextTxs = transactionsRef.current.filter(
      (t) => t.frpRecordId !== id && !linkedTxIdSet.has(t.id)
    );
    transactionsRef.current = nextTxs;
    mirrorLocalState('accessories_transactions', nextTxs);
    setTransactions(nextTxs);

    let updatedPartiesForSync: KhataParty[] = [];
    if (linkedKhataEntries.length > 0) {
      const linkedEntryIdSet = new Set(linkedKhataIds);
      const nextEntries = khataEntriesRef.current.filter((e) => !linkedEntryIdSet.has(e.id));
      khataEntriesRef.current = nextEntries;
      mirrorLocalState('accessories_khata_entries', nextEntries);
      setKhataEntries(nextEntries);

      const now = new Date().toISOString();
      const nextParties = khataPartiesRef.current
        .map((p) => {
          if (affectedPartyIds.has(p.id)) {
            const up = { ...p, updatedAt: now };
            updatedPartiesForSync.push(up);
            return up;
          }
          return p;
        })
        .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
      khataPartiesRef.current = nextParties;
      mirrorLocalState('accessories_khata_parties', nextParties);
      setKhataParties(nextParties);
    }

    const label = frpToDelete
      ? `${frpToDelete.customerName} (${frpToDelete.modelName})`
      : 'FRP / Unlock Record';

    scheduleUndoableDelete({
      message: `Deleted ${label}`,
      undo: () => {
        stagingDeletedFrpIdsRef.current.delete(id);
        linkedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.delete(txId));
        linkedKhataIds.forEach((entryId) => stagingDeletedKhataEntryIdsRef.current.delete(entryId));

        if (frpToDelete && !frpRecordsRef.current.some((r) => r.id === frpToDelete.id)) {
          const restoredFrps = [frpToDelete, ...frpRecordsRef.current].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          frpRecordsRef.current = restoredFrps;
          setFrpRecords(restoredFrps);
        }

        if (linkedTxs.length > 0) {
          const existingTxIds = new Set(transactionsRef.current.map((t) => t.id));
          const toRestoreTxs = linkedTxs.filter((t) => !existingTxIds.has(t.id));
          if (toRestoreTxs.length > 0) {
            const restoredTxs = [...toRestoreTxs, ...transactionsRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            transactionsRef.current = restoredTxs;
            mirrorLocalState('accessories_transactions', restoredTxs);
            setTransactions(restoredTxs);
          }
        }

        if (linkedKhataEntries.length > 0) {
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toRestore = linkedKhataEntries.filter((e) => !existingIds.has(e.id));
          if (toRestore.length > 0) {
            const restoredEntries = [...toRestore, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = restoredEntries;
            mirrorLocalState('accessories_khata_entries', restoredEntries);
            setKhataEntries(restoredEntries);
          }

          if (previousPartiesById.size > 0) {
            const restoredParties = khataPartiesRef.current
              .map((p) => previousPartiesById.get(p.id) || p)
              .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
            khataPartiesRef.current = restoredParties;
            mirrorLocalState('accessories_khata_parties', restoredParties);
            setKhataParties(restoredParties);
          }
        }
      },
      commit: () => {
        stagingDeletedFrpIdsRef.current.delete(id);
        linkedTxIds.forEach((txId) => stagingDeletedTxIdsRef.current.delete(txId));
        linkedKhataIds.forEach((entryId) => stagingDeletedKhataEntryIdsRef.current.delete(entryId));

        if (frpToDelete) {
          archiveToRecycleBin({
            collection: 'frp_records',
            id: frpToDelete.id,
            label: `${frpToDelete.customerName || 'Customer'} — ${frpToDelete.mobileBrand || ''} ${frpToDelete.modelName || ''}`.trim(),
            subLabel: `${frpToDelete.tokenNo || ''} • ₹${frpToDelete.charge || 0}`.trim(),
            data: frpToDelete,
            relatedTransactions: linkedTxs.length > 0 ? linkedTxs : undefined,
            relatedKhataEntries: linkedKhataEntries.length > 0 ? linkedKhataEntries : undefined
          });
        }

        markDeletedIds(
          deletedFrpIdsRef,
          'ap_deleted_frp_ids',
          [id],
          confirmedCloudFrpIdsRef,
          'ap_confirmed_cloud_frp_ids'
        );
        markDeletedIds(
          deletedTxIdsRef,
          'ap_deleted_tx_ids',
          linkedTxIds,
          confirmedCloudTxIdsRef,
          'ap_confirmed_cloud_tx_ids'
        );

        if (linkedKhataIds.length > 0) {
          markDeletedIds(
            deletedKhataEntryIdsRef,
            'ap_deleted_khata_entry_ids',
            linkedKhataIds,
            confirmedCloudKhataEntryIdsRef,
            'ap_confirmed_cloud_khata_entry_ids'
          );
          linkedKhataIds.forEach((entryId) => {
            DbRepository.deleteKhataEntry(entryId).catch(console.error);
          });
          batchRemoveFromFirestore('khata_entries', linkedKhataIds, `khata_entries/frp_${id}`);
          updatedPartiesForSync.forEach((up) => {
            DbRepository.saveKhataParty(up).catch(console.error);
            syncToFirestore('khata_parties', up.id, up, OperationType.UPDATE);
          });
          triggerOrQueueSheetBackup('khata');
        }

        removeFrpDriveJob(id).then(() => refreshFrpDriveQueueState()).catch(() => {});
        deleteFrpLocalAssets(id).catch(() => {});
        DbRepository.deleteFrpRecord(id).catch(console.error);
        linkedTxIds.forEach((txId) => {
          if (txId !== frpTxId && txId !== id) {
            DbRepository.deleteTransaction(txId).catch(console.error);
          }
        });
        removeFromFirestore('frp_records', id);
        batchRemoveFromFirestore('transactions', linkedTxIds, `transactions/frp_${id}`);

        refreshDbStats();
      }
    });
  };

  // =========================================================================
  // ACTIONS: UDHAAR / KHATA BOOK
  // =========================================================================

  const addKhataParty = (
    partyInput: Omit<KhataParty, 'id' | 'createdAt' | 'updatedAt'>,
    openingUdhaar?: { amount: number; description: string; recordedBy?: string }
  ): KhataParty => {
    const now = new Date().toISOString();
    const newParty: KhataParty = {
      id: `kp_${Math.random().toString(36).substring(2, 10)}`,
      name: partyInput.name.trim().slice(0, 150),
      phone: (partyInput.phone || '').trim().slice(0, 40),
      partyType: partyInput.partyType || 'customer',
      shopName: (partyInput.shopName || '').trim().slice(0, 150),
      address: (partyInput.address || '').trim().slice(0, 300),
      notes: (partyInput.notes || '').trim().slice(0, 500),
      dueDate: (partyInput.dueDate || '').trim().slice(0, 32),
      createdAt: now,
      updatedAt: now,
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };

    const nextParties = [newParty, ...khataPartiesRef.current];
    khataPartiesRef.current = nextParties;
    mirrorLocalState('accessories_khata_parties', nextParties);
    setKhataParties(nextParties);
    DbRepository.saveKhataParty(newParty).catch(console.error);
    syncToFirestore('khata_parties', newParty.id, newParty, OperationType.CREATE);
    scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);

    if (openingUdhaar && openingUdhaar.amount > 0) {
      addKhataEntry({
        partyId: newParty.id,
        partyName: newParty.name,
        entryType: 'udhaar',
        amount: openingUdhaar.amount,
        description: openingUdhaar.description || 'Opening Udhaar Balance',
        recordedBy: openingUdhaar.recordedBy
      });
    }

    return newParty;
  };

  const updateKhataParty = (id: string, updates: Partial<KhataParty>) => {
    if (!id) return;
    const now = new Date().toISOString();
    const existing = khataPartiesRef.current.find((p) => p.id === id);
    if (!existing) return;

    const updatedParty: KhataParty = {
      ...existing,
      ...updates,
      id,
      name: (updates.name !== undefined ? updates.name : existing.name).trim().slice(0, 150),
      phone: (updates.phone !== undefined ? updates.phone : existing.phone).trim().slice(0, 40),
      shopName: (updates.shopName !== undefined ? updates.shopName : (existing.shopName || '')).trim().slice(0, 150),
      address: (updates.address !== undefined ? updates.address : (existing.address || '')).trim().slice(0, 300),
      notes: (updates.notes !== undefined ? updates.notes : (existing.notes || '')).trim().slice(0, 500),
      dueDate: (updates.dueDate !== undefined ? updates.dueDate : (existing.dueDate || '')).trim().slice(0, 32),
      updatedAt: now
    };

    const nextParties = khataPartiesRef.current.map((p) => (p.id === id ? updatedParty : p));
    khataPartiesRef.current = nextParties;
    mirrorLocalState('accessories_khata_parties', nextParties);
    setKhataParties(nextParties);
    DbRepository.saveKhataParty(updatedParty).catch(console.error);
    syncToFirestore('khata_parties', id, updatedParty, OperationType.UPDATE);
    scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);
  };

  const deleteKhataParty = (id: string) => {
    if (isStaffRestricted || !id) return;
    const partyToDelete = khataPartiesRef.current.find((p) => p.id === id) || null;
    if (!partyToDelete && deletedKhataPartyIdsRef.current.has(id)) return;
    const relatedEntries = khataEntriesRef.current.filter((e) => e.partyId === id);
    const relatedEntryIds = relatedEntries.map((e) => e.id);

    stagingDeletedKhataPartyIdsRef.current.add(id);
    relatedEntryIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.add(eid));

    const nextParties = khataPartiesRef.current.filter((p) => p.id !== id);
    khataPartiesRef.current = nextParties;
    mirrorLocalState('accessories_khata_parties', nextParties);
    setKhataParties(nextParties);

    const nextEntries = khataEntriesRef.current.filter((e) => e.partyId !== id);
    khataEntriesRef.current = nextEntries;
    mirrorLocalState('accessories_khata_entries', nextEntries);
    setKhataEntries(nextEntries);

    scheduleUndoableDelete({
      message: `Deleted Khata party ${partyToDelete?.name || ''}`.trim(),
      undo: () => {
        stagingDeletedKhataPartyIdsRef.current.delete(id);
        relatedEntryIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.delete(eid));

        if (partyToDelete && !khataPartiesRef.current.some((p) => p.id === partyToDelete.id)) {
          const restoredParties = [partyToDelete, ...khataPartiesRef.current].sort(
            (a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt)
          );
          khataPartiesRef.current = restoredParties;
          mirrorLocalState('accessories_khata_parties', restoredParties);
          setKhataParties(restoredParties);
        }

        if (relatedEntries.length > 0) {
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toRestore = relatedEntries.filter((e) => !existingIds.has(e.id));
          if (toRestore.length > 0) {
            const restoredEntries = [...toRestore, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = restoredEntries;
            mirrorLocalState('accessories_khata_entries', restoredEntries);
            setKhataEntries(restoredEntries);
          }
        }
      },
      commit: () => {
        stagingDeletedKhataPartyIdsRef.current.delete(id);
        relatedEntryIds.forEach((eid) => stagingDeletedKhataEntryIdsRef.current.delete(eid));

        if (partyToDelete) {
          archiveToRecycleBin({
            collection: 'khata_parties',
            id: partyToDelete.id,
            label: partyToDelete.name || 'Khata Party',
            subLabel: `${partyToDelete.partyType === 'dealer' ? 'Dealer' : 'Customer'} • ${relatedEntries.length} entries`,
            data: partyToDelete,
            relatedKhataEntries: relatedEntries.length > 0 ? relatedEntries : undefined
          });
        }

        markDeletedIds(
          deletedKhataPartyIdsRef,
          'ap_deleted_khata_party_ids',
          [id],
          confirmedCloudKhataPartyIdsRef,
          'ap_confirmed_cloud_khata_party_ids'
        );
        markDeletedIds(
          deletedKhataEntryIdsRef,
          'ap_deleted_khata_entry_ids',
          relatedEntryIds,
          confirmedCloudKhataEntryIdsRef,
          'ap_confirmed_cloud_khata_entry_ids'
        );

        DbRepository.deleteKhataParty(id).catch(console.error);
        removeFromFirestore('khata_parties', id);
        batchRemoveFromFirestore('khata_entries', relatedEntryIds, `khata_entries/party_${id}`);
        triggerOrQueueSheetBackup('khata');
        refreshDbStats();
      }
    });
  };

  const addKhataEntry = (
    entryInput: Omit<KhataEntry, 'id' | 'date'> & { date?: string }
  ): KhataEntry | null => {
    const cleanAmount = Math.round((Number(entryInput.amount) || 0) * 100) / 100;
    if (cleanAmount <= 0 || !entryInput.partyId) return null;

    const now = new Date().toISOString();
    const newEntry: KhataEntry = {
      id: `ke_${Math.random().toString(36).substring(2, 10)}`,
      partyId: entryInput.partyId,
      partyName: entryInput.partyName.trim().slice(0, 150),
      entryType: entryInput.entryType,
      amount: cleanAmount,
      paymentMode: entryInput.entryType === 'payment' ? (entryInput.paymentMode || 'Cash') : undefined,
      description: (entryInput.description || (entryInput.entryType === 'payment' ? 'Payment Received' : 'Udhaar Entry')).trim().slice(0, 400),
      referenceTxId: entryInput.referenceTxId ? entryInput.referenceTxId.slice(0, 100) : undefined,
      date: entryInput.date || now,
      recordedBy: (entryInput.recordedBy || '').slice(0, 120),
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };

    const prevEntriesForParty = khataEntriesRef.current.filter((e) => e.partyId === newEntry.partyId);
    const nextEntries = [newEntry, ...khataEntriesRef.current];
    khataEntriesRef.current = nextEntries;
    mirrorLocalState('accessories_khata_entries', nextEntries);
    setKhataEntries(nextEntries);

    const nextParties = khataPartiesRef.current
      .map((p) => (p.id === newEntry.partyId ? { ...p, updatedAt: now } : p))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    khataPartiesRef.current = nextParties;
    mirrorLocalState('accessories_khata_parties', nextParties);
    setKhataParties(nextParties);

    DbRepository.saveKhataEntry(newEntry).catch(console.error);
    syncToFirestore('khata_entries', newEntry.id, newEntry, OperationType.CREATE);

    const matchedParty = khataPartiesRef.current.find((p) => p.id === newEntry.partyId);
    if (matchedParty) {
      syncToFirestore('khata_parties', matchedParty.id, { ...matchedParty, updatedAt: now }, OperationType.UPDATE);
    }

    scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);

    // FIFO auto-settlement of linked credit bills (POS Products, FRP/Software, Repair Jobs)
    if (newEntry.entryType === 'payment') {
      const partyEntries = [
        ...prevEntriesForParty,
        newEntry
      ];
      const udhaarList = partyEntries
        .filter((e) => e.entryType === 'udhaar')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      const totalUdhaar = udhaarList.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      const totalPaid = partyEntries
        .filter((e) => e.entryType === 'payment')
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      const remainingBalance = Math.round((totalUdhaar - totalPaid) * 100) / 100;

      const isUpfrontBillingJama = (newEntry.description || '').startsWith('Jama at Billing');

      // Run FIFO bill settlement for Khata payments (or if the entire account is now <= ₹0)
      if (!isUpfrontBillingJama || remainingBalance <= 0.01) {
        const settledTxIds = new Set<string>();
        let paidPool = totalPaid;
        for (const u of udhaarList) {
          const uAmt = Number(u.amount) || 0;
          if (paidPool >= uAmt - 0.01) {
            paidPool = Math.max(0, paidPool - uAmt);
            if (u.referenceTxId) {
              settledTxIds.add(u.referenceTxId);
            }
          } else {
            break;
          }
        }
        if (remainingBalance <= 0.01) {
          udhaarList.forEach((u) => {
            if (u.referenceTxId) settledTxIds.add(u.referenceTxId);
          });
        }

        if (settledTxIds.size > 0) {
          const resolvedMode = newEntry.paymentMode || 'Cash';
          const settledModeLabel = `Paid via Khata (${resolvedMode})`.slice(0, 64);
          const settledFrpIds = new Set<string>();
          const updatedTxById = new Map<string, Transaction>();

          transactions.forEach((tx) => {
            if (!settledTxIds.has(tx.id)) return;
            const rawMode = (tx.paymentMode || '').toLowerCase();
            const isStillCredit =
              !rawMode.includes('paid via khata') &&
              (rawMode.includes('credit') ||
                rawMode === 'pending' ||
                rawMode.includes('udhaar') ||
                rawMode.includes('udhar'));
            if (!isStillCredit) return;

            const settlementNote = `Settled via Khata (${resolvedMode})`;
            const updatedNotes = tx.notes
              ? tx.notes.includes('Settled via Khata')
                ? tx.notes
                : `${tx.notes} • ${settlementNote}`
              : settlementNote;
            const updatedTx: Transaction = {
              ...tx,
              paymentMode: settledModeLabel,
              notes: updatedNotes.slice(0, 1000)
            };
            updatedTxById.set(tx.id, updatedTx);

            const linkedFrpId =
              tx.frpRecordId || (tx.id.startsWith('tx_frp_') ? tx.id.slice('tx_frp_'.length) : '');
            if (linkedFrpId) {
              settledFrpIds.add(linkedFrpId);
            }
          });

          if (updatedTxById.size > 0) {
            setTransactions((prev) => {
              const next = prev.map((tx) => updatedTxById.get(tx.id) || tx);
              mirrorLocalState('accessories_transactions', next);
              return next;
            });

            updatedTxById.forEach((updatedTx) => {
              DbRepository.recordSaleTransaction(updatedTx, undefined, false).catch(console.error);
              syncToFirestore('transactions', updatedTx.id, updatedTx, OperationType.UPDATE);
            });
          }

          if (settledFrpIds.size > 0) {
            const frpResolvedMode: FrpRecord['paymentMode'] =
              resolvedMode === 'Card'
                ? 'Card'
                : resolvedMode === 'UPI' || resolvedMode === 'Bank Transfer'
                  ? 'UPI'
                  : 'Cash';
            const updatedFrpById = new Map<string, FrpRecord>();

            frpRecords.forEach((frp) => {
              if (!settledFrpIds.has(frp.id) || frp.paymentMode !== 'Pending') return;
              updatedFrpById.set(frp.id, {
                ...frp,
                paymentMode: frpResolvedMode
              });
            });

            if (updatedFrpById.size > 0) {
              setFrpRecords((prev) => prev.map((frp) => updatedFrpById.get(frp.id) || frp));

              updatedFrpById.forEach((updatedFrp) => {
                DbRepository.saveFrpRecord(updatedFrp, false).catch(console.error);
                syncToFirestore('frp_records', updatedFrp.id, updatedFrp, OperationType.UPDATE);
              });
            }
          }
        }
      }
    }

    return newEntry;
  };

  const updateKhataEntry = (
    id: string,
    updates: Partial<Omit<KhataEntry, 'id' | 'partyId' | 'partyName'>>
  ) => {
    if (!id) return;
    const existing = khataEntriesRef.current.find((e) => e.id === id);
    if (!existing) return;

    const cleanAmount = Math.round((Number(updates.amount ?? existing.amount) || 0) * 100) / 100;
    if (cleanAmount <= 0) return;

    const nextEntryType = updates.entryType || existing.entryType;
    const now = new Date().toISOString();
    const updatedEntry: KhataEntry = {
      ...existing,
      entryType: nextEntryType,
      amount: cleanAmount,
      paymentMode:
        nextEntryType === 'payment'
          ? (updates.paymentMode || existing.paymentMode || 'Cash')
          : undefined,
      description:
        (updates.description !== undefined ? updates.description : existing.description)
          .trim()
          .slice(0, 400) || (nextEntryType === 'payment' ? 'Payment Received' : 'Udhaar Entry'),
      referenceTxId:
        updates.referenceTxId !== undefined
          ? updates.referenceTxId.trim().slice(0, 100) || undefined
          : existing.referenceTxId,
      date: updates.date || existing.date,
      recordedBy:
        updates.recordedBy !== undefined ? updates.recordedBy.slice(0, 120) : existing.recordedBy
    };

    const nextEntries = khataEntriesRef.current.map((e) => (e.id === id ? updatedEntry : e));
    khataEntriesRef.current = nextEntries;
    mirrorLocalState('accessories_khata_entries', nextEntries);
    setKhataEntries(nextEntries);

    const nextParties = khataPartiesRef.current
      .map((p) => (p.id === existing.partyId ? { ...p, updatedAt: now } : p))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    khataPartiesRef.current = nextParties;
    mirrorLocalState('accessories_khata_parties', nextParties);
    setKhataParties(nextParties);

    DbRepository.saveKhataEntry(updatedEntry).catch(console.error);
    syncToFirestore('khata_entries', id, updatedEntry, OperationType.UPDATE);

    const matchedParty = khataPartiesRef.current.find((p) => p.id === existing.partyId);
    if (matchedParty) {
      syncToFirestore('khata_parties', matchedParty.id, { ...matchedParty, updatedAt: now }, OperationType.UPDATE);
    }

    scheduleKhataSheetBackup(khataPartiesRef.current, khataEntriesRef.current);
  };

  const deleteKhataEntry = (id: string) => {
    if (isStaffRestricted || !id) return;
    const targetEntry = khataEntriesRef.current.find((e) => e.id === id) || null;
    if (!targetEntry && deletedKhataEntryIdsRef.current.has(id)) return;
    const previousParty = targetEntry?.partyId
      ? khataPartiesRef.current.find((p) => p.id === targetEntry.partyId) || null
      : null;

    stagingDeletedKhataEntryIdsRef.current.add(id);

    const nextEntries = khataEntriesRef.current.filter((e) => e.id !== id);
    khataEntriesRef.current = nextEntries;
    mirrorLocalState('accessories_khata_entries', nextEntries);
    setKhataEntries(nextEntries);

    let updatedPartyForSync: KhataParty | null = null;
    if (targetEntry?.partyId) {
      const now = new Date().toISOString();
      const nextParties = khataPartiesRef.current
        .map((p) => {
          if (p.id === targetEntry.partyId) {
            updatedPartyForSync = { ...p, updatedAt: now };
            return updatedPartyForSync;
          }
          return p;
        })
        .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
      khataPartiesRef.current = nextParties;
      mirrorLocalState('accessories_khata_parties', nextParties);
      setKhataParties(nextParties);
    }

    const entryTypeLabel = targetEntry?.entryType === 'payment' ? 'Vasooli' : 'Udhaar';
    scheduleUndoableDelete({
      message: `Deleted ${entryTypeLabel} entry${targetEntry ? ` (₹${targetEntry.amount})` : ''}`,
      undo: () => {
        stagingDeletedKhataEntryIdsRef.current.delete(id);

        if (targetEntry && !khataEntriesRef.current.some((e) => e.id === targetEntry.id)) {
          const restoredEntries = [targetEntry, ...khataEntriesRef.current].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          khataEntriesRef.current = restoredEntries;
          mirrorLocalState('accessories_khata_entries', restoredEntries);
          setKhataEntries(restoredEntries);
        }

        if (previousParty) {
          const restoredParties = khataPartiesRef.current
            .map((p) => (p.id === previousParty.id ? previousParty : p))
            .sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
          khataPartiesRef.current = restoredParties;
          mirrorLocalState('accessories_khata_parties', restoredParties);
          setKhataParties(restoredParties);
        }
      },
      commit: () => {
        stagingDeletedKhataEntryIdsRef.current.delete(id);

        if (targetEntry) {
          archiveToRecycleBin({
            collection: 'khata_entries',
            id: targetEntry.id,
            label: `${targetEntry.partyName || 'Party'} — ${targetEntry.entryType === 'payment' ? 'Payment' : 'Udhaar / Maal'}`,
            subLabel: `₹${targetEntry.amount || 0} • ${targetEntry.description ? targetEntry.description.slice(0, 48) : targetEntry.date?.slice(0, 10) || ''}`,
            data: targetEntry
          });
        }

        markDeletedIds(
          deletedKhataEntryIdsRef,
          'ap_deleted_khata_entry_ids',
          [id],
          confirmedCloudKhataEntryIdsRef,
          'ap_confirmed_cloud_khata_entry_ids'
        );

        if (updatedPartyForSync && targetEntry?.partyId) {
          DbRepository.saveKhataParty(updatedPartyForSync).catch(console.error);
          syncToFirestore('khata_parties', targetEntry.partyId, updatedPartyForSync, OperationType.UPDATE);
        }

        DbRepository.deleteKhataEntry(id).catch(console.error);
        removeFromFirestore('khata_entries', id);
        triggerOrQueueSheetBackup('khata');
        refreshDbStats();
      }
    });
  };

  /**
   * Auto-link POS & Repair "Store Credit" or "Partial + Udhaar" bills directly to Khata Book.
   * Matches existing party by mobile number or name, or creates a new Customer Khata party.
   * ONLY logs Khata entries when Pending Due > 0; Paid bills (Pending Due == 0) never touch Khata.
   */
  const recordCreditSaleToKhata = (params: {
    customerName: string;
    customerPhone?: string;
    partyType?: KhataPartyType;
    amount: number;
    description: string;
    referenceTxId?: string;
    recordedBy?: string;
    paidNow?: number;
    paidNowMode?: KhataPaymentMode;
  }) => {
    const cleanAmt = Math.round((Number(params.amount) || 0) * 100) / 100;
    if (cleanAmt <= 0) return;

    const cleanPaidNow = Math.min(
      cleanAmt,
      Math.max(0, Math.round((Number(params.paidNow) || 0) * 100) / 100)
    );
    const pendingDue = Math.max(0, Math.round((cleanAmt - cleanPaidNow) * 100) / 100);
    if (pendingDue <= 0) return;

    const normPhone = (params.customerPhone || '').replace(/\D/g, '').slice(-10);
    const normName = (params.customerName || 'Walk-in Credit Customer').trim();

    let party = khataPartiesRef.current.find((p) => {
      const pPhone = (p.phone || '').replace(/\D/g, '').slice(-10);
      if (normPhone && normPhone.length >= 10 && pPhone === normPhone) return true;
      return p.name.trim().toLowerCase() === normName.toLowerCase();
    });

    if (!party) {
      const resolvedPartyType: KhataPartyType = params.partyType || 'customer';
      party = addKhataParty({
        name: normName,
        phone: params.customerPhone?.trim() || '',
        partyType: resolvedPartyType,
        notes:
          resolvedPartyType === 'dealer'
            ? 'Auto-created from Dealer Software / FRP Entry'
            : 'Auto-created from POS Credit / Partial Bill'
      });
    }

    const baseTime = Date.now();
    addKhataEntry({
      partyId: party.id,
      partyName: party.name,
      entryType: 'udhaar',
      amount: cleanAmt,
      description: params.description,
      referenceTxId: params.referenceTxId,
      recordedBy: params.recordedBy,
      date: new Date(baseTime).toISOString()
    });

    if (cleanPaidNow > 0) {
      addKhataEntry({
        partyId: party.id,
        partyName: party.name,
        entryType: 'payment',
        amount: cleanPaidNow,
        paymentMode: params.paidNowMode || 'Cash',
        description: `Jama at Billing (${params.referenceTxId || 'POS'})`,
        referenceTxId: params.referenceTxId,
        recordedBy: params.recordedBy,
        date: new Date(baseTime + 1000).toISOString()
      });
    }
  };

  // =========================================================================
  // ACTIONS: SHOP EXPENSES & DAILY GALLA CLOSING
  // =========================================================================

  const addShopExpense = (
    expInput: Omit<ShopExpense, 'id' | 'date'> & { date?: string }
  ): ShopExpense | null => {
    const cleanAmount = Math.round((Number(expInput.amount) || 0) * 100) / 100;
    if (cleanAmount <= 0 || !expInput.title.trim()) return null;

    const newExp: ShopExpense = {
      id: `exp_${Math.random().toString(36).substring(2, 10)}`,
      title: expInput.title.trim().slice(0, 200),
      category: (expInput.category || 'Other').trim().slice(0, 80),
      amount: cleanAmount,
      paymentMode: expInput.paymentMode || 'Cash',
      date: expInput.date || new Date().toISOString(),
      notes: (expInput.notes || '').trim().slice(0, 500),
      recordedBy: (expInput.recordedBy || '').slice(0, 120),
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };

    setShopExpenses((prev) => {
      const next = [newExp, ...prev];
      mirrorLocalState('accessories_shop_expenses', next);
      return next;
    });
    DbRepository.saveShopExpense(newExp).catch(console.error);
    syncToFirestore('shop_expenses', newExp.id, newExp, OperationType.CREATE);

    return newExp;
  };

  const deleteShopExpense = (id: string) => {
    if (isStaffRestricted || !id) return;
    const targetExpense = shopExpensesRef.current.find((e) => e.id === id) || null;
    if (!targetExpense && deletedExpenseIdsRef.current.has(id)) return;

    stagingDeletedExpenseIdsRef.current.add(id);

    const nextExpenses = shopExpensesRef.current.filter((e) => e.id !== id);
    shopExpensesRef.current = nextExpenses;
    mirrorLocalState('accessories_shop_expenses', nextExpenses);
    setShopExpenses(nextExpenses);

    scheduleUndoableDelete({
      message: `Deleted expense ${targetExpense?.title || ''}`.trim(),
      undo: () => {
        stagingDeletedExpenseIdsRef.current.delete(id);
        if (targetExpense && !shopExpensesRef.current.some((e) => e.id === targetExpense.id)) {
          const restored = [targetExpense, ...shopExpensesRef.current].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          shopExpensesRef.current = restored;
          mirrorLocalState('accessories_shop_expenses', restored);
          setShopExpenses(restored);
        }
      },
      commit: () => {
        stagingDeletedExpenseIdsRef.current.delete(id);
        markDeletedIds(deletedExpenseIdsRef, 'ap_deleted_expense_ids', [id]);
        DbRepository.deleteShopExpense(id).catch(console.error);
        removeFromFirestore('shop_expenses', id);
        refreshDbStats();
      }
    });
  };

  const saveGallaClosing = (closingInput: Omit<GallaClosing, 'id' | 'closedAt'>): GallaClosing => {
    const cleanDateKey = closingInput.dateKey.replace(/[^0-9-]/g, '').slice(0, 32);
    const closing: GallaClosing = {
      ...closingInput,
      id: `galla_${cleanDateKey}`,
      dateKey: cleanDateKey,
      openingCash: Math.max(0, Number(closingInput.openingCash) || 0),
      cashSales: Math.max(0, Number(closingInput.cashSales) || 0),
      upiSales: Math.max(0, Number(closingInput.upiSales) || 0),
      creditSales: Math.max(0, Number(closingInput.creditSales) || 0),
      khataCashIn: Math.max(0, Number(closingInput.khataCashIn) || 0),
      khataUpiIn: Math.max(0, Number(closingInput.khataUpiIn) || 0),
      cashExpenses: Math.max(0, Number(closingInput.cashExpenses) || 0),
      upiExpenses: Math.max(0, Number(closingInput.upiExpenses) || 0),
      expectedCashInDrawer: Number(closingInput.expectedCashInDrawer) || 0,
      actualCashCounted: Math.max(0, Number(closingInput.actualCashCounted) || 0),
      difference: Number(closingInput.difference) || 0,
      notes: (closingInput.notes || '').trim().slice(0, 500),
      closedBy: (closingInput.closedBy || '').slice(0, 120),
      closedAt: new Date().toISOString(),
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };

    setGallaClosings((prev) => {
      const filtered = prev.filter((c) => c.dateKey !== closing.dateKey);
      const next = [closing, ...filtered].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      mirrorLocalState('accessories_galla_closings', next);
      return next;
    });

    DbRepository.saveGallaClosing(closing).catch(console.error);
    syncToFirestore('galla_closings', closing.id, closing, OperationType.WRITE);

    return closing;
  };

  const deleteGallaClosing = (id: string) => {
    if (isStaffRestricted || !id) return;
    setGallaClosings((prev) => {
      const next = prev.filter((c) => c.id !== id);
      mirrorLocalState('accessories_galla_closings', next);
      return next;
    });
    DbRepository.deleteGallaClosing(id).catch(console.error);
    removeFromFirestore('galla_closings', id);
  };

  const syncShopProfileToCloud = (profile: ShopProfile) => {
    if (isStaffRestricted) return;
    const cloudUser = getActiveCloudUser();
    if (!cloudUser || !db) return;
    syncToFirestore(
      'shop_profiles',
      SHARED_SHOP_ID,
      {
        shopName: profile.shopName.trim().slice(0, 120),
        tagline: (profile.tagline || '').trim().slice(0, 200),
        address: (profile.address || '').trim().slice(0, 300),
        phone: (profile.phone || '').trim().slice(0, 40),
        gstin: (profile.gstin || '').trim().slice(0, 32),
        upiId: (profile.upiId || '').trim().slice(0, 120),
        receiptFooter: (profile.receiptFooter || '').trim().slice(0, 240),
        instagramHandle: (profile.instagramHandle || '').trim().slice(0, 80),
        instagramUrl: (profile.instagramUrl || '').trim().slice(0, 300),
        updatedAt: new Date().toISOString(),
        shopId: SHARED_SHOP_ID,
        createdBy: getActorEmail()
      },
      OperationType.WRITE
    );
  };

  const updateShopUpiId = (upiId: string) => {
    if (isStaffRestricted) return;
    const cleaned = upiId.trim().slice(0, 100);
    setShopUpiIdState(cleaned);
    const nextProfile = { ...shopProfile, upiId: cleaned };
    setShopProfileState(nextProfile);
    mirrorLocalState('accessories_shop_profile', nextProfile);
    DbRepository.setShopUpiId(cleaned).catch(console.error);
    syncShopProfileToCloud(nextProfile);
  };

  const updateShopProfile = (profile: ShopProfile) => {
    if (isStaffRestricted) return;
    const next: ShopProfile = {
      shopName: (profile.shopName || DEFAULT_SHOP_PROFILE.shopName).trim().slice(0, 100),
      tagline: (profile.tagline || '').trim().slice(0, 140),
      address: (profile.address || '').trim().slice(0, 240),
      phone: (profile.phone || '').trim().slice(0, 40),
      gstin: (profile.gstin || '').trim().toUpperCase().slice(0, 30),
      upiId: (profile.upiId || '').trim().slice(0, 100),
      receiptFooter: (profile.receiptFooter || DEFAULT_SHOP_PROFILE.receiptFooter).trim().slice(0, 160),
      instagramHandle: (profile.instagramHandle || '').trim().slice(0, 80),
      instagramUrl: (profile.instagramUrl || '').trim().slice(0, 300),
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };
    setShopProfileState(next);
    setShopUpiIdState(next.upiId);
    mirrorLocalState('accessories_shop_profile', next);
    DbRepository.setShopProfile(next).catch(console.error);
    syncShopProfileToCloud(next);
  };

  const updateBrandingSettings = (nextBranding: ShopBrandingSettings) => {
    if (isStaffRestricted) return;
    const preservedQuickItems =
      sanitizeQuickRepairItems(nextBranding.quickRepairItems) ??
      brandingSettings.quickRepairItems;
    const cleaned: ShopBrandingSettings = {
      customLogoDataUrl: (nextBranding.customLogoDataUrl || '').trim().slice(0, 180000),
      upiQrImageDataUrl: (nextBranding.upiQrImageDataUrl || '').trim().slice(0, 260000),
      authorizedSignatureName:
        (nextBranding.authorizedSignatureName || '').trim().slice(0, 100) ||
        DEFAULT_SHOP_BRANDING.authorizedSignatureName,
      ...(preservedQuickItems !== undefined ? { quickRepairItems: preservedQuickItems } : {}),
      updatedAt: new Date().toISOString(),
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };
    setBrandingSettingsState(cleaned);
    mirrorLocalState('shivaji_shop_branding_settings', cleaned);
    if (preservedQuickItems !== undefined) {
      mirrorLocalState(QUICK_REPAIR_ITEMS_STORAGE_KEY, preservedQuickItems);
    }
    const cloudUser = getActiveCloudUser();
    if (cloudUser && db) {
      syncToFirestore(
        'shop_settings',
        SHARED_SHOP_ID,
        {
          customLogoDataUrl: cleaned.customLogoDataUrl,
          upiQrImageDataUrl: cleaned.upiQrImageDataUrl,
          authorizedSignatureName: cleaned.authorizedSignatureName,
          updatedAt: cleaned.updatedAt,
          shopId: SHARED_SHOP_ID,
          createdBy: cleaned.createdBy
        },
        OperationType.WRITE
      );
    }
  };

  const updateQuickRepairItems = async (
    nextItems: string[]
  ): Promise<{ cloudSynced: boolean; errorMessage?: string }> => {
    const cleanedList = sanitizeQuickRepairItems(nextItems) ?? [];
    const nowIso = new Date().toISOString();
    const actorEmail = getActorEmail();

    mirrorLocalState(QUICK_REPAIR_ITEMS_STORAGE_KEY, cleanedList);
    setBrandingSettingsState((prev) => {
      const updated: ShopBrandingSettings = {
        ...prev,
        quickRepairItems: cleanedList,
        updatedAt: nowIso
      };
      mirrorLocalState('shivaji_shop_branding_settings', updated);
      return updated;
    });

    const cloudUser = getActiveCloudUser();
    if (isStaffRestricted || !cloudUser || !db || !authRole) {
      return { cloudSynced: false };
    }

    try {
      const sigName =
        (brandingSettings.authorizedSignatureName || '').trim().slice(0, 100) ||
        DEFAULT_SHOP_BRANDING.authorizedSignatureName;
      await setDoc(
        doc(db, 'shop_settings', SHARED_SHOP_ID),
        cleanFirestoreData({
          authorizedSignatureName: sigName,
          quickRepairItems: cleanedList,
          updatedAt: nowIso,
          shopId: SHARED_SHOP_ID,
          userId: cloudUser.uid,
          createdBy: actorEmail
        }),
        { merge: true }
      );
      return { cloudSynced: true };
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      if (code === 'permission-denied') {
        return {
          cloudSynced: false,
          errorMessage: 'Saved on this device. Publish updated Firestore Rules to sync quick items across devices.'
        };
      }
      return {
        cloudSynced: false,
        errorMessage: 'Saved on this device (cloud sync will retry when online).'
      };
    }
  };

  // =========================================================================
  // ACTIONS: MOBILE REPAIR JOB CARDS
  // =========================================================================

  const sanitizeJobParts = (parts?: RepairJob['partsUsed']): NonNullable<RepairJob['partsUsed']> => {
    if (!Array.isArray(parts)) return [];
    const merged = new Map<string, NonNullable<RepairJob['partsUsed']>[number]>();
    parts.slice(0, 25).forEach((p) => {
      if (!p || !p.productId) return;
      const qty = Math.max(1, Math.round(Number(p.quantity) || 1));
      const existing = merged.get(p.productId);
      if (existing) {
        existing.quantity += qty;
      } else {
        merged.set(p.productId, {
          productId: String(p.productId).slice(0, 100),
          productName: String(p.productName || 'Spare Part').trim().slice(0, 160),
          categoryKey: String(p.categoryKey || 'other').slice(0, 80),
          quantity: qty,
          unitPrice: Math.max(0, Number(p.unitPrice) || 0),
          costPrice: Math.max(0, Number(p.costPrice) || 0)
        });
      }
    });
    return Array.from(merged.values());
  };

  /**
   * Computes net inventory quantity delta when RepairJob parts or status change.
   * Positive delta => deduct from inventory stock.
   * Negative delta => restore back to inventory stock (e.g. part removed or job Cancelled).
   */
  const applyRepairPartsStockDelta = (
    prevParts: RepairJob['partsUsed'] | undefined,
    prevStatus: RepairJob['status'] | null,
    nextParts: RepairJob['partsUsed'] | undefined,
    nextStatus: RepairJob['status'] | null
  ) => {
    const heldMap = (parts: RepairJob['partsUsed'] | undefined, status: RepairJob['status'] | null) => {
      const m = new Map<string, number>();
      if (!status || status === 'Cancelled' || !Array.isArray(parts)) return m;
      parts.forEach((p) => {
        if (!p?.productId) return;
        const qty = Math.max(0, Math.round(Number(p.quantity) || 0));
        if (qty > 0) m.set(p.productId, (m.get(p.productId) || 0) + qty);
      });
      return m;
    };

    const oldHeld = heldMap(prevParts, prevStatus);
    const newHeld = heldMap(nextParts, nextStatus);
    const allProductIds = new Set<string>([...oldHeld.keys(), ...newHeld.keys()]);

    const deltaByProductId = new Map<string, number>();
    allProductIds.forEach((pid) => {
      const delta = (newHeld.get(pid) || 0) - (oldHeld.get(pid) || 0);
      if (delta !== 0) deltaByProductId.set(pid, delta);
    });

    if (deltaByProductId.size === 0) return;

    const updatedProductsMap = new Map<string, Product>();
    products.forEach((p) => {
      const delta = deltaByProductId.get(p.id);
      if (!delta) return;
      const nextQty = Math.max(0, (Number(p.quantity) || 0) - delta);
      if (nextQty === p.quantity) return;
      updatedProductsMap.set(p.id, { ...p, quantity: nextQty });
    });

    if (updatedProductsMap.size === 0) return;

    setProducts((prev) => {
      const next = prev.map((p) => updatedProductsMap.get(p.id) || p);
      mirrorLocalState('accessories_products', next);
      return next;
    });

    updatedProductsMap.forEach((updatedProd) => {
      DbRepository.saveProduct(updatedProd).catch(console.error);
      syncToFirestore('products', updatedProd.id, updatedProd, OperationType.UPDATE);
    });
  };

  const addRepairJob = (
    jobInput: Omit<RepairJob, 'id' | 'jobToken' | 'createdAt' | 'updatedAt'>
  ): RepairJob => {
    const now = new Date().toISOString();
    const maxTokenNum = repairJobs.reduce((max, j) => {
      const m = j.jobToken.match(/(\d+)$/);
      const num = m ? parseInt(m[1], 10) : 1000;
      return Math.max(max, isNaN(num) ? 1000 : num);
    }, 1000);
    const nextToken = `JOB-${maxTokenNum + 1}`;
    const cleanParts = sanitizeJobParts(jobInput.partsUsed);
    const nextStatus = jobInput.status || 'Pending';

    const newJob: RepairJob = {
      id: `job_${Math.random().toString(36).substring(2, 10)}`,
      jobToken: nextToken,
      customerName: jobInput.customerName.trim().slice(0, 150),
      customerPhone: (jobInput.customerPhone || '').trim().slice(0, 40),
      deviceBrand: jobInput.deviceBrand.trim().slice(0, 80),
      deviceModel: jobInput.deviceModel.trim().slice(0, 120),
      imeiOrSerial: (jobInput.imeiOrSerial || '').trim().slice(0, 80),
      passcodeNote: (jobInput.passcodeNote || '').trim().slice(0, 80),
      problemDescription: jobInput.problemDescription.trim().slice(0, 500),
      accessoriesReceived: (jobInput.accessoriesReceived || []).slice(0, 10),
      partsUsed: cleanParts,
      linkedFrpRecordId: (jobInput.linkedFrpRecordId || '').trim().slice(0, 100),
      linkedFrpTokenNo: (jobInput.linkedFrpTokenNo || '').trim().slice(0, 64),
      estimatedCost: Math.max(0, Number(jobInput.estimatedCost) || 0),
      advancePaid: Math.max(0, Number(jobInput.advancePaid) || 0),
      advanceMode: jobInput.advanceMode || 'Cash',
      finalCost: Math.max(0, Number(jobInput.finalCost) || Number(jobInput.estimatedCost) || 0),
      status: nextStatus,
      technicianName: (jobInput.technicianName || '').trim().slice(0, 120),
      technicianNotes: (jobInput.technicianNotes || '').trim().slice(0, 600),
      expectedDeliveryDate: (jobInput.expectedDeliveryDate || '').trim().slice(0, 32),
      deliveredAt: jobInput.deliveredAt || '',
      billedTransactionId: jobInput.billedTransactionId || '',
      createdAt: now,
      updatedAt: now,
      shopId: SHARED_SHOP_ID,
      createdBy: getActorEmail()
    };

    if (cleanParts.length > 0) {
      applyRepairPartsStockDelta([], null, cleanParts, nextStatus);
    }

    setRepairJobs((prev) => {
      const next = [newJob, ...prev];
      mirrorLocalState('accessories_repair_jobs', next);
      return next;
    });
    DbRepository.saveRepairJob(newJob).catch(console.error);
    syncToFirestore('repair_jobs', newJob.id, newJob, OperationType.CREATE);

    return newJob;
  };

  const updateRepairJob = (id: string, updates: Partial<RepairJob>) => {
    if (!id) return;
    const now = new Date().toISOString();
    const existing = repairJobs.find((j) => j.id === id);
    if (!existing) return;

    const nextParts =
      updates.partsUsed !== undefined
        ? sanitizeJobParts(updates.partsUsed)
        : existing.partsUsed || [];
    const nextStatus = updates.status !== undefined ? updates.status : existing.status;

    const updatedJob: RepairJob = {
      ...existing,
      ...updates,
      id,
      customerName: (updates.customerName !== undefined ? updates.customerName : existing.customerName).trim().slice(0, 150),
      customerPhone: (updates.customerPhone !== undefined ? updates.customerPhone : existing.customerPhone).trim().slice(0, 40),
      deviceBrand: (updates.deviceBrand !== undefined ? updates.deviceBrand : existing.deviceBrand).trim().slice(0, 80),
      deviceModel: (updates.deviceModel !== undefined ? updates.deviceModel : existing.deviceModel).trim().slice(0, 120),
      problemDescription: (updates.problemDescription !== undefined ? updates.problemDescription : existing.problemDescription).trim().slice(0, 500),
      accessoriesReceived: (updates.accessoriesReceived !== undefined ? updates.accessoriesReceived : (existing.accessoriesReceived || [])).slice(0, 10),
      partsUsed: nextParts,
      linkedFrpRecordId: (updates.linkedFrpRecordId !== undefined ? updates.linkedFrpRecordId : (existing.linkedFrpRecordId || '')).trim().slice(0, 100),
      linkedFrpTokenNo: (updates.linkedFrpTokenNo !== undefined ? updates.linkedFrpTokenNo : (existing.linkedFrpTokenNo || '')).trim().slice(0, 64),
      estimatedCost: Math.max(0, Number(updates.estimatedCost !== undefined ? updates.estimatedCost : existing.estimatedCost) || 0),
      advancePaid: Math.max(0, Number(updates.advancePaid !== undefined ? updates.advancePaid : existing.advancePaid) || 0),
      finalCost: Math.max(0, Number(updates.finalCost !== undefined ? updates.finalCost : existing.finalCost) || 0),
      status: nextStatus,
      updatedAt: now
    };

    // Apply live stock delta if parts list or Cancelled status changed
    applyRepairPartsStockDelta(existing.partsUsed, existing.status, nextParts, nextStatus);

    setRepairJobs((prev) => {
      const next = prev.map((j) => (j.id === id ? updatedJob : j));
      mirrorLocalState('accessories_repair_jobs', next);
      return next;
    });
    DbRepository.saveRepairJob(updatedJob).catch(console.error);
    syncToFirestore('repair_jobs', id, updatedJob, OperationType.UPDATE);
  };

  const deleteRepairJob = (id: string) => {
    if (isStaffRestricted || !id) return;
    const existing = repairJobsRef.current.find((j) => j.id === id) || null;
    if (!existing && deletedRepairJobIdsRef.current.has(id)) return;

    // Snapshot & optimistically revert held parts stock without writing SQLite/Firestore until commit
    const previousProductsById = new Map<string, Product>();
    const revertedProducts: Product[] = [];
    if (existing && existing.status !== 'Delivered' && existing.status !== 'Cancelled' && existing.partsUsed?.length) {
      const restoreQtyByPid = new Map<string, number>();
      existing.partsUsed.forEach((part) => {
        if (!part?.productId) return;
        const qty = Math.max(0, Math.round(Number(part.quantity) || 0));
        if (qty > 0) {
          restoreQtyByPid.set(part.productId, (restoreQtyByPid.get(part.productId) || 0) + qty);
        }
      });

      if (restoreQtyByPid.size > 0) {
        const nowIso = new Date().toISOString();
        const nextProducts = productsRef.current.map((p) => {
          const restoreQty = restoreQtyByPid.get(p.id);
          if (!restoreQty) return p;
          previousProductsById.set(p.id, p);
          const updated: Product = {
            ...p,
            quantity: Math.max(0, (Number(p.quantity) || 0) + restoreQty),
            lastUpdated: nowIso
          };
          revertedProducts.push(updated);
          return updated;
        });
        if (revertedProducts.length > 0) {
          productsRef.current = nextProducts;
          mirrorLocalState('accessories_products', nextProducts);
          setProducts(nextProducts);
        }
      }
    }

    stagingDeletedRepairJobIdsRef.current.add(id);

    const nextJobs = repairJobsRef.current.filter((j) => j.id !== id);
    repairJobsRef.current = nextJobs;
    mirrorLocalState('accessories_repair_jobs', nextJobs);
    setRepairJobs(nextJobs);

    const label = existing ? `${existing.customerName} (${existing.deviceModel})` : 'Repair Job';
    scheduleUndoableDelete({
      message: `Deleted repair job ${label}`,
      undo: () => {
        stagingDeletedRepairJobIdsRef.current.delete(id);

        if (previousProductsById.size > 0) {
          const restoredProds = productsRef.current.map((p) => previousProductsById.get(p.id) || p);
          productsRef.current = restoredProds;
          mirrorLocalState('accessories_products', restoredProds);
          setProducts(restoredProds);
        }

        if (existing && !repairJobsRef.current.some((j) => j.id === existing.id)) {
          const restoredJobs = [existing, ...repairJobsRef.current].sort(
            (a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt)
          );
          repairJobsRef.current = restoredJobs;
          mirrorLocalState('accessories_repair_jobs', restoredJobs);
          setRepairJobs(restoredJobs);
        }
      },
      commit: () => {
        stagingDeletedRepairJobIdsRef.current.delete(id);
        markDeletedIds(deletedRepairJobIdsRef, 'ap_deleted_repair_job_ids', [id]);

        if (revertedProducts.length > 0) {
          revertedProducts.forEach((updatedProd) => {
            DbRepository.saveProduct(updatedProd).catch(console.error);
            writeProductToFirestore(updatedProd, OperationType.UPDATE);
          });
          triggerOrQueueSheetBackup('inventory');
        }

        DbRepository.deleteRepairJob(id).catch(console.error);
        removeFromFirestore('repair_jobs', id);
        refreshDbStats();
      }
    });
  };

  // =========================================================================
  // BACKUP & RESTORE UTILITIES
  // =========================================================================

  const createManualSnapshot = async (label?: string) => {
    const snap = await createLocalSnapshot(
      label || `Manual Local Snapshot - ${new Date().toLocaleTimeString('en-IN')}`,
      {
        categories,
        products,
        transactions,
        frpRecords,
        khataParties,
        khataEntries,
        shopExpenses,
        gallaClosings,
        repairJobs,
        shopProfile
      },
      false
    );
    await refreshDbStats();
    return snap;
  };

  // Automatic Daily Local Snapshot in IndexedDB (runs once per local calendar day when non-empty)
  useEffect(() => {
    if (!isDbInitialized) return;
    const totalRecords =
      products.length +
      transactions.length +
      frpRecords.length +
      khataParties.length +
      khataEntries.length +
      repairJobs.length;
    if (totalRecords === 0) return;

    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const storageKey = 'shivaji_last_daily_snapshot_date';
    try {
      if (window.localStorage?.getItem(storageKey) === todayKey) return;
    } catch {}

    const timer = window.setTimeout(() => {
      try {
        window.localStorage?.setItem(storageKey, todayKey);
      } catch {}
      createLocalSnapshot(
        `Daily Auto Backup (${todayKey})`,
        {
          categories: categories,
          products: productsRef.current,
          transactions: transactionsRef.current,
          frpRecords: frpRecordsRef.current,
          khataParties: khataPartiesRef.current,
          khataEntries: khataEntriesRef.current,
          shopExpenses: shopExpensesRef.current,
          gallaClosings: gallaClosings,
          repairJobs: repairJobsRef.current,
          shopProfile
        },
        true
      )
        .then(() => refreshDbStats())
        .catch(() => {});
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [
    isDbInitialized,
    products.length,
    transactions.length,
    frpRecords.length,
    khataParties.length,
    khataEntries.length,
    repairJobs.length,
    categories,
    gallaClosings,
    shopProfile,
    refreshDbStats
  ]);

  const restoreFromSnapshot = async (snapshotId: string) => {
    if (isStaffRestricted) return false;
    const snap = snapshots.find((s) => s.id === snapshotId);
    if (!snap) return false;
    restoreDatabase(
      snap.data.categories,
      snap.data.products,
      snap.data.transactions,
      snap.data.frpRecords,
      snap.data.khataParties,
      snap.data.khataEntries,
      snap.data.shopExpenses,
      snap.data.gallaClosings,
      snap.data.repairJobs,
      snap.data.shopProfile
    );
    return true;
  };

  const restoreFromRecycleBin = async (
    binId: string
  ): Promise<{ ok: boolean; label: string; collection?: RecycleBinCollection }> => {
    if (isStaffRestricted || !binId) return { ok: false, label: '' };
    const item = recycleBinRef.current.find((r) => r.binId === binId);
    if (!item) return { ok: false, label: '' };

    const cloudUser = getActiveCloudUser();
    const clearCloudTombstone = async (colName: string, rawId: string) => {
      if (!db || !cloudUser || !rawId) return;
      const validTombstoneId = /^[a-zA-Z0-9_-]{1,150}$/.test(rawId)
        ? rawId
        : `${colName}_${rawId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
      try {
        await deleteDoc(doc(db, 'deleted_records', validTombstoneId));
      } catch {}
    };

    try {
      if (item.collection === 'products') {
        const prod = item.data as Product;
        unmarkDeletedIds(deletedProductIdsRef, 'ap_deleted_product_ids', [prod.id]);
        const nextProds = [prod, ...productsRef.current.filter((p) => p.id !== prod.id)];
        productsRef.current = nextProds;
        mirrorLocalState('accessories_products', nextProds);
        setProducts(nextProds);
        await DbRepository.saveProduct(prod).catch(console.error);
        await clearCloudTombstone('products', prod.id);
        writeProductToFirestore(prod, OperationType.WRITE);

        if (item.relatedTransactions && item.relatedTransactions.length > 0) {
          const relTxs = item.relatedTransactions as Transaction[];
          unmarkDeletedIds(deletedTxIdsRef, 'ap_deleted_tx_ids', relTxs.map((t) => t.id));
          const existingIds = new Set(transactionsRef.current.map((t) => t.id));
          const toAdd = relTxs.filter((t) => !existingIds.has(t.id));
          if (toAdd.length > 0) {
            const nextTxs = [...toAdd, ...transactionsRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            transactionsRef.current = nextTxs;
            mirrorLocalState('accessories_transactions', nextTxs);
            setTransactions(nextTxs);
            for (const tx of toAdd) {
              if (tx.type === 'sale' || tx.type === 'warranty_claim') {
                DbRepository.recordSaleTransaction(tx, undefined, false).catch(console.error);
              } else {
                DbRepository.recordProcurementTransaction(tx, false).catch(console.error);
              }
              await clearCloudTombstone('transactions', tx.id);
              syncToFirestore('transactions', tx.id, tx, OperationType.WRITE);
            }
          }
        }
      } else if (item.collection === 'transactions') {
        const tx = item.data as Transaction;
        unmarkDeletedIds(deletedTxIdsRef, 'ap_deleted_tx_ids', [tx.id]);
        const nextTxs = [tx, ...transactionsRef.current.filter((t) => t.id !== tx.id)].sort(
          (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
        );
        transactionsRef.current = nextTxs;
        mirrorLocalState('accessories_transactions', nextTxs);
        setTransactions(nextTxs);
        if (tx.type === 'sale' || tx.type === 'warranty_claim') {
          DbRepository.recordSaleTransaction(tx, undefined, false).catch(console.error);
        } else {
          DbRepository.recordProcurementTransaction(tx, false).catch(console.error);
        }
        await clearCloudTombstone('transactions', tx.id);
        syncToFirestore('transactions', tx.id, tx, OperationType.WRITE);

        if (item.linkedFrpRecord) {
          const frp = item.linkedFrpRecord as FrpRecord;
          unmarkDeletedIds(deletedFrpIdsRef, 'ap_deleted_frp_ids', [frp.id]);
          const nextFrps = [frp, ...frpRecordsRef.current.filter((r) => r.id !== frp.id)].sort(
            (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
          );
          frpRecordsRef.current = nextFrps;
          setFrpRecords(nextFrps);
          DbRepository.saveFrpRecord(frp, false).catch(console.error);
          await clearCloudTombstone('frp_records', frp.id);
          syncToFirestore('frp_records', frp.id, frp, OperationType.WRITE);
        }
        if (item.relatedKhataEntries && item.relatedKhataEntries.length > 0) {
          const entries = item.relatedKhataEntries as KhataEntry[];
          unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', entries.map((e) => e.id));
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toAdd = entries.filter((e) => !existingIds.has(e.id));
          if (toAdd.length > 0) {
            const nextEntries = [...toAdd, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = nextEntries;
            mirrorLocalState('accessories_khata_entries', nextEntries);
            setKhataEntries(nextEntries);
            for (const ke of toAdd) {
              DbRepository.saveKhataEntry(ke).catch(console.error);
              await clearCloudTombstone('khata_entries', ke.id);
              syncToFirestore('khata_entries', ke.id, ke, OperationType.WRITE);
            }
          }
        }
      } else if (item.collection === 'frp_records') {
        const frp = item.data as FrpRecord;
        unmarkDeletedIds(deletedFrpIdsRef, 'ap_deleted_frp_ids', [frp.id]);
        const nextFrps = [frp, ...frpRecordsRef.current.filter((r) => r.id !== frp.id)].sort(
          (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
        );
        frpRecordsRef.current = nextFrps;
        setFrpRecords(nextFrps);
        DbRepository.saveFrpRecord(frp, false).catch(console.error);
        await clearCloudTombstone('frp_records', frp.id);
        syncToFirestore('frp_records', frp.id, frp, OperationType.WRITE);

        if (item.relatedTransactions && item.relatedTransactions.length > 0) {
          const relTxs = item.relatedTransactions as Transaction[];
          unmarkDeletedIds(deletedTxIdsRef, 'ap_deleted_tx_ids', relTxs.map((t) => t.id));
          const existingIds = new Set(transactionsRef.current.map((t) => t.id));
          const toAdd = relTxs.filter((t) => !existingIds.has(t.id));
          if (toAdd.length > 0) {
            const nextTxs = [...toAdd, ...transactionsRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            transactionsRef.current = nextTxs;
            mirrorLocalState('accessories_transactions', nextTxs);
            setTransactions(nextTxs);
            for (const tx of toAdd) {
              DbRepository.recordSaleTransaction(tx, undefined, false).catch(console.error);
              await clearCloudTombstone('transactions', tx.id);
              syncToFirestore('transactions', tx.id, tx, OperationType.WRITE);
            }
          }
        }
        if (item.relatedKhataEntries && item.relatedKhataEntries.length > 0) {
          const entries = item.relatedKhataEntries as KhataEntry[];
          unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', entries.map((e) => e.id));
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toAdd = entries.filter((e) => !existingIds.has(e.id));
          if (toAdd.length > 0) {
            const nextEntries = [...toAdd, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = nextEntries;
            mirrorLocalState('accessories_khata_entries', nextEntries);
            setKhataEntries(nextEntries);
            for (const ke of toAdd) {
              DbRepository.saveKhataEntry(ke).catch(console.error);
              await clearCloudTombstone('khata_entries', ke.id);
              syncToFirestore('khata_entries', ke.id, ke, OperationType.WRITE);
            }
          }
        }
      } else if (item.collection === 'khata_parties') {
        const party = item.data as KhataParty;
        unmarkDeletedIds(deletedKhataPartyIdsRef, 'ap_deleted_khata_party_ids', [party.id]);
        const nextParties = [party, ...khataPartiesRef.current.filter((p) => p.id !== party.id)].sort(
          (a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt)
        );
        khataPartiesRef.current = nextParties;
        mirrorLocalState('accessories_khata_parties', nextParties);
        setKhataParties(nextParties);
        DbRepository.saveKhataParty(party).catch(console.error);
        await clearCloudTombstone('khata_parties', party.id);
        syncToFirestore('khata_parties', party.id, party, OperationType.WRITE);

        if (item.relatedKhataEntries && item.relatedKhataEntries.length > 0) {
          const entries = item.relatedKhataEntries as KhataEntry[];
          unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', entries.map((e) => e.id));
          const existingIds = new Set(khataEntriesRef.current.map((e) => e.id));
          const toAdd = entries.filter((e) => !existingIds.has(e.id));
          if (toAdd.length > 0) {
            const nextEntries = [...toAdd, ...khataEntriesRef.current].sort(
              (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
            );
            khataEntriesRef.current = nextEntries;
            mirrorLocalState('accessories_khata_entries', nextEntries);
            setKhataEntries(nextEntries);
            for (const ke of toAdd) {
              DbRepository.saveKhataEntry(ke).catch(console.error);
              await clearCloudTombstone('khata_entries', ke.id);
              syncToFirestore('khata_entries', ke.id, ke, OperationType.WRITE);
            }
          }
        }
      } else if (item.collection === 'khata_entries') {
        const entry = item.data as KhataEntry;
        unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', [entry.id]);
        const nextEntries = [entry, ...khataEntriesRef.current.filter((e) => e.id !== entry.id)].sort(
          (a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date)
        );
        khataEntriesRef.current = nextEntries;
        mirrorLocalState('accessories_khata_entries', nextEntries);
        setKhataEntries(nextEntries);
        DbRepository.saveKhataEntry(entry).catch(console.error);
        await clearCloudTombstone('khata_entries', entry.id);
        syncToFirestore('khata_entries', entry.id, entry, OperationType.WRITE);
      }

      const nextBin = recycleBinRef.current.filter((r) => r.binId !== binId);
      recycleBinRef.current = nextBin;
      setRecycleBin(nextBin);
      await saveRecycleBin(nextBin);
      refreshDbStats();
      return { ok: true, label: item.label, collection: item.collection };
    } catch (err) {
      console.error('Recycle bin restore error:', err);
      return { ok: false, label: item.label, collection: item.collection };
    }
  };

  const permanentlyDeleteFromRecycleBin = async (binId: string) => {
    if (isStaffRestricted || !binId) return false;
    const nextBin = recycleBinRef.current.filter((r) => r.binId !== binId);
    recycleBinRef.current = nextBin;
    setRecycleBin(nextBin);
    await saveRecycleBin(nextBin);
    return true;
  };

  const removeSnapshot = async (snapshotId: string) => {
    if (isStaffRestricted) return false;
    const success = await deleteLocalSnapshot(snapshotId);
    await refreshDbStats();
    return success;
  };

  const exportLocalBackup = (storeName?: string) => {
    DbRepository.exportSafeJsonBackup(storeName);
  };

  const exportEncryptedBackup = async (passphrase: string) => {
    return DbRepository.exportEncryptedDatabaseBackup(passphrase);
  };

  const restoreEncryptedBackup = async (encryptedData: string, passphrase: string) => {
    if (isStaffRestricted) return false;
    const ok = await DbRepository.restoreFromEncryptedBackup(encryptedData, passphrase);
    if (ok) {
      const dbCats = await DbRepository.getCategories();
      const dbProds = await DbRepository.getProducts();
      const dbTxs = await DbRepository.getTransactions();
      const dbFrp = await DbRepository.getFrpRecords();
      const dbParties = await DbRepository.getKhataParties();
      const dbEntries = await DbRepository.getKhataEntries();
      const dbExps = await DbRepository.getShopExpenses();
      const dbClosings = await DbRepository.getGallaClosings();
      const dbJobs = await DbRepository.getRepairJobs();
      const dbProfile = await DbRepository.getShopProfile();
      setCategories(dbCats);
      productsRef.current = dbProds;
      setProducts(dbProds);
      unmarkDeletedIds(deletedProductIdsRef, 'ap_deleted_product_ids', dbProds.map((p) => p.id));
      unmarkDeletedIds(deletedTxIdsRef, 'ap_deleted_tx_ids', dbTxs.map((t) => t.id));
      unmarkDeletedIds(deletedFrpIdsRef, 'ap_deleted_frp_ids', dbFrp.map((r) => r.id));
      unmarkDeletedIds(deletedKhataPartyIdsRef, 'ap_deleted_khata_party_ids', dbParties.map((p) => p.id));
      unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', dbEntries.map((e) => e.id));
      unmarkDeletedIds(deletedExpenseIdsRef, 'ap_deleted_expense_ids', dbExps.map((ex) => ex.id));
      unmarkDeletedIds(deletedRepairJobIdsRef, 'ap_deleted_repair_job_ids', dbJobs.map((rj) => rj.id));
      transactionsRef.current = dbTxs;
      frpRecordsRef.current = dbFrp;
      khataPartiesRef.current = dbParties;
      khataEntriesRef.current = dbEntries;
      shopExpensesRef.current = dbExps;
      repairJobsRef.current = dbJobs;
      setTransactions(dbTxs);
      setFrpRecords(dbFrp);
      setKhataParties(dbParties);
      setKhataEntries(dbEntries);
      setShopExpenses(dbExps);
      setGallaClosings(dbClosings);
      setRepairJobs(dbJobs);
      setShopProfileState(dbProfile);
      setShopUpiIdState(dbProfile.upiId || '');
      await refreshDbStats();
    }
    return ok;
  };

  const checkDbIntegrity = async () => {
    return sqliteDb.checkIntegrity();
  };

  const updateAutoBackupSchedule = async (config: AutoBackupConfig) => {
    setAutoBackupConfigState(config);
    await DbRepository.setAutoBackupConfig(config);
  };

  const restoreDatabase = (
    newCategories?: Category[], 
    newProducts?: Product[], 
    newTransactions?: Transaction[],
    newFrpRecords?: FrpRecord[],
    newKhataParties?: KhataParty[],
    newKhataEntries?: KhataEntry[],
    newShopExpenses?: ShopExpense[],
    newGallaClosings?: GallaClosing[],
    newRepairJobs?: RepairJob[],
    newShopProfile?: ShopProfile
  ): boolean => {
    if (isStaffRestricted) return false;
    try {
      if (newCategories && Array.isArray(newCategories) && newCategories.length > 0) {
        setCategories((prev) => {
          const merged = [...newCategories];
          prev.forEach((existing) => {
            if (existing?.key && !merged.some((c) => c.key === existing.key)) {
              merged.push(existing);
            }
          });
          const finalCats = ensureDefaultCategories(merged);
          mirrorLocalState('accessories_categories', finalCats);
          finalCats.forEach(c => DbRepository.saveCategory(c).catch(console.error));
          return finalCats;
        });
      }
      if (newProducts && Array.isArray(newProducts)) {
        unmarkDeletedIds(deletedProductIdsRef, 'ap_deleted_product_ids', newProducts.map((p) => p.id));
        productsRef.current = newProducts;
        setProducts(newProducts);
        mirrorLocalState('accessories_products', newProducts);
        newProducts.forEach(p => DbRepository.saveProduct(p).catch(console.error));
      }
      if (newTransactions && Array.isArray(newTransactions)) {
        unmarkDeletedIds(deletedTxIdsRef, 'ap_deleted_tx_ids', newTransactions.map((t) => t.id));
        transactionsRef.current = newTransactions;
        setTransactions(newTransactions);
        mirrorLocalState('accessories_transactions', newTransactions);
        newTransactions.forEach(t => {
          if (t.type === 'sale' || t.type === 'warranty_claim') DbRepository.recordSaleTransaction(t, undefined, false).catch(console.error);
          else DbRepository.recordProcurementTransaction(t, false).catch(console.error);
        });
      }
      if (newFrpRecords && Array.isArray(newFrpRecords)) {
        unmarkDeletedIds(deletedFrpIdsRef, 'ap_deleted_frp_ids', newFrpRecords.map((f) => f.id));
        frpRecordsRef.current = newFrpRecords;
        setFrpRecords(newFrpRecords);
        newFrpRecords.forEach(f => DbRepository.saveFrpRecord(f, false).catch(console.error));
      }
      if (newKhataParties && Array.isArray(newKhataParties)) {
        unmarkDeletedIds(deletedKhataPartyIdsRef, 'ap_deleted_khata_party_ids', newKhataParties.map((kp) => kp.id));
        khataPartiesRef.current = newKhataParties;
        setKhataParties(newKhataParties);
        mirrorLocalState('accessories_khata_parties', newKhataParties);
        newKhataParties.forEach(kp => DbRepository.saveKhataParty(kp).catch(console.error));
      }
      if (newKhataEntries && Array.isArray(newKhataEntries)) {
        unmarkDeletedIds(deletedKhataEntryIdsRef, 'ap_deleted_khata_entry_ids', newKhataEntries.map((ke) => ke.id));
        khataEntriesRef.current = newKhataEntries;
        setKhataEntries(newKhataEntries);
        mirrorLocalState('accessories_khata_entries', newKhataEntries);
        newKhataEntries.forEach(ke => DbRepository.saveKhataEntry(ke).catch(console.error));
      }
      if (newShopExpenses && Array.isArray(newShopExpenses)) {
        unmarkDeletedIds(deletedExpenseIdsRef, 'ap_deleted_expense_ids', newShopExpenses.map((ex) => ex.id));
        shopExpensesRef.current = newShopExpenses;
        setShopExpenses(newShopExpenses);
        mirrorLocalState('accessories_shop_expenses', newShopExpenses);
        newShopExpenses.forEach(ex => DbRepository.saveShopExpense(ex).catch(console.error));
      }
      if (newGallaClosings && Array.isArray(newGallaClosings)) {
        setGallaClosings(newGallaClosings);
        mirrorLocalState('accessories_galla_closings', newGallaClosings);
        newGallaClosings.forEach(gc => DbRepository.saveGallaClosing(gc).catch(console.error));
      }
      if (newRepairJobs && Array.isArray(newRepairJobs)) {
        unmarkDeletedIds(deletedRepairJobIdsRef, 'ap_deleted_repair_job_ids', newRepairJobs.map((rj) => rj.id));
        repairJobsRef.current = newRepairJobs;
        setRepairJobs(newRepairJobs);
        mirrorLocalState('accessories_repair_jobs', newRepairJobs);
        newRepairJobs.forEach(rj => DbRepository.saveRepairJob(rj).catch(console.error));
      }
      if (newShopProfile && typeof newShopProfile === 'object') {
        const mergedProfile = { ...DEFAULT_SHOP_PROFILE, ...newShopProfile };
        setShopProfileState(mergedProfile);
        setShopUpiIdState(mergedProfile.upiId || '');
        mirrorLocalState('accessories_shop_profile', mergedProfile);
        DbRepository.setShopProfile(mergedProfile).catch(console.error);
      }

      markAsSynced();
      refreshDbStats();
      return true;
    } catch (err) {
      console.error("Database restoration error:", err);
      return false;
    }
  };

  // Non-destructive cloud-to-local merge: NEVER overwrites unsynced local items or newer local edits
  const mergeCloudData = useCallback((
    cloudCategories?: Category[],
    cloudProducts?: Product[],
    cloudTransactions?: Transaction[],
    cloudFrpRecords?: FrpRecord[],
    cloudKhataParties?: KhataParty[],
    cloudKhataEntries?: KhataEntry[],
    cloudShopExpenses?: ShopExpense[],
    cloudGallaClosings?: GallaClosing[],
    cloudRepairJobs?: RepairJob[],
    cloudShopProfile?: ShopProfile | null
  ): boolean => {
    try {
      let deletedKeys = new Set<string>();
      try {
        const rawDel = window.localStorage?.getItem('ap_deleted_category_keys');
        if (rawDel) {
          const parsed = JSON.parse(rawDel);
          if (Array.isArray(parsed)) deletedKeys = new Set(parsed);
        }
      } catch {}

      const preferCloudOnEqualTs = fbFromCache === false;

      if (cloudCategories && cloudCategories.length > 0) {
        setCategories((prev) => {
          const next = [...prev];
          const toSave: Category[] = [];
          cloudCategories.forEach((fc) => {
            if (!fc?.key || !fc?.name || deletedKeys.has(fc.key)) return;
            const existingIdx = next.findIndex((lc) => lc.key === fc.key);
            if (existingIdx === -1) {
              next.push(fc);
              toSave.push(fc);
            } else if (preferCloudOnEqualTs) {
              const lc = next[existingIdx];
              const isDiff =
                lc.name !== fc.name ||
                lc.icon !== fc.icon ||
                lc.gradientFrom !== fc.gradientFrom ||
                lc.gradientTo !== fc.gradientTo ||
                JSON.stringify(lc.subTags || []) !== JSON.stringify(fc.subTags || []) ||
                Boolean(lc.isServiceOnly) !== Boolean(fc.isServiceOnly) ||
                (lc.sortOrder ?? 99) !== (fc.sortOrder ?? 99);
              if (isDiff) {
                next[existingIdx] = fc;
                toSave.push(fc);
              }
            }
          });
          if (toSave.length === 0) return prev;
          const finalCats = ensureDefaultCategories(next);
          mirrorLocalState('accessories_categories', finalCats);
          toSave.forEach((c) => DbRepository.saveCategory(c).catch(console.error));
          return finalCats;
        });
      }

      if (cloudProducts && cloudProducts.length > 0) {
        const safeCloudProducts = cloudProducts.filter((p) => !isRecordDeleted('products', p.id));
        if (safeCloudProducts.length > 0) {
          setProducts((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudProducts,
              (p) => parseTimestampMs(p.lastUpdated),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.quantity !== b.quantity ||
                  a.purchaseCost !== b.purchaseCost ||
                  a.recommendedSellPrice !== b.recommendedSellPrice ||
                  (a.minSellPrice ?? null) !== (b.minSellPrice ?? null) ||
                  a.name !== b.name ||
                  a.categoryKey !== b.categoryKey ||
                  (a.subTag || '') !== (b.subTag || '') ||
                  (a.warrantyMonths || 0) !== (b.warrantyMonths || 0) ||
                  (a.defectiveQuantity || 0) !== (b.defectiveQuantity || 0) ||
                  (a.boxCode || '') !== (b.boxCode || '') ||
                  (a.glassType || '') !== (b.glassType || '') ||
                  (a.compatibleModels || '') !== (b.compatibleModels || '')
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            productsRef.current = merged;
            mirrorLocalState('accessories_products', merged);
            addedOrUpdatedFromSecondary.forEach((p) => DbRepository.saveProduct(p).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudTransactions && cloudTransactions.length > 0) {
        const safeCloudTransactions = cloudTransactions.filter((t) => {
          if (isRecordDeleted('transactions', t.id)) {
            return false;
          }
          const linkedFrpId =
            t.frpRecordId || (t.id.startsWith('tx_frp_') ? t.id.slice('tx_frp_'.length) : '');
          if (linkedFrpId && isRecordDeleted('frp_records', linkedFrpId)) {
            return false;
          }
          return true;
        });
        if (safeCloudTransactions.length > 0) {
          setTransactions((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudTransactions,
              (t) => parseTimestampMs(t.date),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.unitPrice !== b.unitPrice ||
                  a.quantity !== b.quantity ||
                  a.productName !== b.productName ||
                  (a.paymentMode || '') !== (b.paymentMode || '') ||
                  (a.notes || '') !== (b.notes || '') ||
                  (a.customerName || '') !== (b.customerName || '') ||
                  (a.customerPhone || '') !== (b.customerPhone || '') ||
                  (a.warrantyMonths || 0) !== (b.warrantyMonths || 0) ||
                  (a.warrantyExpiry || '') !== (b.warrantyExpiry || '')
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            transactionsRef.current = merged;
            mirrorLocalState('accessories_transactions', merged);
            addedOrUpdatedFromSecondary.forEach((t) => {
              if (t.type === 'sale' || t.type === 'warranty_claim') {
                DbRepository.recordSaleTransaction(t, undefined, false).catch(console.error);
              } else {
                DbRepository.recordProcurementTransaction(t, false).catch(console.error);
              }
            });
            return merged;
          });
        }
      }

      if (cloudFrpRecords && cloudFrpRecords.length > 0) {
        const safeCloudFrpRecords = cloudFrpRecords.filter((r) => !isRecordDeleted('frp_records', r.id));
        if (safeCloudFrpRecords.length > 0) {
          const latestSheet = safeCloudFrpRecords.find((r) => isRemoteHttpUrl(r.sheetUrl))?.sheetUrl;
          if (latestSheet) {
            saveCachedFrpSheetUrl(latestSheet);
          }
          setFrpRecords((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudFrpRecords,
              (r) => parseTimestampMs(r.date),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.paymentMode !== b.paymentMode ||
                  a.charge !== b.charge ||
                  a.status !== b.status ||
                  a.customerName !== b.customerName ||
                  (a.customerMobile || '') !== (b.customerMobile || '') ||
                  a.workType !== b.workType ||
                  (a.technicianNotes || '') !== (b.technicianNotes || '') ||
                  a.mobileBrand !== b.mobileBrand ||
                  a.modelName !== b.modelName ||
                  a.imei1 !== b.imei1 ||
                  (a.imei2 || '') !== (b.imei2 || '') ||
                  (a.documentProofType || '') !== (b.documentProofType || '') ||
                  (a.slipDriveUrl || '') !== (b.slipDriveUrl || '') ||
                  (a.docDriveUrl || '') !== (b.docDriveUrl || '') ||
                  (a.fileUrl || '') !== (b.fileUrl || '') ||
                  (a.sheetUrl || '') !== (b.sheetUrl || '') ||
                  (a.driveSyncStatus || '') !== (b.driveSyncStatus || '')
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            frpRecordsRef.current = merged;
            addedOrUpdatedFromSecondary.forEach((f) => DbRepository.saveFrpRecord(f, false).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudKhataParties && cloudKhataParties.length > 0) {
        const safeCloudKhataParties = cloudKhataParties.filter(
          (p) => !isRecordDeleted('khata_parties', p.id)
        );
        if (safeCloudKhataParties.length > 0) {
          setKhataParties((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudKhataParties,
              (p) => parseTimestampMs(p.updatedAt),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.name !== b.name ||
                  (a.phone || '') !== (b.phone || '') ||
                  a.partyType !== b.partyType ||
                  (a.shopName || '') !== (b.shopName || '') ||
                  (a.address || '') !== (b.address || '') ||
                  (a.notes || '') !== (b.notes || '') ||
                  (a.dueDate || '') !== (b.dueDate || '')
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
            khataPartiesRef.current = merged;
            mirrorLocalState('accessories_khata_parties', merged);
            addedOrUpdatedFromSecondary.forEach((kp) => DbRepository.saveKhataParty(kp).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudKhataEntries && cloudKhataEntries.length > 0) {
        const safeCloudKhataEntries = cloudKhataEntries.filter(
          (e) =>
            !isRecordDeleted('khata_entries', e.id) &&
            !isRecordDeleted('khata_parties', e.partyId)
        );
        if (safeCloudKhataEntries.length > 0) {
          setKhataEntries((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudKhataEntries,
              (e) => parseTimestampMs(e.date),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.amount !== b.amount ||
                  a.entryType !== b.entryType ||
                  (a.paymentMode || '') !== (b.paymentMode || '') ||
                  (a.description || '') !== (b.description || '') ||
                  a.partyId !== b.partyId ||
                  a.partyName !== b.partyName
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            khataEntriesRef.current = merged;
            mirrorLocalState('accessories_khata_entries', merged);
            addedOrUpdatedFromSecondary.forEach((ke) => DbRepository.saveKhataEntry(ke).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudShopExpenses && cloudShopExpenses.length > 0) {
        const safeCloudExpenses = cloudShopExpenses.filter(
          (ex) => !isRecordDeleted('shop_expenses', ex.id)
        );
        if (safeCloudExpenses.length > 0) {
          setShopExpenses((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudExpenses,
              (e) => parseTimestampMs(e.date),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.title !== b.title ||
                  a.category !== b.category ||
                  a.amount !== b.amount ||
                  a.paymentMode !== b.paymentMode ||
                  (a.notes || '') !== (b.notes || '')
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            shopExpensesRef.current = merged;
            mirrorLocalState('accessories_shop_expenses', merged);
            addedOrUpdatedFromSecondary.forEach((ex) => DbRepository.saveShopExpense(ex).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudGallaClosings && cloudGallaClosings.length > 0) {
        setGallaClosings((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudGallaClosings,
            (c) => parseTimestampMs(c.closedAt),
            {
              preferSecondaryOnEqualTs: preferCloudOnEqualTs,
              hasDiff: (a, b) =>
                a.openingCash !== b.openingCash ||
                a.cashSales !== b.cashSales ||
                a.upiSales !== b.upiSales ||
                a.creditSales !== b.creditSales ||
                a.actualCashCounted !== b.actualCashCounted ||
                a.difference !== b.difference ||
                (a.notes || '') !== (b.notes || '')
            }
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
          mirrorLocalState('accessories_galla_closings', merged);
          addedOrUpdatedFromSecondary.forEach((gc) => DbRepository.saveGallaClosing(gc).catch(console.error));
          return merged;
        });
      }

      if (cloudRepairJobs && cloudRepairJobs.length > 0) {
        const safeCloudJobs = cloudRepairJobs.filter((rj) => !isRecordDeleted('repair_jobs', rj.id));
        if (safeCloudJobs.length > 0) {
          setRepairJobs((prev) => {
            const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
              prev,
              safeCloudJobs,
              (j) => parseTimestampMs(j.updatedAt || j.createdAt),
              {
                preferSecondaryOnEqualTs: preferCloudOnEqualTs,
                hasDiff: (a, b) =>
                  a.status !== b.status ||
                  a.finalCost !== b.finalCost ||
                  a.estimatedCost !== b.estimatedCost ||
                  a.advancePaid !== b.advancePaid ||
                  (a.technicianNotes || '') !== (b.technicianNotes || '') ||
                  (a.deliveredAt || '') !== (b.deliveredAt || '') ||
                  (a.billedTransactionId || '') !== (b.billedTransactionId || '') ||
                  a.problemDescription !== b.problemDescription
              }
            );
            if (addedOrUpdatedFromSecondary.length === 0) return prev;
            merged.sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
            repairJobsRef.current = merged;
            mirrorLocalState('accessories_repair_jobs', merged);
            addedOrUpdatedFromSecondary.forEach((rj) => DbRepository.saveRepairJob(rj).catch(console.error));
            return merged;
          });
        }
      }

      if (cloudShopProfile && cloudShopProfile.shopName?.trim()) {
        setShopProfileState((prev) => {
          const isLocalDefault =
            prev.shopName === DEFAULT_SHOP_PROFILE.shopName &&
            !prev.upiId &&
            prev.phone === DEFAULT_SHOP_PROFILE.phone;
          if (!isLocalDefault && !preferCloudOnEqualTs) return prev;
          const mergedProfile: ShopProfile = {
            ...DEFAULT_SHOP_PROFILE,
            ...cloudShopProfile
          };
          const changed =
            prev.shopName !== mergedProfile.shopName ||
            prev.tagline !== mergedProfile.tagline ||
            prev.address !== mergedProfile.address ||
            prev.phone !== mergedProfile.phone ||
            prev.gstin !== mergedProfile.gstin ||
            prev.upiId !== mergedProfile.upiId ||
            prev.receiptFooter !== mergedProfile.receiptFooter ||
            prev.instagramHandle !== mergedProfile.instagramHandle ||
            prev.instagramUrl !== mergedProfile.instagramUrl;
          if (!changed) return prev;
          setShopUpiIdState(mergedProfile.upiId || '');
          mirrorLocalState('accessories_shop_profile', mergedProfile);
          DbRepository.setShopProfile(mergedProfile).catch(console.error);
          return mergedProfile;
        });
      }

      refreshDbStats();
      return true;
    } catch (err) {
      console.error('Non-destructive cloud merge error:', err);
      return false;
    }
  }, [refreshDbStats, isRecordDeleted, fbFromCache]);

  return {
    categories,
    products,
    transactions,
    frpRecords,
    khataParties,
    khataEntries,
    shopExpenses,
    gallaClosings,
    repairJobs,
    shopUpiId,
    shopProfile,
    brandingSettings,
    addProduct,
    updateProduct,
    deleteProduct,
    upsertProductsFromSheet,
    addNewCategory,
    updateCategory,
    deleteCategory,
    addCategorySubTag,
    renameCategorySubTag,
    deleteCategorySubTag,
    addTransaction,
    deleteTransaction,
    clearAllTransactions,
    addFrpRecord,
    updateFrpRecord,
    deleteFrpRecord,
    pendingFrpDriveCount,
    pendingFrpPreviews,
    retryFrpDriveSync,
    uploadFrpSlipToDrive,
    addKhataParty,
    updateKhataParty,
    deleteKhataParty,
    addKhataEntry,
    updateKhataEntry,
    deleteKhataEntry,
    recordCreditSaleToKhata,
    addShopExpense,
    deleteShopExpense,
    saveGallaClosing,
    deleteGallaClosing,
    addRepairJob,
    updateRepairJob,
    deleteRepairJob,
    updateShopUpiId,
    updateShopProfile,
    updateBrandingSettings,
    updateQuickRepairItems,
    restoreDatabase,
    mergeCloudData,
    isSynced,
    isDbInitialized,
    markAsSynced,
    pendingDeletes,
    pendingDeletesCount: pendingDeletes.length,
    pendingWritesCount: pendingWrites.length,
    flushPendingDeletes,
    clearPendingWrites,
    isRecordDeleted,
    // SQLite Desktop Engine & Backup Tools
    isLocalDesktopDB: true,
    isSqliteActive,
    dbStats,
    snapshots,
    autoBackupConfig,
    createManualSnapshot,
    restoreFromSnapshot,
    removeSnapshot,
    exportLocalBackup,
    exportEncryptedBackup,
    restoreEncryptedBackup,
    checkDbIntegrity,
    updateAutoBackupSchedule,
    refreshSnapshots: refreshDbStats,
    recycleBin,
    restoreFromRecycleBin,
    permanentlyDeleteFromRecycleBin
  };
}
