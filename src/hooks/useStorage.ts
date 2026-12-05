import { useState, useEffect, useCallback } from 'react';
import { Product, Transaction, Category, DEFAULT_CATEGORIES, FrpRecord } from '../types';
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
  fbFrpRecords?: FrpRecord[]
) {
  const user = typeof userParam === 'string' ? null : userParam;
  const isCloudAuthenticated = !!(auth?.currentUser && user && !user.isAnonymous);

  const ensureDefaultCategories = (cats: Category[]): Category[] => {
    const merged = [...cats];
    DEFAULT_CATEGORIES.forEach(defaultCat => {
      if (!merged.some(c => c.key === defaultCat.key)) {
        merged.push(defaultCat);
      }
    });
    return merged;
  };

  // 1. Core States
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [products, setProducts] = useState<Product[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [frpRecords, setFrpRecords] = useState<FrpRecord[]>([]);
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
        const autoCfg = await DbRepository.getAutoBackupConfig();

        if (isMounted) {
          setCategories(ensureDefaultCategories(dbCats));
          setProducts(dbProds);
          setTransactions(dbTxs);
          setFrpRecords(dbFrp);
          setAutoBackupConfigState(autoCfg);
          setIsDbInitialized(true);

          await refreshDbStats();
          console.log(`✅ SQLite shop.db Ready: ${dbProds.length} Products, ${dbTxs.length} Transactions, ${dbFrp.length} FRP Records.`);
        }
      } catch (err) {
        console.error('SQLite initialization failed:', err);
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

    const hasCloudData = fbCategories.length > 0 || fbProducts.length > 0 || fbTransactions.length > 0 || (fbFrpRecords && fbFrpRecords.length > 0);

    if (!hasCloudData) {
      const alreadyUploadedKey = `auto_uploaded_sqlite_v1_${user.uid}`;
      const alreadyUploaded = localStorage.getItem(alreadyUploadedKey) === 'true';

      if (!alreadyUploaded && (products.length > 0 || transactions.length > 0 || frpRecords.length > 0)) {
        localStorage.setItem(alreadyUploadedKey, 'true');

        if (db && auth?.currentUser) {
          const ops: { ref: ReturnType<typeof doc>; data: Record<string, any> }[] = [];
          categories.forEach((cat) => {
            ops.push({
              ref: doc(db, 'categories', `${user.uid}_${cat.key}`),
              data: cleanFirestoreData({ ...cat, userId: user.uid })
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
  }, [isCloudAuthenticated, user?.uid, dbLoaded, fbCategories, fbProducts, fbTransactions, fbFrpRecords, categories, products, transactions, frpRecords]);

  // =========================================================================
  // ACTIONS: PRODUCTS
  // =========================================================================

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
        setDoc(doc(db, 'products', docId), cleanFirestoreData({ ...mergedProduct, id: existing.id, userId: user.uid }), { merge: true })
          .catch(err => handleFirestoreError(err, OperationType.UPDATE, `products/${docId}`));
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
      setDoc(doc(db, 'products', docId), cleanFirestoreData({ ...newProduct, id: newProduct.id, userId: user.uid }), { merge: true })
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `products/${docId}`));
    }

    refreshDbStats();
    return newProduct;
  };

  const updateProduct = (id: string, updatedFields: Partial<Product>) => {
    if (!id) return;
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id === id) {
          const finalProduct: Product = {
            ...p,
            ...updatedFields,
            id,
            lastUpdated: new Date().toISOString()
          };

          DbRepository.updateProductFields(id, updatedFields).catch(console.error);

          if (isCloudAuthenticated && user && db) {
            const docId = `${user.uid}_${id}`;
            setDoc(doc(db, 'products', docId), cleanFirestoreData({ ...finalProduct, id, userId: user.uid }), { merge: true })
              .catch(err => handleFirestoreError(err, OperationType.UPDATE, `products/${docId}`));
          }

          if (updatedFields.quantity !== undefined && updatedFields.quantity > p.quantity) {
            const addedQty = updatedFields.quantity - p.quantity;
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

          return finalProduct;
        }
        return p;
      })
    );
    refreshDbStats();
  };

  const deleteProduct = (id: string) => {
    if (!id) return;
    const relatedTxIds = transactions.filter((t) => t.productId === id).map((t) => t.id);

    setProducts((prev) => prev.filter((p) => p.id !== id));
    setTransactions((prevTx) => prevTx.filter((t) => t.productId !== id));

    DbRepository.deleteProduct(id).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'products', `${user.uid}_${id}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `products/${user.uid}_${id}`)
      );
      if (relatedTxIds.length > 0) {
        (async () => {
          try {
            const CHUNK_SIZE = 450;
            for (let i = 0; i < relatedTxIds.length; i += CHUNK_SIZE) {
              const batch = writeBatch(db);
              relatedTxIds.slice(i, i + CHUNK_SIZE).forEach((txId) => {
                batch.delete(doc(db, 'transactions', `${user.uid}_${txId}`));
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

  const addNewCategory = (name: string, icon: string, gradientFrom: string, gradientTo: string) => {
    const trimmed = name.trim();
    if (!trimmed) return null;

    const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const randHash = Math.random().toString(36).substring(2, 6);
    const key = `custom_${slug || 'cat'}_${randHash}`;

    const newCat: Category = {
      key,
      name: trimmed,
      icon,
      gradientFrom,
      gradientTo
    };

    setCategories((prev) => [...prev, newCat]);
    DbRepository.saveCategory(newCat).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      setDoc(doc(db, 'categories', `${user.uid}_${newCat.key}`), cleanFirestoreData({ ...newCat, userId: user.uid }))
        .catch(err => handleFirestoreError(err, OperationType.CREATE, `categories/${user.uid}_${newCat.key}`));
    }

    refreshDbStats();
    return newCat;
  };

  const updateCategory = (key: string, updatedFields: Partial<Category>) => {
    setCategories((prev) =>
      prev.map((c) => {
        if (c.key === key) {
          const finalCat = { ...c, ...updatedFields };
          DbRepository.updateCategory(key, updatedFields).catch(console.error);
          if (isCloudAuthenticated && user && db) {
            setDoc(doc(db, 'categories', `${user.uid}_${key}`), cleanFirestoreData({ ...finalCat, userId: user.uid }))
              .catch(err => handleFirestoreError(err, OperationType.UPDATE, `categories/${user.uid}_${key}`));
          }
          return finalCat;
        }
        return c;
      })
    );
  };

  const deleteCategory = (key: string) => {
    setCategories((prev) => prev.filter((c) => c.key !== key));
    setProducts((prevProducts) =>
      prevProducts.map((p) => (p.categoryKey === key ? { ...p, categoryKey: 'other' } : p))
    );

    DbRepository.deleteCategory(key).catch(console.error);

    if (isCloudAuthenticated && user && db) {
      deleteDoc(doc(db, 'categories', `${user.uid}_${key}`)).catch(err =>
        handleFirestoreError(err, OperationType.DELETE, `categories/${user.uid}_${key}`)
      );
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
    const tokenNumber = 1000 + frpRecords.length + 1;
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
      setCategories(dbCats);
      setProducts(dbProds);
      setTransactions(dbTxs);
      setFrpRecords(dbFrp);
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
    newFrpRecords?: FrpRecord[]
  ) => {
    try {
      if (newCategories && Array.isArray(newCategories)) {
        setCategories(newCategories.length > 0 ? newCategories : DEFAULT_CATEGORIES);
        newCategories.forEach(c => DbRepository.saveCategory(c));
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

      markAsSynced();
      refreshDbStats();
    } catch (err) {
      console.error("Database restoration error:", err);
      alert("❌ Data Restoration Error: Failed to write to SQLite shop.db");
    }
  };

  return {
    categories,
    products,
    transactions,
    frpRecords,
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
    restoreDatabase,
    isSynced,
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
