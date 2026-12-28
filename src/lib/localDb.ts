/**
 * Local Desktop IndexedDB Storage Engine
 * Provides persistent, zero-cloud, high-capacity local storage directly inside the user's browser / desktop system.
 */

const DB_NAME = 'ShivajiDesktopDB';
const DB_VERSION = 1;
const STORE_DATA = 'app_data';
const STORE_SNAPSHOTS = 'snapshots';

export type RecycleBinCollection =
  | 'products'
  | 'transactions'
  | 'frp_records'
  | 'khata_parties'
  | 'khata_entries';

export interface RecycleBinItem {
  binId: string;
  collection: RecycleBinCollection;
  id: string;
  label: string;
  subLabel?: string;
  deletedAt: string;
  data: Record<string, any>;
  relatedTransactions?: any[];
  relatedKhataEntries?: any[];
  linkedFrpRecord?: any;
}

const RECYCLE_BIN_KEY = 'recycle_bin_v1';
const MAX_RECYCLE_BIN_ITEMS = 200;

export interface LocalSnapshot {
  id: string;
  timestamp: string;
  label: string;
  isAuto: boolean;
  productsCount: number;
  transactionsCount: number;
  frpCount?: number;
  khataPartiesCount?: number;
  khataEntriesCount?: number;
  repairJobsCount?: number;
  data: {
    categories: any[];
    products: any[];
    transactions: any[];
    frpRecords?: any[];
    khataParties?: any[];
    khataEntries?: any[];
    shopExpenses?: any[];
    gallaClosings?: any[];
    repairJobs?: any[];
    shopProfile?: any;
  };
}

let dbInstance: IDBDatabase | null = null;
let dbInitPromise: Promise<IDBDatabase> | null = null;

export async function getLocalDB(): Promise<IDBDatabase> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_DATA)) {
        db.createObjectStore(STORE_DATA, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snapshotStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        snapshotStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = (event.target as IDBOpenDBRequest).result;
      dbInstance.onversionchange = () => {
        dbInstance?.close();
        dbInstance = null;
      };
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      console.error('IndexedDB open error:', (event.target as IDBOpenDBRequest).error);
      reject((event.target as IDBOpenDBRequest).error);
    };
  });

  return dbInitPromise;
}

export async function getIndexedDBItem<T = any>(key: string): Promise<T | null> {
  try {
    const db = await getLocalDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DATA, 'readonly');
      const store = tx.objectStore(STORE_DATA);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result ? req.result.value : null);
      };
      req.onerror = () => {
        console.warn(`IndexedDB read failed for key ${key}`);
        resolve(null);
      };
    });
  } catch (err) {
    console.warn('IndexedDB unavailable, falling back to LocalStorage', err);
    return null;
  }
}

export async function setIndexedDBItem(key: string, value: any): Promise<boolean> {
  try {
    const db = await getLocalDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DATA, 'readwrite');
      const store = tx.objectStore(STORE_DATA);
      store.put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch (err) {
    console.warn('IndexedDB write error:', err);
    return false;
  }
}

export async function loadRecycleBin(): Promise<RecycleBinItem[]> {
  try {
    const stored = await getIndexedDBItem<RecycleBinItem[]>(RECYCLE_BIN_KEY);
    if (Array.isArray(stored)) {
      return stored.slice(0, MAX_RECYCLE_BIN_ITEMS);
    }
  } catch {}
  return [];
}

export async function saveRecycleBin(items: RecycleBinItem[]): Promise<boolean> {
  const trimmed = (Array.isArray(items) ? items : []).slice(0, MAX_RECYCLE_BIN_ITEMS);
  return setIndexedDBItem(RECYCLE_BIN_KEY, trimmed);
}

/**
 * Creates an automatic or manual local backup snapshot in IndexedDB.
 * Keeps the most recent 14 snapshots to preserve ~2 weeks of daily history.
 */
export async function createLocalSnapshot(
  label: string,
  data: LocalSnapshot['data'],
  isAuto = true
): Promise<LocalSnapshot | null> {
  try {
    const db = await getLocalDB();
    const snapshot: LocalSnapshot = {
      id: `snap_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      label: label || (isAuto ? 'Auto Backup Snapshot' : 'Manual Local Backup'),
      isAuto,
      productsCount: data.products?.length || 0,
      transactionsCount: data.transactions?.length || 0,
      frpCount: data.frpRecords?.length || 0,
      khataPartiesCount: data.khataParties?.length || 0,
      khataEntriesCount: data.khataEntries?.length || 0,
      repairJobsCount: data.repairJobs?.length || 0,
      data
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      store.put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Cleanup: keep last 14 snapshots
    const allSnaps = await getLocalSnapshots();
    if (allSnaps.length > 14) {
      const snapsToDelete = allSnaps.slice(14);
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      snapsToDelete.forEach((s) => store.delete(s.id));
    }

    return snapshot;
  } catch (e) {
    console.warn('Failed to save snapshot:', e);
    return null;
  }
}

export async function getLocalSnapshots(): Promise<LocalSnapshot[]> {
  try {
    const db = await getLocalDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const results: LocalSnapshot[] = req.result || [];
        // Sort newest first
        results.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        resolve(results);
      };
      req.onerror = () => resolve([]);
    });
  } catch (err) {
    return [];
  }
}

export async function deleteLocalSnapshot(id: string): Promise<boolean> {
  try {
    const db = await getLocalDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

export async function getLocalDatabaseStats(): Promise<{
  storageType: string;
  usageEstimateKb: number;
  productsCount: number;
  transactionsCount: number;
  categoriesCount: number;
  snapshotsCount: number;
}> {
  let productsCount = 0;
  let transactionsCount = 0;
  let categoriesCount = 0;
  let snapshotsCount = 0;
  let usageEstimateKb = 0;

  try {
    const products = await getIndexedDBItem<any[]>('accessories_products');
    const txs = await getIndexedDBItem<any[]>('accessories_transactions');
    const cats = await getIndexedDBItem<any[]>('accessories_categories');
    const snaps = await getLocalSnapshots();

    productsCount = products?.length || 0;
    transactionsCount = txs?.length || 0;
    categoriesCount = cats?.length || 0;
    snapshotsCount = snaps.length;

    const dataString = JSON.stringify({ products, txs, cats, snaps });
    usageEstimateKb = Math.round((dataString.length * 2) / 1024);
  } catch (e) {
    // fallback
  }

  return {
    storageType: 'IndexedDB (Local Desktop Database)',
    usageEstimateKb: Math.max(usageEstimateKb, 15),
    productsCount,
    transactionsCount,
    categoriesCount,
    snapshotsCount
  };
}

/**
 * Downloads a complete, timestamped JSON backup file to the user's PC
 */
export function downloadLocalBackupFile(data: {
  categories: any[];
  products: any[];
  transactions: any[];
  frpRecords?: any[];
  storeName?: string;
}) {
  const backupObject = {
    appName: 'Shivaji Mobile Accessories Cockpit',
    version: '2.4.0',
    storageMode: 'Local Desktop Database (IndexedDB)',
    exportedAt: new Date().toISOString(),
    storeName: data.storeName || 'Shivaji Mobile Accessories & Repairing',
    totalProducts: data.products?.length || 0,
    totalTransactions: data.transactions?.length || 0,
    totalFrpRecords: data.frpRecords?.length || 0,
    categories: data.categories || [],
    products: data.products || [],
    transactions: data.transactions || [],
    frpRecords: data.frpRecords || []
  };

  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backupObject, null, 2));
  const downloadAnchor = document.createElement('a');
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `Shivaji_Local_Backup_${dateStr}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}
