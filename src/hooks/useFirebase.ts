import { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  where, 
  limit,
  onSnapshot, 
  writeBatch,
  doc,
  setDoc
} from 'firebase/firestore';
import { 
  onAuthStateChanged, 
  User, 
  signInWithPopup, 
  signInWithRedirect, 
  getRedirectResult, 
  signOut, 
  signInAnonymously 
} from 'firebase/auth';
import { db, auth, googleProvider, isConfigured, handleFirestoreError, OperationType, cleanFirestoreData } from '../lib/firebase';
import { Category, Product, Transaction, FrpRecord } from '../types';

export function useFirebase() {
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
      setLoadedQueries({ categories: false, products: false, transactions: false, frpRecords: false });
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
  const [loadedQueries, setLoadedQueries] = useState({ categories: false, products: false, transactions: false, frpRecords: false });

  const dbLoaded = loadedQueries.categories && loadedQueries.products && loadedQueries.transactions && loadedQueries.frpRecords;

  // --- Auth State Monitor with Mobile Redirect Support ---
  useEffect(() => {
    if (!auth) {
      setLoading(false);
      setLoadedQueries({ categories: true, products: true, transactions: true, frpRecords: true });
      return;
    }

    // Capture mobile redirect login results if applicable
    getRedirectResult(auth)
      .then((result) => {
        if (result && result.user) {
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

    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (u) {
        setUser(u);
      } else {
        try {
          // Attempt anonymous sign-in if enabled in Firebase Console; otherwise operate locally
          await signInAnonymously(auth);
        } catch (err: any) {
          // If Anonymous Auth is disabled in Firebase Console (admin-restricted-operation), silently fallback to local storage
          setUser(null);
          setLoading(false);
          setLoadedQueries({ categories: true, products: true, transactions: true, frpRecords: true });
        }
      }
    });

    return unsubscribe;
  }, []);

  // --- Real-Time Sync (Guarded to Verified Google Authenticated Sessions) ---
  useEffect(() => {
    if (!db || !user || user.isAnonymous) {
      setLoading(false);
      setLoadedQueries({ categories: true, products: true, transactions: true, frpRecords: true });
      return;
    }

    setLoading(true);

    // Queries scoped to the active authenticated user with safe upper bounds
    const activeUserId = user.uid;
    const categoriesQuery = query(collection(db, 'categories'), where('userId', '==', activeUserId), limit(200));
    const productsQuery = query(collection(db, 'products'), where('userId', '==', activeUserId), limit(1500));
    const transactionsQuery = query(collection(db, 'transactions'), where('userId', '==', activeUserId), limit(2000));
    const frpQuery = query(collection(db, 'frp_records'), where('userId', '==', activeUserId), limit(1500));

    // 1. Sync Categories
    const unsubCategories = onSnapshot(categoriesQuery, (snapshot) => {
      const items: Category[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as Category;
        const rawKey = docSnap.id.startsWith(`${activeUserId}_`) ? docSnap.id.substring(`${activeUserId}_`.length) : docSnap.id;
        items.push({
          ...data,
          key: data.key || rawKey
        });
      });
      setFbCategories(items);
      setLoadedQueries(prev => ({ ...prev, categories: true }));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'categories');
      setLoadedQueries(prev => ({ ...prev, categories: true }));
    });

    // 2. Sync Products
    const unsubProducts = onSnapshot(productsQuery, (snapshot) => {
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
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'products');
      setLoadedQueries(prev => ({ ...prev, products: true }));
    });

    // 3. Sync Transactions
    const unsubTransactions = onSnapshot(transactionsQuery, (snapshot) => {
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
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'transactions');
      setLoadedQueries(prev => ({ ...prev, transactions: true }));
    });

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
      handleFirestoreError(error, OperationType.LIST, 'frp_records');
      setLoadedQueries(prev => ({ ...prev, frpRecords: true }));
    });

    // Set loading false once we get first responses or timeout
    const checkLoadedTimer = setTimeout(() => {
      setLoading(false);
    }, 1500);

    return () => {
      unsubCategories();
      unsubProducts();
      unsubTransactions();
      unsubFrp();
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
    try {
      await signOut(auth);
      await signInAnonymously(auth);
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  // --- Push Offline local state to Cloud in safe chunked batches (<= 450 ops/batch) ---
  const pushLocalToCloud = async (
    localCategories: Category[],
    localProducts: Product[],
    localTransactions: Transaction[],
    localFrpRecords?: FrpRecord[]
  ) => {
    if (!db || !user || user.isAnonymous) return;

    try {
      const activeUserId = user.uid;
      const operations: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];

      // 1. Categories
      localCategories.forEach((cat) => {
        const docId = `${activeUserId}_${cat.key}`;
        operations.push({
          ref: doc(db, 'categories', docId),
          data: cleanFirestoreData({ ...cat, userId: activeUserId })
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
    fbProducts,
    fbTransactions,
    fbFrpRecords,
    dbLoaded,
    login,
    logout,
    pushLocalToCloud,
    isConfigured
  };
}
