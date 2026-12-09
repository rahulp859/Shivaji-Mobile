import { useState, useEffect, useRef } from 'react';
import { 
  collection, 
  query, 
  where, 
  limit,
  onSnapshot, 
  writeBatch,
  setDoc,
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
import { db, auth, googleProvider, isConfigured, handleFirestoreError, OperationType, cleanFirestoreData } from '../lib/firebase';
import { Category, DEFAULT_CATEGORIES, Product, Transaction, FrpRecord, KhataParty, KhataEntry, ShopExpense, GallaClosing, RepairJob, ShopProfile } from '../types';

export function useFirebase() {
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const activeUnsubsRef = useRef<(() => void)[]>([]);
  const isSigningOutRef = useRef<boolean>(false);
  const syncedDefaultCatsRef = useRef<Set<string>>(new Set());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [fbFromCache, setFbFromCache] = useState<boolean>(false);
  const [fbHasPendingWrites, setFbHasPendingWrites] = useState<boolean>(false);

  // Track live browser online/offline state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Local/shared Sync Code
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
      // Reset loaded state to trigger a re-sync
      setLoadedQueries({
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
      });
    }
  };

  // Determine active sync ID (prioritize Google UID or fallback to anonymous user UID or syncCode)
  const isGoogleAuth = !!user && !user.isAnonymous;
  const syncId = user ? user.uid : syncCode;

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
  const [loadedQueries, setLoadedQueries] = useState({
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
  });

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

  // --- Auth State Monitor with Mobile Redirect Support ---
  useEffect(() => {
    if (!auth) {
      setLoading(false);
      setLoadedQueries({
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
      });
      return;
    }

    // Capture mobile redirect login results if applicable
    getRedirectResult(auth)
      .then((result) => {
        if (result && result.user) {
          setLoadedQueries({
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
          });
          setUser(result.user);
          setAuthError(null);
        }
      })
      .catch((err: any) => {
        console.error("Firebase redirect result error:", err);
        if (err?.code === 'auth/unauthorized-domain') {
          setAuthError(`Domain unauthorized: ${window.location.hostname}. Please add it to Firebase Console > Authentication > Settings > Authorized domains.`);
        }
      });

    const unsubscribe = onAuthStateChanged(auth, (u) => {
      if (u && !u.isAnonymous) {
        setLoadedQueries({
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
        });
        setUser(u);
      } else {
        // Operate locally with SQLite when signed out (Anonymous Auth is disabled in Firebase Console)
        setUser(null);
        setLoading(false);
        setLoadedQueries({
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
        });
      }
    });

    return unsubscribe;
  }, []);

  // Helper to cleanly detach all active Firestore listeners (called before signOut and on cleanup)
  const detachAllListeners = () => {
    const unsubs = activeUnsubsRef.current;
    activeUnsubsRef.current = [];
    unsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {}
    });
  };

  // --- Real-Time Sync (Guarded to Verified Google Authenticated Sessions) ---
  useEffect(() => {
    detachAllListeners();

    if (
      !db ||
      !user ||
      user.isAnonymous ||
      isSigningOutRef.current ||
      !auth?.currentUser ||
      auth.currentUser.uid !== user.uid
    ) {
      setFbCategories([]);
      setFbShopProfile(null);
      setFbFromCache(false);
      setFbHasPendingWrites(false);
      setLoading(false);
      setLoadedQueries({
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
      });
      return;
    }

    setLoading(true);
    setLoadedQueries({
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
    });

    // Queries scoped to the active authenticated user with safe upper bounds
    const activeUserId = user.uid;
    const isSessionStillActive = () =>
      !isSigningOutRef.current && !!auth?.currentUser && auth.currentUser.uid === activeUserId;

    const categoriesQuery = query(collection(db, 'categories'), where('userId', '==', activeUserId), limit(200));
    const productsQuery = query(collection(db, 'products'), where('userId', '==', activeUserId), limit(1500));
    const transactionsQuery = query(collection(db, 'transactions'), where('userId', '==', activeUserId), limit(2000));
    const frpQuery = query(collection(db, 'frp_records'), where('userId', '==', activeUserId), limit(1500));
    const khataPartiesQuery = query(collection(db, 'khata_parties'), where('userId', '==', activeUserId), limit(1000));
    const khataEntriesQuery = query(collection(db, 'khata_entries'), where('userId', '==', activeUserId), limit(2500));
    const shopExpensesQuery = query(collection(db, 'shop_expenses'), where('userId', '==', activeUserId), limit(2000));
    const gallaClosingsQuery = query(collection(db, 'galla_closings'), where('userId', '==', activeUserId), limit(750));
    const repairJobsQuery = query(collection(db, 'repair_jobs'), where('userId', '==', activeUserId), limit(1500));

    // Track per-listener metadata so the header badge accurately reflects live cache & pending offline writes
    const syncMeta = {
      categories: { fromCache: false, hasPendingWrites: false },
      products: { fromCache: false, hasPendingWrites: false },
      transactions: { fromCache: false, hasPendingWrites: false }
    };
    const updateAggregatedSyncMeta = () => {
      setFbFromCache(
        syncMeta.categories.fromCache ||
        syncMeta.products.fromCache ||
        syncMeta.transactions.fromCache
      );
      setFbHasPendingWrites(
        syncMeta.categories.hasPendingWrites ||
        syncMeta.products.hasPendingWrites ||
        syncMeta.transactions.hasPendingWrites
      );
    };

    // 1. Sync Categories (includeMetadataChanges for offline cache & pending-write awareness + default category auto-sync)
    const unsubCategories = onSnapshot(
      categoriesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        syncMeta.categories.fromCache = snapshot.metadata.fromCache;
        syncMeta.categories.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        updateAggregatedSyncMeta();

        const items: Category[] = [];
        const existingKeys = new Set<string>();
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Category;
          const rawKey = docSnap.id.startsWith(`${activeUserId}_`)
            ? docSnap.id.substring(`${activeUserId}_`.length)
            : docSnap.id;
          const resolvedKey = (data.key || rawKey).trim();
          existingKeys.add(resolvedKey);
          items.push({
            key: resolvedKey,
            name: data.name || resolvedKey,
            icon: data.icon || 'Layers',
            gradientFrom: data.gradientFrom || '#5B8DEF',
            gradientTo: data.gradientTo || '#2DD4BF',
            userId: data.userId || activeUserId
          });
        });

        setFbCategories(items);
        setLoadedQueries(prev => ({ ...prev, categories: true }));

        // Auto-sync any missing default categories (including tempered_glass) non-blockingly into Firestore
        // When online, wait for server-confirmed snapshot (!fromCache) to avoid redundant writes; when offline, queue immediately
        const canSeedDefaults = !snapshot.metadata.fromCache || (typeof navigator !== 'undefined' && !navigator.onLine);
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
            const syncTag = `${activeUserId}:${defaultCat.key}`;
            if (!existingKeys.has(defaultCat.key) && !syncedDefaultCatsRef.current.has(syncTag)) {
              syncedDefaultCatsRef.current.add(syncTag);
              const docId = `${activeUserId}_${defaultCat.key}`;
              // Non-blocking setDoc so Firestore's persistentLocalCache queues immediately even offline
              setDoc(
                doc(db, 'categories', docId),
                {
                  name: defaultCat.name,
                  key: defaultCat.key,
                  icon: defaultCat.icon,
                  gradientFrom: defaultCat.gradientFrom,
                  gradientTo: defaultCat.gradientTo,
                  userId: activeUserId
                },
                { merge: true }
              ).catch((err) => {
                syncedDefaultCatsRef.current.delete(syncTag);
                if (isSessionStillActive()) {
                  handleFirestoreError(err, OperationType.CREATE, `categories/${docId}`);
                }
              });
            }
          });
        }
      },
      (error) => {
        if (isSessionStillActive()) {
          handleFirestoreError(error, OperationType.LIST, 'categories');
        }
        setLoadedQueries(prev => ({ ...prev, categories: true }));
      }
    );

    // 2. Sync Products
    const unsubProducts = onSnapshot(
      productsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        syncMeta.products.fromCache = snapshot.metadata.fromCache;
        syncMeta.products.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        updateAggregatedSyncMeta();

        const items: Product[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Product;
          const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
          items.push({
            ...data,
            id: data.id || rawId
          });
        });
        setFbProducts(items);
        setLoadedQueries(prev => ({ ...prev, products: true }));
      },
      (error) => {
        if (isSessionStillActive()) {
          handleFirestoreError(error, OperationType.LIST, 'products');
        }
        setLoadedQueries(prev => ({ ...prev, products: true }));
      }
    );

    // 3. Sync Transactions
    const unsubTransactions = onSnapshot(
      transactionsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        syncMeta.transactions.fromCache = snapshot.metadata.fromCache;
        syncMeta.transactions.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        updateAggregatedSyncMeta();

        const items: Transaction[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Transaction;
          const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
          items.push({
            ...data,
            id: data.id || rawId
          });
        });
        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setFbTransactions(items);
        setLoadedQueries(prev => ({ ...prev, transactions: true }));
      },
      (error) => {
        if (isSessionStillActive()) {
          handleFirestoreError(error, OperationType.LIST, 'transactions');
        }
        setLoadedQueries(prev => ({ ...prev, transactions: true }));
      }
    );

    // 4. Sync FRP Records
    const unsubFrp = onSnapshot(frpQuery, (snapshot) => {
      const items: FrpRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as FrpRecord;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({
          ...data,
          id: data.id || rawId
        });
      });
      items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setFbFrpRecords(items);
      setLoadedQueries(prev => ({ ...prev, frpRecords: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'frp_records');
      }
      setLoadedQueries(prev => ({ ...prev, frpRecords: true }));
    });

    // 5. Sync Khata Parties
    const unsubKhataParties = onSnapshot(khataPartiesQuery, (snapshot) => {
      const items: KhataParty[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as KhataParty;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({ ...data, id: data.id || rawId });
      });
      items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      setFbKhataParties(items);
      setLoadedQueries(prev => ({ ...prev, khataParties: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'khata_parties');
      }
      setLoadedQueries(prev => ({ ...prev, khataParties: true }));
    });

    // 6. Sync Khata Entries
    const unsubKhataEntries = onSnapshot(khataEntriesQuery, (snapshot) => {
      const items: KhataEntry[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as KhataEntry;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({ ...data, id: data.id || rawId });
      });
      items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setFbKhataEntries(items);
      setLoadedQueries(prev => ({ ...prev, khataEntries: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'khata_entries');
      }
      setLoadedQueries(prev => ({ ...prev, khataEntries: true }));
    });

    // 7. Sync Shop Expenses
    const unsubShopExpenses = onSnapshot(shopExpensesQuery, (snapshot) => {
      const items: ShopExpense[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as ShopExpense;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({ ...data, id: data.id || rawId });
      });
      items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setFbShopExpenses(items);
      setLoadedQueries(prev => ({ ...prev, shopExpenses: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'shop_expenses');
      }
      setLoadedQueries(prev => ({ ...prev, shopExpenses: true }));
    });

    // 8. Sync Galla Closings
    const unsubGallaClosings = onSnapshot(gallaClosingsQuery, (snapshot) => {
      const items: GallaClosing[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as GallaClosing;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({ ...data, id: data.id || rawId });
      });
      items.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      setFbGallaClosings(items);
      setLoadedQueries(prev => ({ ...prev, gallaClosings: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'galla_closings');
      }
      setLoadedQueries(prev => ({ ...prev, gallaClosings: true }));
    });

    // 9. Sync Repair Jobs
    const unsubRepairJobs = onSnapshot(repairJobsQuery, (snapshot) => {
      const items: RepairJob[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as RepairJob;
        const rawId = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({ ...data, id: data.id || rawId });
      });
      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setFbRepairJobs(items);
      setLoadedQueries(prev => ({ ...prev, repairJobs: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.LIST, 'repair_jobs');
      }
      setLoadedQueries(prev => ({ ...prev, repairJobs: true }));
    });

    // 10. Sync Shop Profile
    const shopProfileRef = doc(db, 'shop_profiles', activeUserId);
    const unsubShopProfile = onSnapshot(shopProfileRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as ShopProfile & { userId?: string; updatedAt?: string };
        setFbShopProfile({
          shopName: data.shopName || '',
          tagline: data.tagline || '',
          address: data.address || '',
          phone: data.phone || '',
          gstin: data.gstin || '',
          upiId: data.upiId || '',
          receiptFooter: data.receiptFooter || '',
          instagramHandle: data.instagramHandle || '',
          instagramUrl: data.instagramUrl || ''
        });
      } else {
        setFbShopProfile(null);
      }
      setLoadedQueries(prev => ({ ...prev, shopProfile: true }));
    }, (error) => {
      if (isSessionStillActive()) {
        handleFirestoreError(error, OperationType.GET, `shop_profiles/${activeUserId}`);
      }
      setLoadedQueries(prev => ({ ...prev, shopProfile: true }));
    });

    activeUnsubsRef.current = [
      unsubCategories,
      unsubProducts,
      unsubTransactions,
      unsubFrp,
      unsubKhataParties,
      unsubKhataEntries,
      unsubShopExpenses,
      unsubGallaClosings,
      unsubRepairJobs,
      unsubShopProfile
    ];

    // Set loading false once we get first responses or timeout
    const checkLoadedTimer = setTimeout(() => {
      setLoading(false);
    }, 1500);

    return () => {
      detachAllListeners();
      clearTimeout(checkLoadedTimer);
    };
  }, [user, db]);

  // Turn off initial loading state when dbLoaded or after timeout
  useEffect(() => {
    if (dbLoaded) {
      setLoading(false);
    }
  }, [dbLoaded]);

  // --- Authentication Actions (Popup-first for iframe & preview compatibility) ---
  const login = async (): Promise<{ success: boolean; error?: string }> => {
    if (!auth || !googleProvider) {
      return { success: false, error: 'Firebase Auth is not initialized.' };
    }
    setAuthError(null);

    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result && result.user) {
        setUser(result.user);
        return { success: true };
      }
    } catch (popupError: any) {
      console.warn("Popup sign-in failed:", popupError);
      const errorCode = popupError?.code || '';

      if (errorCode === 'auth/unauthorized-domain') {
        const errorMsg = `Domain '${window.location.hostname}' is not authorized in Firebase Console > Authentication > Settings > Authorized Domains.`;
        setAuthError(errorMsg);
        return { success: false, error: errorMsg };
      }

      if (errorCode === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return { success: true };
        } catch (redirectError: any) {
          const redirectMsg = redirectError?.message || 'Login failed.';
          setAuthError(redirectMsg);
          return { success: false, error: redirectMsg };
        }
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
      // Detach all Firestore real-time listeners BEFORE clearing auth token to prevent permission-denied errors
      detachAllListeners();
      setFbShopProfile(null);
      setUser(null);
      await signOut(auth);
    } catch (error) {
      console.error("Logout error:", error);
    } finally {
      isSigningOutRef.current = false;
    }
  };

  // --- Push Offline local state to Cloud in safe chunked batches (<= 450 ops/batch) ---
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
    localShopProfile?: ShopProfile
  ) => {
    if (!db || !user || user.isAnonymous) return;

    try {
      const activeUserId = user.uid;
      const operations: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];

      // 1. Categories
      localCategories.forEach((cat) => {
        const cleanKey = String(cat.key || '').trim().slice(0, 80);
        if (!cleanKey) return;
        const docId = `${activeUserId}_${cleanKey}`;
        operations.push({
          ref: doc(db, 'categories', docId),
          data: {
            key: cleanKey,
            name: String(cat.name || cleanKey).trim().slice(0, 100),
            icon: String(cat.icon || 'Layers').trim().slice(0, 60),
            gradientFrom: String(cat.gradientFrom || '#5B8DEF').trim().slice(0, 32),
            gradientTo: String(cat.gradientTo || '#2DD4BF').trim().slice(0, 32),
            userId: activeUserId
          }
        });
      });

      // 2. Products
      localProducts.forEach((prod) => {
        const docId = `${activeUserId}_${prod.id}`;
        operations.push({
          ref: doc(db, 'products', docId),
          data: cleanFirestoreData({ ...prod, userId: activeUserId })
        });
      });

      // 3. Transactions
      localTransactions.forEach((tx) => {
        const docId = `${activeUserId}_${tx.id}`;
        operations.push({
          ref: doc(db, 'transactions', docId),
          data: cleanFirestoreData({ ...tx, userId: activeUserId })
        });
      });

      // 4. FRP Records
      if (localFrpRecords) {
        localFrpRecords.forEach((frp) => {
          const docId = `${activeUserId}_${frp.id}`;
          operations.push({
            ref: doc(db, 'frp_records', docId),
            data: cleanFirestoreData({ ...frp, userId: activeUserId })
          });
        });
      }

      // 5. Khata Parties
      if (localKhataParties) {
        localKhataParties.forEach((party) => {
          const docId = `${activeUserId}_${party.id}`;
          operations.push({
            ref: doc(db, 'khata_parties', docId),
            data: cleanFirestoreData({ ...party, userId: activeUserId })
          });
        });
      }

      // 6. Khata Entries
      if (localKhataEntries) {
        localKhataEntries.forEach((entry) => {
          const docId = `${activeUserId}_${entry.id}`;
          operations.push({
            ref: doc(db, 'khata_entries', docId),
            data: cleanFirestoreData({ ...entry, userId: activeUserId })
          });
        });
      }

      // 7. Shop Expenses
      if (localShopExpenses) {
        localShopExpenses.forEach((exp) => {
          const docId = `${activeUserId}_${exp.id}`;
          operations.push({
            ref: doc(db, 'shop_expenses', docId),
            data: cleanFirestoreData({ ...exp, userId: activeUserId })
          });
        });
      }

      // 8. Galla Closings
      if (localGallaClosings) {
        localGallaClosings.forEach((gc) => {
          const docId = `${activeUserId}_${gc.id}`;
          operations.push({
            ref: doc(db, 'galla_closings', docId),
            data: cleanFirestoreData({ ...gc, userId: activeUserId })
          });
        });
      }

      // 9. Repair Jobs
      if (localRepairJobs) {
        localRepairJobs.forEach((rj) => {
          const docId = `${activeUserId}_${rj.id}`;
          operations.push({
            ref: doc(db, 'repair_jobs', docId),
            data: cleanFirestoreData({ ...rj, userId: activeUserId })
          });
        });
      }

      // 10. Shop Profile
      if (localShopProfile && localShopProfile.shopName?.trim()) {
        operations.push({
          ref: doc(db, 'shop_profiles', activeUserId),
          data: cleanFirestoreData({
            shopName: localShopProfile.shopName.trim().slice(0, 120),
            tagline: (localShopProfile.tagline || '').trim().slice(0, 200),
            address: (localShopProfile.address || '').trim().slice(0, 300),
            phone: (localShopProfile.phone || '').trim().slice(0, 40),
            gstin: (localShopProfile.gstin || '').trim().slice(0, 32),
            upiId: (localShopProfile.upiId || '').trim().slice(0, 120),
            receiptFooter: (localShopProfile.receiptFooter || '').trim().slice(0, 240),
            instagramHandle: (localShopProfile.instagramHandle || '').trim().slice(0, 80),
            instagramUrl: (localShopProfile.instagramUrl || '').trim().slice(0, 300),
            updatedAt: new Date().toISOString(),
            userId: activeUserId
          })
        });
      }

      // Commit in safe chunks of 450 (Firestore hard limit is 500 per batch)
      const CHUNK_SIZE = 450;
      for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        const chunk = operations.slice(i, i + CHUNK_SIZE);
        chunk.forEach(({ ref, data }) => {
          batch.set(ref, data, { merge: true });
        });
        await batch.commit();
      }

      console.log(`Successfully pushed ${operations.length} records to Firestore in ${Math.ceil(operations.length / CHUNK_SIZE) || 1} batch(es)!`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'pushLocalToCloud');
      console.error("Push Local state to Cloud failed:", error);
      throw error;
    }
  };

  return {
    user,
    isGoogleAuth,
    authError,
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
    dbLoaded,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    login,
    logout,
    pushLocalToCloud,
    isConfigured
  };
}
