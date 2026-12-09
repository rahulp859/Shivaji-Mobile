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
  DEFAULT_SHOP_PROFILE
} from '../types';
import { doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createLocalSnapshot,
  getLocalSnapshots,
  deleteLocalSnapshot,
  LocalSnapshot
} from '../lib/localDb';
import { DbRepository, AutoBackupConfig } from '../services/dbRepository';
import { sqliteDb, DatabaseStats } from '../services/sqliteDb';
import { maskImei } from '../utils/security';

// Safe helper to strip undefined values before Firestore writes
export function cleanFirestoreData<T extends Record<string, any>>(data: T): T {
  const clean: any = {};
  Object.keys(data).forEach((key) => {
    const val = data[key];
    if (val !== undefined) {
      if (Array.isArray(val)) {
        clean[key] = val.map((item) => {
          if (item !== null && typeof item === 'object' && !(item instanceof Date)) {
            return cleanFirestoreData(item);
          }
          return item;
        });
      } else if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
        clean[key] = cleanFirestoreData(val);
      } else {
        clean[key] = val;
      }
    }
  });
  return clean;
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
  fbCategoriesLoaded?: boolean
) {
  const user = typeof userParam === 'string' ? null : userParam;
  const getActiveCloudUser = () => {
    if (user && !user.isAnonymous) return user;
    if (auth?.currentUser && !auth.currentUser.isAnonymous) return auth.currentUser;
    return null;
  };
  const isCloudAuthenticated = !!(auth?.currentUser && user && !user.isAnonymous);
  const categoriesCloudLoaded = fbCategoriesLoaded !== undefined ? fbCategoriesLoaded : !!dbLoaded;
  const syncedCategoryKeysRef = useRef<Set<string>>(new Set());

  const sanitizeCategoryForCloud = (cat: Category, uid: string) => ({
    name: String(cat.name || 'Category').trim().slice(0, 100) || 'Category',
    key: String(cat.key || '').trim().toLowerCase().slice(0, 80) || 'other',
    icon: String(cat.icon || 'Layers').trim().slice(0, 60) || 'Layers',
    gradientFrom: String(cat.gradientFrom || '#5B8DEF').trim().slice(0, 32) || '#5B8DEF',
    gradientTo: String(cat.gradientTo || '#2DD4BF').trim().slice(0, 32) || '#2DD4BF',
    userId: String(uid).slice(0, 128)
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

  // 1. Core States (lazily seed categories from localStorage + defaults so custom categories appear immediately on reload)
  const [categories, setCategories] = useState<Category[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const rawCached = window.localStorage.getItem('accessories_categories');
        const rawDeleted = window.localStorage.getItem('ap_deleted_category_keys');
        const deletedKeys = new Set<string>(rawDeleted ? JSON.parse(rawDeleted) : []);
        if (rawCached) {
          const parsed = JSON.parse(rawCached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const valid = parsed.filter((c: any) => c?.key && c?.name && !deletedKeys.has(c.key));
            return ensureDefaultCategories(valid);
          }
        }
      }
    } catch {}
    return DEFAULT_CATEGORIES;
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [frpRecords, setFrpRecords] = useState<FrpRecord[]>([]);
  const [khataParties, setKhataParties] = useState<KhataParty[]>([]);
  const [khataEntries, setKhataEntries] = useState<KhataEntry[]>([]);
  const [shopExpenses, setShopExpenses] = useState<ShopExpense[]>([]);
  const [gallaClosings, setGallaClosings] = useState<GallaClosing[]>([]);
  const [repairJobs, setRepairJobs] = useState<RepairJob[]>([]);
  const [shopUpiId, setShopUpiIdState] = useState<string>('');
  const [shopProfile, setShopProfileState] = useState<ShopProfile>(DEFAULT_SHOP_PROFILE);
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
          let cachedCats: Category[] = [];
          let deletedKeys = new Set<string>();
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              const rawCached = window.localStorage.getItem('accessories_categories');
              if (rawCached) {
                const parsed = JSON.parse(rawCached);
                if (Array.isArray(parsed)) cachedCats = parsed;
              }
              const rawDeleted = window.localStorage.getItem('ap_deleted_category_keys');
              if (rawDeleted) {
                const parsedDel = JSON.parse(rawDeleted);
                if (Array.isArray(parsedDel)) deletedKeys = new Set(parsedDel);
              }
            }
          } catch {}

          // Start from SQLite categories, recover any unsaved localStorage custom categories, then merge with current React state (e.g. Firestore snapshot) + defaults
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
            try {
              window.localStorage.setItem('accessories_categories', JSON.stringify(finalCats));
            } catch {}
            finalCats.forEach((c) => {
              if (!dbCats.some((existing) => existing.key === c.key)) {
                DbRepository.saveCategory(c).catch(console.error);
              }
            });
            return finalCats;
          });
          setProducts(dbProds);
          setTransactions(dbTxs);
          setFrpRecords(dbFrp);
          setKhataParties(dbKhataParties);
          setKhataEntries(dbKhataEntries);
          setShopExpenses(dbExpenses);
          setGallaClosings(dbClosings);
          setRepairJobs(dbRepairJobs);
          setShopProfileState(dbProfile);
          setShopUpiIdState(dbProfile.upiId || '');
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

  // Mirror non-sensitive catalog/ledger cache to LocalStorage (FRP records stay encrypted in SQLite only, NEVER plaintext localStorage)
  useEffect(() => {
    if (!isDbInitialized) return;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('accessories_categories', JSON.stringify(categories));
        window.localStorage.setItem('accessories_products', JSON.stringify(products));
        window.localStorage.setItem('accessories_transactions', JSON.stringify(transactions));
      }
    } catch (e) {}
  }, [categories, products, transactions, isDbInitialized]);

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

    if (!hasCloudData) {
      const alreadyUploadedKey = `auto_uploaded_sqlite_v1_${user.uid}`;
      const alreadyUploaded = localStorage.getItem(alreadyUploadedKey) === 'true';

      if (!alreadyUploaded && (products.length > 0 || transactions.length > 0 || frpRecords.length > 0 || khataParties.length > 0 || shopExpenses.length > 0)) {
        localStorage.setItem(alreadyUploadedKey, 'true');

        if (db && auth?.currentUser) {
          const ops: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];
          categories.forEach((cat) => {
            ops.push({
              ref: doc(db, 'categories', `${user.uid}_${cat.key}`),
              data: sanitizeCategoryForCloud(cat, user.uid)
            });
          });
          products.forEach((prod) => {
            ops.push({
              ref: doc(db, 'products', `${user.uid}_${prod.id}`),
              data: cleanFirestoreData({ ...prod, userId: user.uid })
            });
          });
          transactions.forEach((tx) => {
            ops.push({
              ref: doc(db, 'transactions', `${user.uid}_${tx.id}`),
              data: cleanFirestoreData({ ...tx, userId: user.uid })
            });
          });
          frpRecords.forEach((frp) => {
            ops.push({
              ref: doc(db, 'frp_records', `${user.uid}_${frp.id}`),
              data: cleanFirestoreData({ ...frp, userId: user.uid })
            });
          });
          khataParties.forEach((party) => {
            ops.push({
              ref: doc(db, 'khata_parties', `${user.uid}_${party.id}`),
              data: cleanFirestoreData({ ...party, userId: user.uid })
            });
          });
          khataEntries.forEach((entry) => {
            ops.push({
              ref: doc(db, 'khata_entries', `${user.uid}_${entry.id}`),
              data: cleanFirestoreData({ ...entry, userId: user.uid })
            });
          });
          shopExpenses.forEach((exp) => {
            ops.push({
              ref: doc(db, 'shop_expenses', `${user.uid}_${exp.id}`),
              data: cleanFirestoreData({ ...exp, userId: user.uid })
            });
          });
          gallaClosings.forEach((gc) => {
            ops.push({
              ref: doc(db, 'galla_closings', `${user.uid}_${gc.id}`),
              data: cleanFirestoreData({ ...gc, userId: user.uid })
            });
          });
          if (shopProfile && shopProfile.shopName?.trim()) {
            ops.push({
              ref: doc(db, 'shop_profiles', user.uid),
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
                userId: user.uid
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

    // 2. Backfill any local categories (defaults like Tempered Glass & offline custom ones) missing from Firestore
    if (isDbInitialized) {
      const cloudKeySet = new Set(cloudCats.map((c) => c.key));
      categories.forEach((localCat) => {
        if (!localCat?.key || !localCat?.name || deletedKeys.has(localCat.key)) return;
        const syncTag = `${cloudUser.uid}:${localCat.key}`;
        if (!cloudKeySet.has(localCat.key) && !syncedCategoryKeysRef.current.has(syncTag)) {
          syncedCategoryKeysRef.current.add(syncTag);
          const docId = `${cloudUser.uid}_${localCat.key}`;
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
      userId: uid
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
    docId: string,
    prod: Product,
    uid: string,
    opType: OperationType,
    merge: boolean = false
  ) => {
    if (!db) return;
    const fullPayload = sanitizeProductForCloud(prod, uid);
    const ref = doc(db, 'products', docId);
    const writePromise = merge ? setDoc(ref, fullPayload, { merge: true }) : setDoc(ref, fullPayload);
    writePromise.catch((err: any) => {
      const code = String(err?.code || err?.message || '').toLowerCase();
      const hasExtendedGlassFields =
        'boxCode' in fullPayload || 'glassType' in fullPayload || 'compatibleModels' in fullPayload;
      if (hasExtendedGlassFields && (code.includes('permission-denied') || code.includes('permission'))) {
        const legacyPayload = { ...fullPayload };
        delete legacyPayload.boxCode;
        delete legacyPayload.glassType;
        delete legacyPayload.compatibleModels;
        const retryPromise = merge
          ? setDoc(ref, legacyPayload, { merge: true })
          : setDoc(ref, legacyPayload);
        retryPromise.catch((retryErr) => handleFirestoreError(retryErr, opType, `products/${docId}`));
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

      setProducts((prev) => prev.map((p, idx) => idx === existingIndex ? mergedProduct : p));

      // Save to SQLite
      DbRepository.saveProduct(mergedProduct).catch(console.error);

      if (addedQty > 0) {
        const newTx: Transaction = {
          id: `tx_${Math.random().toString(36).substring(2, 9)}`,
          type: 'procurement',
          productId: existing.id,
          productName: mergedProduct.name,
          categoryKey: mergedProduct.categoryKey,
          quantity: addedQty,
          unitPrice: updatedCost,
          date: new Date().toISOString(),
          notes: `Restock / merged stock addition for ${mergedProduct.name}`
        };
        setTransactions((prev) => [newTx, ...prev]);
        DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
        if (isCloudAuthenticated && user && db) {
          setDoc(doc(db, 'transactions', `${user.uid}_${newTx.id}`), cleanFirestoreData({ ...newTx, userId: user.uid }))
            .catch(err => handleFirestoreError(err, OperationType.CREATE, `transactions/${user.uid}_${newTx.id}`));
        }
      }

      if (isCloudAuthenticated && user && db) {
        const docId = `${user.uid}_${existing.id}`;
        writeProductToFirestore(docId, { ...mergedProduct, id: existing.id }, user.uid, OperationType.UPDATE, true);
      }

      refreshDbStats();
      return mergedProduct;
    }

    const newProduct: Product = {
      ...product,
      id: `prod_${Math.random().toString(36).substring(2, 9)}`,
      lastUpdated: new Date().toISOString()
    };

    setProducts((prev) => [newProduct, ...prev]);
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
        notes: `Initial stock procurement for ${newProduct.name}`
      };
      setTransactions((prev) => [newTx, ...prev]);
      DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
      if (isCloudAuthenticated && user && db) {
        setDoc(doc(db, 'transactions', `${user.uid}_${newTx.id}`), cleanFirestoreData({ ...newTx, userId: user.uid }))
          .catch(err => handleFirestoreError(err, OperationType.CREATE, `transactions/${user.uid}_${newTx.id}`));
      }
    }

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newProduct.id}`;
      writeProductToFirestore(docId, newProduct, user.uid, OperationType.CREATE, true);
    }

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

    setProducts((prev) => prev.map((p) => (p.id === id ? finalProduct : p)));

    // Use UPSERT (saveProduct) so SQLite updates even if row wasn't previously persisted
    DbRepository.saveProduct(finalProduct).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = id.startsWith(`${user.uid}_`) ? id : `${user.uid}_${id}`;
      writeProductToFirestore(docId, finalProduct, user.uid, OperationType.UPDATE, false);
    }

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
        notes: `Manual stock level adjustment / procurement`
      };
      setTransactions((t) => [newTx, ...t]);
      DbRepository.recordProcurementTransaction(newTx, false).catch(console.error);
      if (isCloudAuthenticated && user && db) {
        setDoc(doc(db, 'transactions', `${user.uid}_${newTx.id}`), cleanFirestoreData({ ...newTx, userId: user.uid }))
          .catch(err => handleFirestoreError(err, OperationType.CREATE, `transactions/${user.uid}_${newTx.id}`));
      }
    }

    refreshDbStats();
  };

  const deleteProduct = (id: string) => {
    if (!id) return;
    const relatedTxIds = transactions.filter((t) => t.productId === id).map((t) => t.id);

    setProducts((prev) => prev.filter((p) => p.id !== id));
    setTransactions((prevTx) => prevTx.filter((t) => t.productId !== id));

    DbRepository.deleteProduct(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = id.startsWith(`${user.uid}_`) ? id : `${user.uid}_${id}`;
      deleteDoc(doc(db, 'products', docId)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `products/${docId}`)
      );
      if (relatedTxIds.length > 0) {
        (async () => {
          try {
            const CHUNK_SIZE = 450;
            for (let i = 0; i < relatedTxIds.length; i += CHUNK_SIZE) {
              const batch = writeBatch(db);
              relatedTxIds.slice(i, i + CHUNK_SIZE).forEach((txId) => {
                const txDocId = txId.startsWith(`${user.uid}_`) ? txId : `${user.uid}_${txId}`;
                batch.delete(doc(db, 'transactions', txDocId));
              });
              await batch.commit();
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `transactions/product_${id}`);
          }
        })();
      }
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
      try {
        window.localStorage.setItem('accessories_categories', JSON.stringify(next));
      } catch {}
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
      const docId = `${cloudUser.uid}_${newCat.key}`;
      const payload = sanitizeCategoryForCloud(newCat, cloudUser.uid);
      syncedCategoryKeysRef.current.add(`${cloudUser.uid}:${newCat.key}`);

      // Non-blocking setDoc: Firestore's persistentLocalCache writes to IndexedDB immediately
      // even when offline and automatically syncs to Cloud Firestore when internet reconnects.
      try {
        const writePromise = setDoc(doc(db, 'categories', docId), payload);
        writePromise.catch((err: any) => {
          syncedCategoryKeysRef.current.delete(`${cloudUser.uid}:${newCat.key}`);
          handleFirestoreError(err, OperationType.CREATE, `categories/${docId}`);
          const errMsg = err?.message || err?.code || 'Unable to save category to Firestore.';
          onCloudError?.(errMsg);
        });

        if (isCurrentlyOffline) {
          queuedOffline = true;
          cloudSynced = true;
        } else {
          // Wait briefly for quick server ACK or immediate permission-denied rejection without ever blocking offline/slow networks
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
      } catch (syncErr: any) {
        syncedCategoryKeysRef.current.delete(`${cloudUser.uid}:${newCat.key}`);
        handleFirestoreError(syncErr, OperationType.CREATE, `categories/${docId}`);
        cloudError = syncErr?.message || syncErr?.code || 'Unable to save category to Firestore.';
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
      try {
        window.localStorage.setItem('accessories_categories', JSON.stringify(next));
      } catch {}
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
      const docId = `${cloudUser.uid}_${key}`;
      const payload = sanitizeCategoryForCloud(finalCat, cloudUser.uid);
      try {
        const writePromise = setDoc(doc(db, 'categories', docId), payload, { merge: true });
        writePromise.catch((err: any) => {
          handleFirestoreError(err, OperationType.UPDATE, `categories/${docId}`);
          const errMsg = err?.message || err?.code || 'Unable to update category in Firestore.';
          onCloudError?.(errMsg);
        });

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
      } catch (syncErr: any) {
        handleFirestoreError(syncErr, OperationType.UPDATE, `categories/${docId}`);
        cloudError = syncErr?.message || syncErr?.code || 'Unable to update category in Firestore.';
      }
    }

    return { cloudSynced, queuedOffline, cloudError };
  };

  const deleteCategory = (key: string) => {
    try {
      const rawDel = window.localStorage.getItem('ap_deleted_category_keys');
      const parsed: string[] = rawDel ? JSON.parse(rawDel) : [];
      if (!parsed.includes(key)) {
        window.localStorage.setItem('ap_deleted_category_keys', JSON.stringify([...parsed, key]));
      }
    } catch {}

    setCategories((prev) => {
      const next = prev.filter((c) => c.key !== key);
      try {
        window.localStorage.setItem('accessories_categories', JSON.stringify(next));
      } catch {}
      return next;
    });
    setProducts((prevProducts) =>
      prevProducts.map((p) => (p.categoryKey === key ? { ...p, categoryKey: 'other' } : p))
    );

    DbRepository.deleteCategory(key).catch(console.error);

    const cloudUser = getActiveCloudUser();
    if (cloudUser && db) {
      syncedCategoryKeysRef.current.delete(`${cloudUser.uid}:${key}`);
      (async () => {
        try {
          await deleteDoc(doc(db, 'categories', `${cloudUser.uid}_${key}`));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `categories/${cloudUser.uid}_${key}`);
        }
      })();
    }
  };

  // =========================================================================
  // ACTIONS: TRANSACTIONS & POS ATOMIC WRITES
  // =========================================================================

  const addTransaction = (tx: Omit<Transaction, 'id'> & { date?: string; skipProductQuantityUpdate?: boolean }) => {
    const { skipProductQuantityUpdate, ...txData } = tx;
    const newTx: Transaction = {
      ...txData,
      id: `tx_${Math.random().toString(36).substring(2, 9)}`,
      date: txData.date || new Date().toISOString()
    } as Transaction;

    setTransactions((prev) => [newTx, ...prev]);

    // Update corresponding product quantity in state AND sync updated stock to Firestore
    let updatedProductForCloud: Product | null = null;
    if (!skipProductQuantityUpdate) {
      setProducts((prevProducts) =>
        prevProducts.map((p) => {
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
            const nextProd = { ...p, quantity: newQty, defectiveQuantity: newDefectiveQty, lastUpdated: new Date().toISOString() };
            updatedProductForCloud = nextProd;
            return nextProd;
          }
          return p;
        })
      );
    }

    // Atomic write to SQLite
    if (newTx.type === 'sale' || newTx.type === 'warranty_claim') {
      DbRepository.recordSaleTransaction(newTx, undefined, !skipProductQuantityUpdate).catch(console.error);
    } else {
      DbRepository.recordProcurementTransaction(newTx, !skipProductQuantityUpdate).catch(console.error);
    }

    if (isCloudAuthenticated && user && db) {
      setDoc(doc(db, 'transactions', `${user.uid}_${newTx.id}`), cleanFirestoreData({ ...newTx, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `transactions/${user.uid}_${newTx.id}`));

      // Also sync the updated product stock quantity to Firestore so other devices stay in sync
      if (!skipProductQuantityUpdate) {
        const targetProd = updatedProductForCloud || products.find((p) => p.id === tx.productId);
        if (targetProd) {
          let syncedQty = targetProd.quantity;
          let syncedDefective = targetProd.defectiveQuantity || 0;
          if (!updatedProductForCloud) {
            if (tx.type === 'sale') {
              syncedQty = Math.max(0, targetProd.quantity - tx.quantity);
            } else if (tx.type === 'warranty_claim') {
              syncedQty = Math.max(0, targetProd.quantity - tx.quantity);
              syncedDefective = (targetProd.defectiveQuantity || 0) + tx.quantity;
            } else {
              syncedQty = targetProd.quantity + tx.quantity;
            }
          }
          const prodDocId = `${user.uid}_${targetProd.id}`;
          setDoc(
            doc(db, 'products', prodDocId),
            cleanFirestoreData({
              ...targetProd,
              quantity: syncedQty,
              defectiveQuantity: syncedDefective,
              lastUpdated: new Date().toISOString(),
              userId: user.uid
            }),
            { merge: true }
          ).catch(err => handleFirestoreError(err, OperationType.UPDATE, `products/${prodDocId}`));
        }
      }
    }

    refreshDbStats();
    return newTx;
  };

  const deleteTransaction = (id: string) => {
    const txToDelete = transactions.find((t) => t.id === id);
    let revertedProductForCloud: Product | null = null;

    if (txToDelete) {
      setProducts((prevProducts) =>
        prevProducts.map((p) => {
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
            const nextProd = { ...p, quantity: newQty, defectiveQuantity: newDefectiveQty, lastUpdated: new Date().toISOString() };
            revertedProductForCloud = nextProd;
            return nextProd;
          }
          return p;
        })
      );
    }

    setTransactions((prev) => prev.filter((t) => t.id !== id));
    DbRepository.deleteTransaction(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'transactions', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `transactions/${user.uid}_${id}`)
      );

      // Sync reverted product stock quantity back to Firestore
      if (txToDelete) {
        const targetProd = revertedProductForCloud || products.find((p) => p.id === txToDelete.productId);
        if (targetProd) {
          let syncedQty = targetProd.quantity;
          let syncedDefective = targetProd.defectiveQuantity || 0;
          if (!revertedProductForCloud) {
            if (txToDelete.type === 'sale' || txToDelete.type === 'warranty_claim') {
              syncedQty = targetProd.quantity + txToDelete.quantity;
              if (txToDelete.type === 'warranty_claim') {
                syncedDefective = Math.max(0, (targetProd.defectiveQuantity || 0) - txToDelete.quantity);
              }
            } else if (txToDelete.type === 'procurement') {
              syncedQty = Math.max(0, targetProd.quantity - txToDelete.quantity);
            }
          }
          const prodDocId = `${user.uid}_${targetProd.id}`;
          setDoc(
            doc(db, 'products', prodDocId),
            cleanFirestoreData({
              ...targetProd,
              quantity: syncedQty,
              defectiveQuantity: syncedDefective,
              lastUpdated: new Date().toISOString(),
              userId: user.uid
            }),
            { merge: true }
          ).catch(err => handleFirestoreError(err, OperationType.UPDATE, `products/${prodDocId}`));
        }
      }
    }

    refreshDbStats();
  };

  const clearAllTransactions = async () => {
    const existingIds = transactions.map((t) => t.id);
    setTransactions([]);

    try {
      await DbRepository.clearAllTransactions();
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('accessories_transactions', JSON.stringify([]));
      }
    } catch (err) {
      console.error('Failed to clear SQLite transactions:', err);
    }

    if (isCloudAuthenticated && user && db && existingIds.length > 0) {
      try {
        const CHUNK_SIZE = 450;
        for (let i = 0; i < existingIds.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          existingIds.slice(i, i + CHUNK_SIZE).forEach((txId) => {
            batch.delete(doc(db, 'transactions', `${user.uid}_${txId}`));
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
    const newFrp: FrpRecord = {
      ...record,
      id: `frp_${Math.random().toString(36).substring(2, 9)}`,
      tokenNo: `FRP-${tokenNumber}`,
      date: record.date || new Date().toISOString()
    };

    setFrpRecords((prev) => [newFrp, ...prev]);

    // Save to SQLite with automatic field-level encryption for Aadhaar & IMEI
    DbRepository.saveFrpRecord(newFrp, addToLedger).catch(console.error);

    if (addToLedger && newFrp.charge > 0) {
      const repairTx: Transaction = {
        id: `tx_frp_${newFrp.id}`,
        type: 'sale',
        productId: 'repairing_frp_service',
        productName: `FRP/Unlock: ${newFrp.mobileBrand} ${newFrp.modelName} (${newFrp.workType})`,
        categoryKey: 'repairing',
        quantity: 1,
        unitPrice: newFrp.charge,
        date: newFrp.date,
        customerName: newFrp.customerType === 'other_shop' ? `${newFrp.shopName || ''} (${newFrp.customerName})` : newFrp.customerName,
        customerPhone: newFrp.customerMobile,
        paymentMode: newFrp.paymentMode,
        notes: `IMEI: ${maskImei(newFrp.imei1)}${newFrp.imei2 ? ' / ' + maskImei(newFrp.imei2) : ''} • Token: ${newFrp.tokenNo} • Baseband: ${newFrp.basebandVersion || 'N/A'}`,
        frpRecordId: newFrp.id
      };
      setTransactions((prev) => [repairTx, ...prev]);
    }

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newFrp.id}`;
      setDoc(doc(db, 'frp_records', docId), cleanFirestoreData({ ...newFrp, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `frp_records/${docId}`));
    }

    refreshDbStats();
    return newFrp;
  };

  const updateFrpRecord = (id: string, updates: Partial<FrpRecord>) => {
    if (!id) return;
    let targetFrp: FrpRecord | null = null;

    setFrpRecords((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const updated = { ...item, ...updates };
          targetFrp = updated;
          DbRepository.saveFrpRecord(updated, false).catch(console.error);
          return updated;
        }
        return item;
      })
    );

    if (targetFrp) {
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.frpRecordId === id || tx.id === `tx_frp_${id}`) {
            return {
              ...tx,
              unitPrice: updates.charge !== undefined ? Number(updates.charge) || 0 : tx.unitPrice,
              productName: `FRP/Unlock: ${targetFrp?.mobileBrand} ${targetFrp?.modelName} (${targetFrp?.workType})`,
              customerName: targetFrp?.customerName || tx.customerName,
              customerPhone: targetFrp?.customerMobile || tx.customerPhone
            };
          }
          return tx;
        })
      );
    }

    if (isCloudAuthenticated && user && db) {
      setDoc(doc(db, 'frp_records', `${user.uid}_${id}`), cleanFirestoreData({ ...(targetFrp || updates), userId: user.uid }), { merge: true })
        .catch(err => handleFirestoreError(err, OperationType.UPDATE, `frp_records/${user.uid}_${id}`));
    }

    refreshDbStats();
  };

  const deleteFrpRecord = (id: string) => {
    if (!id) return;
    setFrpRecords((prev) => prev.filter((r) => r.id !== id));
    setTransactions((prev) => prev.filter((t) => t.frpRecordId !== id && t.id !== `tx_frp_${id}`));

    DbRepository.deleteFrpRecord(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'frp_records', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `frp_records/${user.uid}_${id}`)
      );
    }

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
      updatedAt: now
    };

    setKhataParties((prev) => [newParty, ...prev]);
    DbRepository.saveKhataParty(newParty).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newParty.id}`;
      setDoc(doc(db, 'khata_parties', docId), cleanFirestoreData({ ...newParty, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `khata_parties/${docId}`));
    }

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
    let updatedPartyRef: KhataParty | null = null;

    setKhataParties((prev) =>
      prev.map((p) => {
        if (p.id === id) {
          const next: KhataParty = {
            ...p,
            ...updates,
            id,
            name: (updates.name !== undefined ? updates.name : p.name).trim().slice(0, 150),
            phone: (updates.phone !== undefined ? updates.phone : p.phone).trim().slice(0, 40),
            shopName: (updates.shopName !== undefined ? updates.shopName : (p.shopName || '')).trim().slice(0, 150),
            address: (updates.address !== undefined ? updates.address : (p.address || '')).trim().slice(0, 300),
            notes: (updates.notes !== undefined ? updates.notes : (p.notes || '')).trim().slice(0, 500),
            dueDate: (updates.dueDate !== undefined ? updates.dueDate : (p.dueDate || '')).trim().slice(0, 32),
            updatedAt: now
          };
          updatedPartyRef = next;
          DbRepository.saveKhataParty(next).catch(console.error);
          return next;
        }
        return p;
      })
    );

    if (isCloudAuthenticated && user && db && updatedPartyRef) {
      const docId = `${user.uid}_${id}`;
      setDoc(doc(db, 'khata_parties', docId), cleanFirestoreData({ ...(updatedPartyRef as KhataParty), userId: user.uid }), { merge: true })
        .catch(err => handleFirestoreError(err, OperationType.UPDATE, `khata_parties/${docId}`));
    }
  };

  const deleteKhataParty = (id: string) => {
    if (!id) return;
    const relatedEntryIds = khataEntries.filter((e) => e.partyId === id).map((e) => e.id);
    setKhataParties((prev) => prev.filter((p) => p.id !== id));
    setKhataEntries((prev) => prev.filter((e) => e.partyId !== id));
    DbRepository.deleteKhataParty(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'khata_parties', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `khata_parties/${user.uid}_${id}`)
      );
      if (relatedEntryIds.length > 0) {
        (async () => {
          try {
            const CHUNK_SIZE = 450;
            for (let i = 0; i < relatedEntryIds.length; i += CHUNK_SIZE) {
              const batch = writeBatch(db);
              relatedEntryIds.slice(i, i + CHUNK_SIZE).forEach((entryId) => {
                batch.delete(doc(db, 'khata_entries', `${user.uid}_${entryId}`));
              });
              await batch.commit();
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `khata_entries/party_${id}`);
          }
        })();
      }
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
      recordedBy: (entryInput.recordedBy || '').slice(0, 120)
    };

    setKhataEntries((prev) => [newEntry, ...prev]);
    setKhataParties((prev) =>
      prev
        .map((p) => (p.id === newEntry.partyId ? { ...p, updatedAt: now } : p))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    );

    DbRepository.saveKhataEntry(newEntry).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newEntry.id}`;
      setDoc(doc(db, 'khata_entries', docId), cleanFirestoreData({ ...newEntry, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `khata_entries/${docId}`));

      const matchedParty = khataParties.find((p) => p.id === newEntry.partyId);
      if (matchedParty) {
        const partyDocId = `${user.uid}_${matchedParty.id}`;
        setDoc(doc(db, 'khata_parties', partyDocId), cleanFirestoreData({ ...matchedParty, updatedAt: now, userId: user.uid }), { merge: true })
          .catch(err => handleFirestoreError(err, OperationType.UPDATE, `khata_parties/${partyDocId}`));
      }
    }

    return newEntry;
  };

  const deleteKhataEntry = (id: string) => {
    if (!id) return;
    setKhataEntries((prev) => prev.filter((e) => e.id !== id));
    DbRepository.deleteKhataEntry(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'khata_entries', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `khata_entries/${user.uid}_${id}`)
      );
    }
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
      recordedBy: (expInput.recordedBy || '').slice(0, 120)
    };

    setShopExpenses((prev) => [newExp, ...prev]);
    DbRepository.saveShopExpense(newExp).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newExp.id}`;
      setDoc(doc(db, 'shop_expenses', docId), cleanFirestoreData({ ...newExp, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `shop_expenses/${docId}`));
    }

    return newExp;
  };

  const deleteShopExpense = (id: string) => {
    if (!id) return;
    setShopExpenses((prev) => prev.filter((e) => e.id !== id));
    DbRepository.deleteShopExpense(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'shop_expenses', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `shop_expenses/${user.uid}_${id}`)
      );
    }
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
      closedAt: new Date().toISOString()
    };

    setGallaClosings((prev) => {
      const filtered = prev.filter((c) => c.dateKey !== closing.dateKey);
      return [closing, ...filtered].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    });

    DbRepository.saveGallaClosing(closing).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${closing.id}`;
      setDoc(doc(db, 'galla_closings', docId), cleanFirestoreData({ ...closing, userId: user.uid }), { merge: true })
        .catch(err => handleFirestoreError(err, OperationType.WRITE, `galla_closings/${docId}`));
    }

    return closing;
  };

  const deleteGallaClosing = (id: string) => {
    if (!id) return;
    setGallaClosings((prev) => prev.filter((c) => c.id !== id));
    DbRepository.deleteGallaClosing(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'galla_closings', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `galla_closings/${user.uid}_${id}`)
      );
    }
  };

  const syncShopProfileToCloud = (profile: ShopProfile) => {
    if (!isCloudAuthenticated || !user || !db) return;
    setDoc(
      doc(db, 'shop_profiles', user.uid),
      cleanFirestoreData({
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
        userId: user.uid
      }),
      { merge: true }
    ).catch((err) =>
      handleFirestoreError(err, OperationType.WRITE, `shop_profiles/${user.uid}`)
    );
  };

  const updateShopUpiId = (upiId: string) => {
    const cleaned = upiId.trim().slice(0, 100);
    setShopUpiIdState(cleaned);
    setShopProfileState((prev) => {
      const next = { ...prev, upiId: cleaned };
      syncShopProfileToCloud(next);
      return next;
    });
    DbRepository.setShopUpiId(cleaned).catch(console.error);
  };

  const updateShopProfile = (profile: ShopProfile) => {
    const next: ShopProfile = {
      shopName: (profile.shopName || DEFAULT_SHOP_PROFILE.shopName).trim().slice(0, 100),
      tagline: (profile.tagline || '').trim().slice(0, 140),
      address: (profile.address || '').trim().slice(0, 240),
      phone: (profile.phone || '').trim().slice(0, 40),
      gstin: (profile.gstin || '').trim().toUpperCase().slice(0, 30),
      upiId: (profile.upiId || '').trim().slice(0, 100),
      receiptFooter: (profile.receiptFooter || DEFAULT_SHOP_PROFILE.receiptFooter).trim().slice(0, 160),
      instagramHandle: (profile.instagramHandle || '').trim().slice(0, 80),
      instagramUrl: (profile.instagramUrl || '').trim().slice(0, 300)
    };
    setShopProfileState(next);
    setShopUpiIdState(next.upiId);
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
      updatedAt: now
    };

    setRepairJobs((prev) => [newJob, ...prev]);
    DbRepository.saveRepairJob(newJob).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      const docId = `${user.uid}_${newJob.id}`;
      setDoc(doc(db, 'repair_jobs', docId), cleanFirestoreData({ ...newJob, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `repair_jobs/${docId}`));
    }

    return newJob;
  };

  const updateRepairJob = (id: string, updates: Partial<RepairJob>) => {
    if (!id) return;
    const now = new Date().toISOString();

    setRepairJobs((prev) =>
      prev.map((j) => {
        if (j.id === id) {
          const next: RepairJob = {
            ...j,
            ...updates,
            id,
            customerName: (updates.customerName !== undefined ? updates.customerName : j.customerName).trim().slice(0, 150),
            customerPhone: (updates.customerPhone !== undefined ? updates.customerPhone : j.customerPhone).trim().slice(0, 40),
            deviceBrand: (updates.deviceBrand !== undefined ? updates.deviceBrand : j.deviceBrand).trim().slice(0, 80),
            deviceModel: (updates.deviceModel !== undefined ? updates.deviceModel : j.deviceModel).trim().slice(0, 120),
            problemDescription: (updates.problemDescription !== undefined ? updates.problemDescription : j.problemDescription).trim().slice(0, 500),
            accessoriesReceived: (updates.accessoriesReceived !== undefined ? updates.accessoriesReceived : (j.accessoriesReceived || [])).slice(0, 10),
            estimatedCost: Math.max(0, Number(updates.estimatedCost !== undefined ? updates.estimatedCost : j.estimatedCost) || 0),
            advancePaid: Math.max(0, Number(updates.advancePaid !== undefined ? updates.advancePaid : j.advancePaid) || 0),
            finalCost: Math.max(0, Number(updates.finalCost !== undefined ? updates.finalCost : j.finalCost) || 0),
            updatedAt: now
          };
          DbRepository.saveRepairJob(next).catch(console.error);
          if (isCloudAuthenticated && user && db) {
            const docId = `${user.uid}_${id}`;
            setDoc(doc(db, 'repair_jobs', docId), cleanFirestoreData({ ...next, userId: user.uid }), { merge: true })
              .catch(err => handleFirestoreError(err, OperationType.UPDATE, `repair_jobs/${docId}`));
          }
          return next;
        }
        return j;
      })
    );
  };

  const deleteRepairJob = (id: string) => {
    if (!id) return;
    setRepairJobs((prev) => prev.filter((j) => j.id !== id));
    DbRepository.deleteRepairJob(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'repair_jobs', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `repair_jobs/${user.uid}_${id}`)
      );
    }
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
    const snap = snapshots.find((s) => s.id === snapshotId);
    if (!snap) return false;
    restoreDatabase(snap.data.categories, snap.data.products, snap.data.transactions, snap.data.frpRecords);
    return true;
  };

  const removeSnapshot = async (snapshotId: string) => {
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
          try {
            window.localStorage.setItem('accessories_categories', JSON.stringify(finalCats));
          } catch {}
          finalCats.forEach(c => DbRepository.saveCategory(c).catch(console.error));
          return finalCats;
        });
      }
      if (newProducts && Array.isArray(newProducts)) {
        setProducts(newProducts);
        newProducts.forEach(p => DbRepository.saveProduct(p));
      }
      if (newTransactions && Array.isArray(newTransactions)) {
        setTransactions(newTransactions);
        newTransactions.forEach(t => {
          if (t.type === 'sale') DbRepository.recordSaleTransaction(t, undefined, false);
          else DbRepository.recordProcurementTransaction(t, false);
        });
      }
      if (newFrpRecords && Array.isArray(newFrpRecords)) {
        setFrpRecords(newFrpRecords);
        newFrpRecords.forEach(f => DbRepository.saveFrpRecord(f, false));
      }
      if (newKhataParties && Array.isArray(newKhataParties)) {
        setKhataParties(newKhataParties);
        newKhataParties.forEach(kp => DbRepository.saveKhataParty(kp));
      }
      if (newKhataEntries && Array.isArray(newKhataEntries)) {
        setKhataEntries(newKhataEntries);
        newKhataEntries.forEach(ke => DbRepository.saveKhataEntry(ke));
      }
      if (newShopExpenses && Array.isArray(newShopExpenses)) {
        setShopExpenses(newShopExpenses);
        newShopExpenses.forEach(ex => DbRepository.saveShopExpense(ex));
      }
      if (newGallaClosings && Array.isArray(newGallaClosings)) {
        setGallaClosings(newGallaClosings);
        newGallaClosings.forEach(gc => DbRepository.saveGallaClosing(gc));
      }
      if (newRepairJobs && Array.isArray(newRepairJobs)) {
        setRepairJobs(newRepairJobs);
        newRepairJobs.forEach(rj => DbRepository.saveRepairJob(rj));
      }
      if (newShopProfile && typeof newShopProfile === 'object') {
        const mergedProfile = { ...DEFAULT_SHOP_PROFILE, ...newShopProfile };
        setShopProfileState(mergedProfile);
        setShopUpiIdState(mergedProfile.upiId || '');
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
