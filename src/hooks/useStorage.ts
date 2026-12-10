import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Product,
  Transaction,
  Category,
  DEFAULT_CATEGORIES,
  FrpRecord,
  KhataParty,
  KhataEntry,
  KhataPaymentMode,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile,
  DEFAULT_SHOP_PROFILE,
  ZeroTrustRole
} from '../types';
import { doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, auth, cleanFirestoreData, handleFirestoreError, OperationType } from '../lib/firebase';
import { SHARED_SHOP_ID, LEGACY_OWNER_UID, resolveActorEmail } from './useFirebase';
import {
  createLocalSnapshot,
  getLocalSnapshots,
  deleteLocalSnapshot,
  LocalSnapshot
} from '../lib/localDb';
import { DbRepository, AutoBackupConfig } from '../services/dbRepository';
import { sqliteDb, DatabaseStats } from '../services/sqliteDb';
import { maskImei } from '../utils/security';

export { cleanFirestoreData };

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
  getTs: (item: T) => number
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
    } else if (getTs(item) > getTs(existing)) {
      map.set(item.id, item);
      addedOrUpdatedFromSecondary.push(item);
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
  authRole?: ZeroTrustRole | null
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
    if (collectionName === 'shop_profiles' && isStaffRestricted) return null;
    const fullDocId =
      collectionName === 'shop_profiles'
        ? SHARED_SHOP_ID
        : docId.startsWith(`${SHARED_SHOP_ID}_`)
          ? docId
          : `${SHARED_SHOP_ID}_${docId}`;
    const actorEmail = getActorEmail();
    const payload = cleanFirestoreData({
      ...data,
      shopId: SHARED_SHOP_ID,
      userId: cloudUser.uid,
      createdBy: data.createdBy || actorEmail
    });
    const writePromise = setDoc(doc(db, collectionName, fullDocId), payload, { merge: true });
    writePromise.catch((err) => {
      handleFirestoreError(err, opType, `${collectionName}/${fullDocId}`);
      onError?.(err);
    });
    return writePromise;
  };

  const removeFromFirestore = (collectionName: string, docId: string): Promise<void> | null => {
    if (isStaffRestricted) return null;
    const cloudUser = getActiveCloudUser();
    if (!db || !cloudUser || !authRole) return null;
    const rawId = docId.startsWith(`${SHARED_SHOP_ID}_`)
      ? docId.slice(`${SHARED_SHOP_ID}_`.length)
      : docId.startsWith(`${LEGACY_OWNER_UID}_`)
        ? docId.slice(`${LEGACY_OWNER_UID}_`.length)
        : docId;
    const fullDocId = `${SHARED_SHOP_ID}_${rawId}`;
    const legacyDocId = `${LEGACY_OWNER_UID}_${rawId}`;
    const deletePromise = deleteDoc(doc(db, collectionName, fullDocId));
    deletePromise.catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${fullDocId}`);
    });
    // Also clean up any legacy Owner-UID copy so deleted legacy items do not reappear on reload
    if (legacyDocId !== fullDocId) {
      deleteDoc(doc(db, collectionName, legacyDocId)).catch(() => {});
    }
    return deletePromise;
  };

  const sanitizeCategoryForCloud = (cat: Category, uid: string) => ({
    name: String(cat.name || 'Category').trim().slice(0, 100) || 'Category',
    key: String(cat.key || '').trim().toLowerCase().slice(0, 80) || 'other',
    icon: String(cat.icon || 'Layers').trim().slice(0, 60) || 'Layers',
    gradientFrom: String(cat.gradientFrom || '#5B8DEF').trim().slice(0, 32) || '#5B8DEF',
    gradientTo: String(cat.gradientTo || '#2DD4BF').trim().slice(0, 32) || '#2DD4BF',
    shopId: SHARED_SHOP_ID,
    userId: String(uid).slice(0, 128),
    createdBy: String(cat.createdBy || getActorEmail()).slice(0, 254)
  });

  const ensureDefaultCategories = (cats: Category[]): Category[] => {
    const merged = [...cats];
    DEFAULT_CATEGORIES.forEach(defaultCat => {
      if (!merged.some(c => c.key === defaultCat.key)) {
        merged.push(defaultCat);
      }
    });
    return merged;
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
  const [products, setProducts] = useState<Product[]>(() => readMirroredArray<Product>('accessories_products'));
  const [transactions, setTransactions] = useState<Transaction[]>(() => readMirroredArray<Transaction>('accessories_transactions'));
  // FRP records contain sensitive Aadhaar/IMEI and stay encrypted in SQLite + Firestore only (NEVER localStorage)
  const [frpRecords, setFrpRecords] = useState<FrpRecord[]>([]);
  const [khataParties, setKhataParties] = useState<KhataParty[]>(() => readMirroredArray<KhataParty>('accessories_khata_parties'));
  const [khataEntries, setKhataEntries] = useState<KhataEntry[]>(() => readMirroredArray<KhataEntry>('accessories_khata_entries'));
  const [shopExpenses, setShopExpenses] = useState<ShopExpense[]>(() => readMirroredArray<ShopExpense>('accessories_shop_expenses'));
  const [gallaClosings, setGallaClosings] = useState<GallaClosing[]>(() => readMirroredArray<GallaClosing>('accessories_galla_closings'));
  const [repairJobs, setRepairJobs] = useState<RepairJob[]>(() => readMirroredArray<RepairJob>('accessories_repair_jobs'));
  const [shopProfile, setShopProfileState] = useState<ShopProfile>(() => readMirroredShopProfile());
  const [shopUpiId, setShopUpiIdState] = useState<string>(() => readMirroredShopProfile().upiId || '');
  const [isDbInitialized, setIsDbInitialized] = useState<boolean>(false);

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

        // 1. Run migration from legacy LocalStorage if needed
        await DbRepository.migrateFromLocalStorageIfFirstRun();
        // Purge any legacy plaintext FRP records containing Aadhaar/IMEI from localStorage now that encrypted SQLite holds them
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem('accessories_frp_records');
          }
        } catch {}

        // 2. Fetch data from SQLite shop.db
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

          // Recover any mirrored localStorage items missing/newer than SQLite so F5 never drops recent edits
          const cachedProds = readMirroredArray<Product>('accessories_products');
          setProducts((prev) => {
            const { merged: m1 } = mergeRecordsById(dbProds, cachedProds, (p) => parseTimestampMs(p.lastUpdated));
            const { merged: finalProds } = mergeRecordsById(m1, prev, (p) => parseTimestampMs(p.lastUpdated));
            const dbMap = new Map(dbProds.map((p) => [p.id, p]));
            finalProds.forEach((p) => {
              const existing = dbMap.get(p.id);
              if (!existing || parseTimestampMs(p.lastUpdated) > parseTimestampMs(existing.lastUpdated)) {
                DbRepository.saveProduct(p).catch(console.error);
              }
            });
            mirrorLocalState('accessories_products', finalProds);
            return finalProds;
          });

          const cachedTxs = readMirroredArray<Transaction>('accessories_transactions');
          setTransactions((prev) => {
            const { merged: m1 } = mergeRecordsById(dbTxs, cachedTxs, (t) => parseTimestampMs(t.date));
            const { merged: finalTxs } = mergeRecordsById(m1, prev, (t) => parseTimestampMs(t.date));
            finalTxs.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(dbTxs.map((t) => t.id));
            finalTxs.forEach((t) => {
              if (!dbIds.has(t.id)) {
                if (t.type === 'sale' || t.type === 'warranty_claim') {
                  DbRepository.recordSaleTransaction(t, undefined, false).catch(console.error);
                } else {
                  DbRepository.recordProcurementTransaction(t, false).catch(console.error);
                }
              }
            });
            mirrorLocalState('accessories_transactions', finalTxs);
            return finalTxs;
          });

          setFrpRecords((prev) => {
            const { merged } = mergeRecordsById(dbFrp, prev, (r) => parseTimestampMs(r.date));
            merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            return merged;
          });

          const cachedParties = readMirroredArray<KhataParty>('accessories_khata_parties');
          setKhataParties((prev) => {
            const { merged: m1 } = mergeRecordsById(dbKhataParties, cachedParties, (p) => parseTimestampMs(p.updatedAt));
            const { merged: finalParties } = mergeRecordsById(m1, prev, (p) => parseTimestampMs(p.updatedAt));
            finalParties.sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
            const dbMap = new Map(dbKhataParties.map((p) => [p.id, p]));
            finalParties.forEach((p) => {
              const ex = dbMap.get(p.id);
              if (!ex || parseTimestampMs(p.updatedAt) > parseTimestampMs(ex.updatedAt)) {
                DbRepository.saveKhataParty(p).catch(console.error);
              }
            });
            mirrorLocalState('accessories_khata_parties', finalParties);
            return finalParties;
          });

          const cachedEntries = readMirroredArray<KhataEntry>('accessories_khata_entries');
          setKhataEntries((prev) => {
            const { merged: m1 } = mergeRecordsById(dbKhataEntries, cachedEntries, (e) => parseTimestampMs(e.date));
            const { merged: finalEntries } = mergeRecordsById(m1, prev, (e) => parseTimestampMs(e.date));
            finalEntries.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(dbKhataEntries.map((e) => e.id));
            finalEntries.forEach((e) => {
              if (!dbIds.has(e.id)) DbRepository.saveKhataEntry(e).catch(console.error);
            });
            mirrorLocalState('accessories_khata_entries', finalEntries);
            return finalEntries;
          });

          const cachedExpenses = readMirroredArray<ShopExpense>('accessories_shop_expenses');
          setShopExpenses((prev) => {
            const { merged: m1 } = mergeRecordsById(dbExpenses, cachedExpenses, (e) => parseTimestampMs(e.date));
            const { merged: finalExpenses } = mergeRecordsById(m1, prev, (e) => parseTimestampMs(e.date));
            finalExpenses.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
            const dbIds = new Set(dbExpenses.map((e) => e.id));
            finalExpenses.forEach((e) => {
              if (!dbIds.has(e.id)) DbRepository.saveShopExpense(e).catch(console.error);
            });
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

          const cachedJobs = readMirroredArray<RepairJob>('accessories_repair_jobs');
          setRepairJobs((prev) => {
            const { merged: m1 } = mergeRecordsById(dbRepairJobs, cachedJobs, (j) => parseTimestampMs(j.updatedAt || j.createdAt));
            const { merged: finalJobs } = mergeRecordsById(m1, prev, (j) => parseTimestampMs(j.updatedAt || j.createdAt));
            finalJobs.sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
            const dbMap = new Map(dbRepairJobs.map((j) => [j.id, j]));
            finalJobs.forEach((j) => {
              const ex = dbMap.get(j.id);
              if (!ex || parseTimestampMs(j.updatedAt || j.createdAt) > parseTimestampMs(ex.updatedAt || ex.createdAt)) {
                DbRepository.saveRepairJob(j).catch(console.error);
              }
            });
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
          products.forEach((prod) => {
            ops.push({
              ref: doc(db, 'products', `${SHARED_SHOP_ID}_${prod.id}`),
              data: cleanFirestoreData({ ...prod, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: prod.createdBy || actorEmail })
            });
          });
          transactions.forEach((tx) => {
            ops.push({
              ref: doc(db, 'transactions', `${SHARED_SHOP_ID}_${tx.id}`),
              data: cleanFirestoreData({ ...tx, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: tx.createdBy || actorEmail })
            });
          });
          frpRecords.forEach((frp) => {
            ops.push({
              ref: doc(db, 'frp_records', `${SHARED_SHOP_ID}_${frp.id}`),
              data: cleanFirestoreData({ ...frp, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: frp.createdBy || actorEmail })
            });
          });
          khataParties.forEach((party) => {
            ops.push({
              ref: doc(db, 'khata_parties', `${SHARED_SHOP_ID}_${party.id}`),
              data: cleanFirestoreData({ ...party, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: party.createdBy || actorEmail })
            });
          });
          khataEntries.forEach((entry) => {
            ops.push({
              ref: doc(db, 'khata_entries', `${SHARED_SHOP_ID}_${entry.id}`),
              data: cleanFirestoreData({ ...entry, shopId: SHARED_SHOP_ID, userId: user.uid, createdBy: entry.createdBy || actorEmail })
            });
          });
          shopExpenses.forEach((exp) => {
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
                  batch.set(ref, data, { merge: true });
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

    // 1. Merge all saved Firestore categories with local & default categories so custom categories never vanish on reload
    if (cloudCats.length > 0) {
      const catsToSaveLocally: Category[] = [];
      setCategories((prev) => {
        let changed = false;
        const nextCategories = [...prev];

        cloudCats.forEach((fc) => {
          if (!fc?.key || !fc?.name || deletedKeys.has(fc.key)) return;
          const cleanCloudCat: Category = {
            key: fc.key,
            name: fc.name,
            icon: fc.icon || 'Layers',
            gradientFrom: fc.gradientFrom || '#5B8DEF',
            gradientTo: fc.gradientTo || '#2DD4BF',
            userId: fc.userId || cloudUser.uid
          };
          const existingIdx = nextCategories.findIndex((lc) => lc.key === fc.key);
          if (existingIdx === -1) {
            nextCategories.push(cleanCloudCat);
            catsToSaveLocally.push(cleanCloudCat);
            changed = true;
          } else {
            const existing = nextCategories[existingIdx];
            if (
              existing.name !== cleanCloudCat.name ||
              existing.icon !== cleanCloudCat.icon ||
              existing.gradientFrom !== cleanCloudCat.gradientFrom ||
              existing.gradientTo !== cleanCloudCat.gradientTo
            ) {
              nextCategories[existingIdx] = cleanCloudCat;
              catsToSaveLocally.push(cleanCloudCat);
              changed = true;
            }
          }
        });

        if (!changed) return prev;
        const finalCats = ensureDefaultCategories(nextCategories);
        try {
          window.localStorage.setItem('accessories_categories', JSON.stringify(finalCats));
        } catch {}
        return finalCats;
      });

      catsToSaveLocally.forEach((c) => DbRepository.saveCategory(c).catch(console.error));
    }

    // 2. Backfill any local categories (Owner-only) missing from Firestore
    if (isDbInitialized && !isStaffRestricted) {
      const cloudKeySet = new Set(cloudCats.map((c) => c.key));
      categories.forEach((localCat) => {
        if (!localCat?.key || !localCat?.name || deletedKeys.has(localCat.key)) return;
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
    categories,
    fbCategories
  ]);

  // Auto-hydrate Khata/Expenses/Galla/RepairJobs/ShopProfile from Firestore if local SQLite is empty
  useEffect(() => {
    const cloudUser = getActiveCloudUser();
    if (!cloudUser || !db || !dbLoaded || !isDbInitialized) return;

    if (khataParties.length === 0 && fbKhataParties && fbKhataParties.length > 0) {
      setKhataParties(fbKhataParties);
      fbKhataParties.forEach((p) => DbRepository.saveKhataParty(p).catch(console.error));
    }
    if (khataEntries.length === 0 && fbKhataEntries && fbKhataEntries.length > 0) {
      setKhataEntries(fbKhataEntries);
      fbKhataEntries.forEach((e) => DbRepository.saveKhataEntry(e).catch(console.error));
    }
    if (shopExpenses.length === 0 && fbShopExpenses && fbShopExpenses.length > 0) {
      setShopExpenses(fbShopExpenses);
      fbShopExpenses.forEach((ex) => DbRepository.saveShopExpense(ex).catch(console.error));
    }
    if (gallaClosings.length === 0 && fbGallaClosings && fbGallaClosings.length > 0) {
      setGallaClosings(fbGallaClosings);
      fbGallaClosings.forEach((gc) => DbRepository.saveGallaClosing(gc).catch(console.error));
    }
    if (repairJobs.length === 0 && fbRepairJobs && fbRepairJobs.length > 0) {
      setRepairJobs(fbRepairJobs);
      fbRepairJobs.forEach((rj) => DbRepository.saveRepairJob(rj).catch(console.error));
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
  }, [
    isCloudAuthenticated,
    user?.uid,
    dbLoaded,
    isDbInitialized,
    khataParties.length,
    khataEntries.length,
    fbShopProfile,
    shopExpenses.length,
    gallaClosings.length,
    repairJobs.length,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs
  ]);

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
      warrantyMonths: Math.max(0, Math.round(safeNum(prod.warrantyMonths, 0))),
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
    if (Array.isArray(prod.compatibility) && prod.compatibility.length > 0) {
      payload.compatibility = prod.compatibility.map((c) => String(c).trim()).filter(Boolean).slice(0, 100);
    }

    if (prod.isFolder) {
      if (prod.brand) payload.brand = prod.brand.trim().slice(0, 80);
      if (prod.primaryModel) payload.primaryModel = prod.primaryModel.trim().slice(0, 120);
      if (Array.isArray(prod.variants)) {
        payload.variants = prod.variants.slice(0, 50).map((v) => ({
          quality: v.quality || 'OG',
          color: (v.color || 'Black').trim().slice(0, 40),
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
    setDoc(ref, fullPayload, { merge: true }).catch((err: any) => {
      const code = String(err?.code || err?.message || '').toLowerCase();
      const hasExtendedGlassFields =
        'boxCode' in fullPayload || 'glassType' in fullPayload || 'compatibleModels' in fullPayload;
      if (hasExtendedGlassFields && (code.includes('permission-denied') || code.includes('permission'))) {
        const legacyPayload = { ...fullPayload };
        delete legacyPayload.boxCode;
        delete legacyPayload.glassType;
        delete legacyPayload.compatibleModels;
        setDoc(ref, legacyPayload, { merge: true }).catch((retryErr) =>
          handleFirestoreError(retryErr, opType, `products/${docId}`)
        );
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

      setProducts((prev) => {
        const next = prev.map((p, idx) => (idx === existingIndex ? mergedProduct : p));
        mirrorLocalState('accessories_products', next);
        return next;
      });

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

    setProducts((prev) => {
      const next = [newProduct, ...prev];
      mirrorLocalState('accessories_products', next);
      return next;
    });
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

    setProducts((prev) => {
      const next = prev.map((p) => (p.id === id ? finalProduct : p));
      mirrorLocalState('accessories_products', next);
      return next;
    });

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
    const relatedTxIds = transactions.filter((t) => t.productId === id).map((t) => t.id);

    setProducts((prev) => {
      const next = prev.filter((p) => p.id !== id);
      mirrorLocalState('accessories_products', next);
      return next;
    });
    setTransactions((prevTx) => {
      const next = prevTx.filter((t) => t.productId !== id);
      mirrorLocalState('accessories_transactions', next);
      return next;
    });

    DbRepository.deleteProduct(id).catch(console.error);
    removeFromFirestore('products', id);

    const cloudUser = getActiveCloudUser();
    if (cloudUser && db && relatedTxIds.length > 0) {
      (async () => {
        try {
          const CHUNK_SIZE = 450;
          for (let i = 0; i < relatedTxIds.length; i += CHUNK_SIZE) {
            const batch = writeBatch(db);
            relatedTxIds.slice(i, i + CHUNK_SIZE).forEach((txId) => {
              const txDocId = txId.startsWith(`${SHARED_SHOP_ID}_`) ? txId : `${SHARED_SHOP_ID}_${txId}`;
              batch.delete(doc(db, 'transactions', txDocId));
            });
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `transactions/product_${id}`);
        }
      })();
    }
    refreshDbStats();
  };

  // =========================================================================
  // ACTIONS: CATEGORIES
  // =========================================================================

  const addNewCategory = async (
    name: string,
    icon: string,
    gradientFrom: string,
    gradientTo: string,
    onCloudError?: (errorMessage: string) => void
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
    const newCat: Category = {
      key,
      name: trimmed,
      icon: (icon || 'Layers').slice(0, 60),
      gradientFrom: (gradientFrom || '#5B8DEF').slice(0, 32),
      gradientTo: (gradientTo || '#2DD4BF').slice(0, 32),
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

      // Non-blocking syncToFirestore: persistentLocalCache writes to IndexedDB immediately
      // even when offline and automatically syncs to Cloud Firestore when internet reconnects.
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
          gradientTo: (updatedFields.gradientTo !== undefined ? updatedFields.gradientTo : existing.gradientTo).slice(0, 32)
        }
      : null;

    setCategories((prev) => {
      const next = prev.map((c) => (c.key === key && finalCat ? finalCat : c));
      mirrorLocalState('accessories_categories', next);
      return next;
    });

    try {
      await DbRepository.updateCategory(key, updatedFields);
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

  const deleteCategory = (key: string) => {
    if (isStaffRestricted) return;
    try {
      const rawDel = window.localStorage.getItem('ap_deleted_category_keys');
      const parsed: string[] = rawDel ? JSON.parse(rawDel) : [];
      if (!parsed.includes(key)) {
        window.localStorage.setItem('ap_deleted_category_keys', JSON.stringify([...parsed, key]));
      }
    } catch {}

    const affectedProducts = products
      .filter((p) => p.categoryKey === key)
      .map((p) => ({ ...p, categoryKey: 'other', lastUpdated: new Date().toISOString() }));

    setCategories((prev) => {
      const next = prev.filter((c) => c.key !== key);
      mirrorLocalState('accessories_categories', next);
      return next;
    });
    setProducts((prevProducts) => {
      const next = prevProducts.map((p) =>
        p.categoryKey === key ? { ...p, categoryKey: 'other', lastUpdated: new Date().toISOString() } : p
      );
      mirrorLocalState('accessories_products', next);
      return next;
    });

    DbRepository.deleteCategory(key).catch(console.error);

    syncedCategoryKeysRef.current.delete(`${SHARED_SHOP_ID}:${key}`);
    removeFromFirestore('categories', key);
    affectedProducts.forEach((p) => writeProductToFirestore(p, OperationType.UPDATE));
  };

  // =========================================================================
  // ACTIONS: TRANSACTIONS & POS ATOMIC WRITES
  // =========================================================================

  const addTransaction = (tx: Omit<Transaction, 'id'> & { date?: string; skipProductQuantityUpdate?: boolean }) => {
    const { skipProductQuantityUpdate, ...txData } = tx;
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

    // Compute updated product synchronously so Firestore always gets the exact new stock
    let updatedProductForCloud: Product | null = null;
    if (!skipProductQuantityUpdate) {
      const existingProd = products.find((p) => p.id === tx.productId);
      if (existingProd) {
        let newQty = existingProd.quantity;
        let newDefectiveQty = existingProd.defectiveQuantity || 0;
        if (tx.type === 'sale') {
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
          lastUpdated: new Date().toISOString()
        };
      }

      setProducts((prevProducts) => {
        const next = prevProducts.map((p) => {
          if (p.id === tx.productId) {
            let newQty = p.quantity;
            let newDefectiveQty = p.defectiveQuantity || 0;
            if (tx.type === 'sale') {
              newQty = Math.max(0, p.quantity - tx.quantity);
            } else if (tx.type === 'warranty_claim') {
              newQty = Math.max(0, p.quantity - tx.quantity);
              newDefectiveQty = (p.defectiveQuantity || 0) + tx.quantity;
            } else {
              newQty = p.quantity + tx.quantity;
            }
            return { ...p, quantity: newQty, defectiveQuantity: newDefectiveQty, lastUpdated: new Date().toISOString() };
          }
          return p;
        });
        mirrorLocalState('accessories_products', next);
        return next;
      });
    }

    // Atomic write to SQLite
    if (newTx.type === 'sale' || newTx.type === 'warranty_claim') {
      DbRepository.recordSaleTransaction(newTx, undefined, !skipProductQuantityUpdate).catch(console.error);
    } else {
      DbRepository.recordProcurementTransaction(newTx, !skipProductQuantityUpdate).catch(console.error);
    }

    syncToFirestore('transactions', newTx.id, newTx, OperationType.CREATE);
    if (!skipProductQuantityUpdate && updatedProductForCloud) {
      writeProductToFirestore(updatedProductForCloud, OperationType.UPDATE);
    }

    refreshDbStats();
    return newTx;
  };

  const deleteTransaction = (id: string) => {
    if (isStaffRestricted) return;
    const txToDelete = transactions.find((t) => t.id === id);
    let revertedProductForCloud: Product | null = null;

    if (txToDelete) {
      const existingProd = products.find((p) => p.id === txToDelete.productId);
      if (existingProd) {
        let newQty = existingProd.quantity;
        let newDefectiveQty = existingProd.defectiveQuantity || 0;
        if (txToDelete.type === 'sale' || txToDelete.type === 'warranty_claim') {
          newQty = existingProd.quantity + txToDelete.quantity;
          if (txToDelete.type === 'warranty_claim') {
            newDefectiveQty = Math.max(0, (existingProd.defectiveQuantity || 0) - txToDelete.quantity);
          }
        } else if (txToDelete.type === 'procurement') {
          newQty = Math.max(0, existingProd.quantity - txToDelete.quantity);
        }
        revertedProductForCloud = {
          ...existingProd,
          quantity: newQty,
          defectiveQuantity: newDefectiveQty,
          lastUpdated: new Date().toISOString()
        };
      }

      setProducts((prevProducts) => {
        const next = prevProducts.map((p) => {
          if (p.id === txToDelete.productId) {
            let newQty = p.quantity;
            let newDefectiveQty = p.defectiveQuantity || 0;
            if (txToDelete.type === 'sale' || txToDelete.type === 'warranty_claim') {
              newQty = p.quantity + txToDelete.quantity;
              if (txToDelete.type === 'warranty_claim') {
                newDefectiveQty = Math.max(0, (p.defectiveQuantity || 0) - txToDelete.quantity);
              }
            } else if (txToDelete.type === 'procurement') {
              newQty = Math.max(0, p.quantity - txToDelete.quantity);
            }
            return { ...p, quantity: newQty, defectiveQuantity: newDefectiveQty, lastUpdated: new Date().toISOString() };
          }
          return p;
        });
        mirrorLocalState('accessories_products', next);
        return next;
      });
    }

    setTransactions((prev) => {
      const next = prev.filter((t) => t.id !== id);
      mirrorLocalState('accessories_transactions', next);
      return next;
    });
    DbRepository.deleteTransaction(id).catch(console.error);

    removeFromFirestore('transactions', id);
    if (revertedProductForCloud) {
      writeProductToFirestore(revertedProductForCloud, OperationType.UPDATE);
    }

    refreshDbStats();
  };

  const clearAllTransactions = async () => {
    if (isStaffRestricted) return;
    const existingIds = transactions.map((t) => t.id);
    setTransactions([]);
    mirrorLocalState('accessories_transactions', []);

    try {
      await DbRepository.clearAllTransactions();
    } catch (err) {
      console.error('Failed to clear SQLite transactions:', err);
    }

    const cloudUser = getActiveCloudUser();
    if (cloudUser && db && existingIds.length > 0) {
      try {
        const CHUNK_SIZE = 450;
        for (let i = 0; i < existingIds.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          existingIds.slice(i, i + CHUNK_SIZE).forEach((txId) => {
            batch.delete(doc(db, 'transactions', `${SHARED_SHOP_ID}_${txId}`));
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'transactions/clear_all');
      }
    }

    refreshDbStats();
  };

  // =========================================================================
  // ACTIONS: FRP POLICE REGISTER (ENCRYPTED STORAGE)
  // =========================================================================

  const addFrpRecord = (
    record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'> & { date?: string },
    addToLedger: boolean = true
  ) => {
    const maxTokenNum = frpRecords.reduce((max, r) => {
      const m = (r.tokenNo || '').match(/(\d+)$/);
      const num = m ? parseInt(m[1], 10) : 1000;
      return Math.max(max, isNaN(num) ? 1000 : num);
    }, 1000);
    const tokenNumber = maxTokenNum + 1;
    const actorEmail = getActorEmail();
    const newFrp: FrpRecord = {
      ...record,
      id: `frp_${Math.random().toString(36).substring(2, 9)}`,
      tokenNo: `FRP-${tokenNumber}`,
      date: record.date || new Date().toISOString(),
      shopId: SHARED_SHOP_ID,
      createdBy: actorEmail
    };

    setFrpRecords((prev) => [newFrp, ...prev]);

    // Save to SQLite with automatic field-level encryption for Aadhaar & IMEI
    DbRepository.saveFrpRecord(newFrp, addToLedger).catch(console.error);
    syncToFirestore('frp_records', newFrp.id, newFrp, OperationType.CREATE);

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
      const isPendingUdhaar = newFrp.paymentMode === 'Pending';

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

      if (isPendingUdhaar) {
        recordCreditSaleToKhata({
          customerName: displayCustomerName || 'Walk-in Credit Customer',
          customerPhone: displayCustomerPhone,
          amount: newFrp.charge,
          description: `Software / FRP (${newFrp.tokenNo}): ${newFrp.mobileBrand} ${newFrp.modelName} - ${newFrp.workType}`,
          referenceTxId: repairTx.id,
          recordedBy: newFrp.verifiedBy || 'Counter'
        });
      }
    }

    refreshDbStats();
    return newFrp;
  };

  const updateFrpRecord = (id: string, updates: Partial<FrpRecord>) => {
    if (!id) return;
    const existing = frpRecords.find((item) => item.id === id);
    const updatedFrp: FrpRecord | null = existing ? { ...existing, ...updates } : null;

    setFrpRecords((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const updated = { ...item, ...updates };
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
    }

    syncToFirestore('frp_records', id, updatedFrp || updates, OperationType.UPDATE);
    refreshDbStats();
  };

  const deleteFrpRecord = (id: string) => {
    if (isStaffRestricted || !id) return;
    setFrpRecords((prev) => prev.filter((r) => r.id !== id));
    setTransactions((prev) => {
      const next = prev.filter((t) => t.frpRecordId !== id && t.id !== `tx_frp_${id}`);
      mirrorLocalState('accessories_transactions', next);
      return next;
    });

    DbRepository.deleteFrpRecord(id).catch(console.error);
    removeFromFirestore('frp_records', id);
    removeFromFirestore('transactions', `tx_frp_${id}`);

    refreshDbStats();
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

    setKhataParties((prev) => {
      const next = [newParty, ...prev];
      mirrorLocalState('accessories_khata_parties', next);
      return next;
    });
    DbRepository.saveKhataParty(newParty).catch(console.error);
    syncToFirestore('khata_parties', newParty.id, newParty, OperationType.CREATE);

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
    const existing = khataParties.find((p) => p.id === id);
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

    setKhataParties((prev) => {
      const next = prev.map((p) => (p.id === id ? updatedParty : p));
      mirrorLocalState('accessories_khata_parties', next);
      return next;
    });
    DbRepository.saveKhataParty(updatedParty).catch(console.error);
    syncToFirestore('khata_parties', id, updatedParty, OperationType.UPDATE);
  };

  const deleteKhataParty = (id: string) => {
    if (isStaffRestricted || !id) return;
    const relatedEntryIds = khataEntries.filter((e) => e.partyId === id).map((e) => e.id);
    setKhataParties((prev) => {
      const next = prev.filter((p) => p.id !== id);
      mirrorLocalState('accessories_khata_parties', next);
      return next;
    });
    setKhataEntries((prev) => {
      const next = prev.filter((e) => e.partyId !== id);
      mirrorLocalState('accessories_khata_entries', next);
      return next;
    });
    DbRepository.deleteKhataParty(id).catch(console.error);
    removeFromFirestore('khata_parties', id);

    const cloudUser = getActiveCloudUser();
    if (cloudUser && db && relatedEntryIds.length > 0) {
      (async () => {
        try {
          const CHUNK_SIZE = 450;
          for (let i = 0; i < relatedEntryIds.length; i += CHUNK_SIZE) {
            const batch = writeBatch(db);
            relatedEntryIds.slice(i, i + CHUNK_SIZE).forEach((entryId) => {
              batch.delete(doc(db, 'khata_entries', `${SHARED_SHOP_ID}_${entryId}`));
            });
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `khata_entries/party_${id}`);
        }
      })();
    }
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

    setKhataEntries((prev) => {
      const next = [newEntry, ...prev];
      mirrorLocalState('accessories_khata_entries', next);
      return next;
    });
    setKhataParties((prev) => {
      const next = prev
        .map((p) => (p.id === newEntry.partyId ? { ...p, updatedAt: now } : p))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      mirrorLocalState('accessories_khata_parties', next);
      return next;
    });

    DbRepository.saveKhataEntry(newEntry).catch(console.error);
    syncToFirestore('khata_entries', newEntry.id, newEntry, OperationType.CREATE);

    const matchedParty = khataParties.find((p) => p.id === newEntry.partyId);
    if (matchedParty) {
      syncToFirestore('khata_parties', matchedParty.id, { ...matchedParty, updatedAt: now }, OperationType.UPDATE);
    }

    return newEntry;
  };

  const deleteKhataEntry = (id: string) => {
    if (isStaffRestricted || !id) return;
    setKhataEntries((prev) => {
      const next = prev.filter((e) => e.id !== id);
      mirrorLocalState('accessories_khata_entries', next);
      return next;
    });
    DbRepository.deleteKhataEntry(id).catch(console.error);
    removeFromFirestore('khata_entries', id);
  };

  /**
   * Auto-link POS & Repair "Store Credit" or "Partial + Udhaar" bills directly to Khata Book.
   * Matches existing party by mobile number or name, or creates a new Customer Khata party.
   * If `paidNow` > 0, logs both the full bill Udhaar and the immediate Jama payment so the
   * customer statement shows the exact breakdown and Daily Galla reflects the exact Cash/UPI collected.
   */
  const recordCreditSaleToKhata = (params: {
    customerName: string;
    customerPhone?: string;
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

    const normPhone = (params.customerPhone || '').replace(/\D/g, '').slice(-10);
    const normName = (params.customerName || 'Walk-in Credit Customer').trim();

    let party = khataParties.find((p) => {
      const pPhone = (p.phone || '').replace(/\D/g, '').slice(-10);
      if (normPhone && normPhone.length >= 10 && pPhone === normPhone) return true;
      return p.name.trim().toLowerCase() === normName.toLowerCase();
    });

    if (!party) {
      party = addKhataParty({
        name: normName,
        phone: params.customerPhone?.trim() || '',
        partyType: 'customer',
        notes: 'Auto-created from POS Credit / Partial Bill'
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
    setShopExpenses((prev) => {
      const next = prev.filter((e) => e.id !== id);
      mirrorLocalState('accessories_shop_expenses', next);
      return next;
    });
    DbRepository.deleteShopExpense(id).catch(console.error);
    removeFromFirestore('shop_expenses', id);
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

  // =========================================================================
  // ACTIONS: MOBILE REPAIR JOB CARDS
  // =========================================================================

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
      estimatedCost: Math.max(0, Number(jobInput.estimatedCost) || 0),
      advancePaid: Math.max(0, Number(jobInput.advancePaid) || 0),
      advanceMode: jobInput.advanceMode || 'Cash',
      finalCost: Math.max(0, Number(jobInput.finalCost) || Number(jobInput.estimatedCost) || 0),
      status: jobInput.status || 'Pending',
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
      estimatedCost: Math.max(0, Number(updates.estimatedCost !== undefined ? updates.estimatedCost : existing.estimatedCost) || 0),
      advancePaid: Math.max(0, Number(updates.advancePaid !== undefined ? updates.advancePaid : existing.advancePaid) || 0),
      finalCost: Math.max(0, Number(updates.finalCost !== undefined ? updates.finalCost : existing.finalCost) || 0),
      updatedAt: now
    };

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
    setRepairJobs((prev) => {
      const next = prev.filter((j) => j.id !== id);
      mirrorLocalState('accessories_repair_jobs', next);
      return next;
    });
    DbRepository.deleteRepairJob(id).catch(console.error);
    removeFromFirestore('repair_jobs', id);
  };

  // =========================================================================
  // BACKUP & RESTORE UTILITIES
  // =========================================================================

  const createManualSnapshot = async (label?: string) => {
    const snap = await createLocalSnapshot(
      label || `Manual SQLite Snapshot - ${new Date().toLocaleTimeString('en-IN')}`,
      { categories, products, transactions, frpRecords },
      false
    );
    await refreshDbStats();
    return snap;
  };

  const restoreFromSnapshot = async (snapshotId: string) => {
    if (isStaffRestricted) return false;
    const snap = snapshots.find((s) => s.id === snapshotId);
    if (!snap) return false;
    restoreDatabase(snap.data.categories, snap.data.products, snap.data.transactions, snap.data.frpRecords);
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
      setProducts(dbProds);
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
    newCategories: Category[], 
    newProducts: Product[], 
    newTransactions: Transaction[],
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
        setProducts(newProducts);
        mirrorLocalState('accessories_products', newProducts);
        newProducts.forEach(p => DbRepository.saveProduct(p).catch(console.error));
      }
      if (newTransactions && Array.isArray(newTransactions)) {
        setTransactions(newTransactions);
        mirrorLocalState('accessories_transactions', newTransactions);
        newTransactions.forEach(t => {
          if (t.type === 'sale' || t.type === 'warranty_claim') DbRepository.recordSaleTransaction(t, undefined, false).catch(console.error);
          else DbRepository.recordProcurementTransaction(t, false).catch(console.error);
        });
      }
      if (newFrpRecords && Array.isArray(newFrpRecords)) {
        setFrpRecords(newFrpRecords);
        newFrpRecords.forEach(f => DbRepository.saveFrpRecord(f, false).catch(console.error));
      }
      if (newKhataParties && Array.isArray(newKhataParties)) {
        setKhataParties(newKhataParties);
        mirrorLocalState('accessories_khata_parties', newKhataParties);
        newKhataParties.forEach(kp => DbRepository.saveKhataParty(kp).catch(console.error));
      }
      if (newKhataEntries && Array.isArray(newKhataEntries)) {
        setKhataEntries(newKhataEntries);
        mirrorLocalState('accessories_khata_entries', newKhataEntries);
        newKhataEntries.forEach(ke => DbRepository.saveKhataEntry(ke).catch(console.error));
      }
      if (newShopExpenses && Array.isArray(newShopExpenses)) {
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

      if (cloudCategories && cloudCategories.length > 0) {
        setCategories((prev) => {
          const next = [...prev];
          const toSave: Category[] = [];
          cloudCategories.forEach((fc) => {
            if (!fc?.key || !fc?.name || deletedKeys.has(fc.key)) return;
            if (!next.some((lc) => lc.key === fc.key)) {
              next.push(fc);
              toSave.push(fc);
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
        setProducts((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudProducts,
            (p) => parseTimestampMs(p.lastUpdated)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          mirrorLocalState('accessories_products', merged);
          addedOrUpdatedFromSecondary.forEach((p) => DbRepository.saveProduct(p).catch(console.error));
          return merged;
        });
      }

      if (cloudTransactions && cloudTransactions.length > 0) {
        setTransactions((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudTransactions,
            (t) => parseTimestampMs(t.date)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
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

      if (cloudFrpRecords && cloudFrpRecords.length > 0) {
        setFrpRecords((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudFrpRecords,
            (r) => parseTimestampMs(r.date)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
          addedOrUpdatedFromSecondary.forEach((f) => DbRepository.saveFrpRecord(f, false).catch(console.error));
          return merged;
        });
      }

      if (cloudKhataParties && cloudKhataParties.length > 0) {
        setKhataParties((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudKhataParties,
            (p) => parseTimestampMs(p.updatedAt)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt));
          mirrorLocalState('accessories_khata_parties', merged);
          addedOrUpdatedFromSecondary.forEach((kp) => DbRepository.saveKhataParty(kp).catch(console.error));
          return merged;
        });
      }

      if (cloudKhataEntries && cloudKhataEntries.length > 0) {
        setKhataEntries((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudKhataEntries,
            (e) => parseTimestampMs(e.date)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
          mirrorLocalState('accessories_khata_entries', merged);
          addedOrUpdatedFromSecondary.forEach((ke) => DbRepository.saveKhataEntry(ke).catch(console.error));
          return merged;
        });
      }

      if (cloudShopExpenses && cloudShopExpenses.length > 0) {
        setShopExpenses((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudShopExpenses,
            (e) => parseTimestampMs(e.date)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.date) - parseTimestampMs(a.date));
          mirrorLocalState('accessories_shop_expenses', merged);
          addedOrUpdatedFromSecondary.forEach((ex) => DbRepository.saveShopExpense(ex).catch(console.error));
          return merged;
        });
      }

      if (cloudGallaClosings && cloudGallaClosings.length > 0) {
        setGallaClosings((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudGallaClosings,
            (c) => parseTimestampMs(c.closedAt)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
          mirrorLocalState('accessories_galla_closings', merged);
          addedOrUpdatedFromSecondary.forEach((gc) => DbRepository.saveGallaClosing(gc).catch(console.error));
          return merged;
        });
      }

      if (cloudRepairJobs && cloudRepairJobs.length > 0) {
        setRepairJobs((prev) => {
          const { merged, addedOrUpdatedFromSecondary } = mergeRecordsById(
            prev,
            cloudRepairJobs,
            (j) => parseTimestampMs(j.updatedAt || j.createdAt)
          );
          if (addedOrUpdatedFromSecondary.length === 0) return prev;
          merged.sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
          mirrorLocalState('accessories_repair_jobs', merged);
          addedOrUpdatedFromSecondary.forEach((rj) => DbRepository.saveRepairJob(rj).catch(console.error));
          return merged;
        });
      }

      if (cloudShopProfile && cloudShopProfile.shopName?.trim()) {
        setShopProfileState((prev) => {
          const isLocalDefault =
            prev.shopName === DEFAULT_SHOP_PROFILE.shopName &&
            !prev.upiId &&
            prev.phone === DEFAULT_SHOP_PROFILE.phone;
          if (!isLocalDefault) return prev;
          const mergedProfile: ShopProfile = {
            ...DEFAULT_SHOP_PROFILE,
            ...cloudShopProfile
          };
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
  }, [refreshDbStats]);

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
    addProduct,
    updateProduct,
    deleteProduct,
    addNewCategory,
    updateCategory,
    deleteCategory,
    addTransaction,
    deleteTransaction,
    clearAllTransactions,
    addFrpRecord,
    updateFrpRecord,
    deleteFrpRecord,
    addKhataParty,
    updateKhataParty,
    deleteKhataParty,
    addKhataEntry,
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
    restoreDatabase,
    mergeCloudData,
    isSynced,
    isDbInitialized,
    markAsSynced,
    // SQLite Desktop Engine & Backup Tools
    isLocalDesktopDB: true,
    isSqliteActive: true,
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
    refreshSnapshots: refreshDbStats
  };
}
