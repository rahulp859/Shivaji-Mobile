import { Category, FolderVariant, KhataEntry, KhataParty, Product } from '../types';
import {
  FRP_APPS_SCRIPT_TOKEN,
  FRP_APPS_SCRIPT_URL,
  FRP_SHEET_URL_STORAGE_KEY,
  isRemoteHttpUrl
} from './frpDriveSync';
import { sanitizeSpreadsheetCell } from '../utils/security';

export const INVENTORY_SHEET_URL_STORAGE_KEY = 'shivaji_inventory_google_sheet_url';
export const KHATA_SHEET_URL_STORAGE_KEY = 'shivaji_khata_google_sheet_url';

const INVENTORY_SHEET_FALLBACK_DRIVE_URL =
  'https://drive.google.com/drive/search?q=Shivaji_Mobile_Inventory_Stock';
const KHATA_SHEET_FALLBACK_DRIVE_URL =
  'https://drive.google.com/drive/search?q=Shivaji_Mobile_Khata_Udhaar';

export const INVENTORY_STANDARD_SHEET_TABS = [
  'Folders',
  'Tempered Glass',
  'Battery',
  'Covers',
  'Chargers & Cables',
  'Bluetooth Devices',
  'Mobile Accessories',
  'Repairing & Parts'
] as const;

export type InventorySheetRow = [
  string, // Item ID
  string, // Sub-Tag
  string, // Item / Model Name
  string, // Folder Brand
  number, // Purchase Price
  number, // Selling Price
  number, // Stock Qty
  string  // Last Updated
];

export interface ImportedSheetProduct {
  id?: string;
  name: string;
  categoryKey: string;
  subTag?: string;
  isFolder: boolean;
  variants?: FolderVariant[];
  purchaseCost: number;
  recommendedSellPrice: number;
  quantity: number;
  lastUpdated?: string;
}

export interface InventoryPushResult {
  ok: boolean;
  rowCount: number;
  tabCount: number;
  sheetUrl?: string;
  message: string;
}

export interface InventoryPullResult {
  ok: boolean;
  products: ImportedSheetProduct[];
  sheetUrl?: string;
  message: string;
}

export interface SaleSheetBackupInput {
  billNo: string;
  dateTime?: string;
  customerName?: string;
  mobileNumber?: string;
  itemsSummary: string;
  purchaseCost: number;
  sellingTotal: number;
  paymentMode: string;
  paidAmount: number;
  dueAmount: number;
}

export type KhataSheetRow = [
  string, // Customer/Dealer Name
  string, // Mobile No
  string, // Type
  number, // Total Billed
  number, // Total Paid
  number, // Pending Due
  string, // Due Date
  string  // Last Updated
];

function formatIndianDateTime(rawIso?: string): string {
  const parsed = rawIso ? new Date(rawIso) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return safeDate.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function roundMoney(val: unknown): number {
  if (typeof val === 'string') {
    const cleaned = val.replace(/[₹,\s]/g, '');
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return 0;
    return Math.round(parsed * 100) / 100;
  }
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function parseStockNumber(val: unknown): number {
  const n = roundMoney(val);
  return Math.max(0, Math.round(n));
}

export function saveCachedInventorySheetUrl(url?: string | null): void {
  if (!url || !isRemoteHttpUrl(url)) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(INVENTORY_SHEET_URL_STORAGE_KEY, url.trim());
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getOpenableInventorySheetUrl(): { url: string; isDirectSheet: boolean } {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(INVENTORY_SHEET_URL_STORAGE_KEY);
      if (saved && isRemoteHttpUrl(saved)) {
        return { url: saved.trim(), isDirectSheet: true };
      }
    }
  } catch {
    // ignore
  }
  return { url: INVENTORY_SHEET_FALLBACK_DRIVE_URL, isDirectSheet: false };
}

export function saveCachedKhataSheetUrl(url?: string | null): void {
  if (!url || !isRemoteHttpUrl(url)) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(KHATA_SHEET_URL_STORAGE_KEY, url.trim());
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getOpenableKhataSheetUrl(): { url: string; isDirectSheet: boolean } {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const khataSaved = window.localStorage.getItem(KHATA_SHEET_URL_STORAGE_KEY);
      if (khataSaved && isRemoteHttpUrl(khataSaved)) {
        return { url: khataSaved.trim(), isDirectSheet: true };
      }
      const frpSaved = window.localStorage.getItem(FRP_SHEET_URL_STORAGE_KEY);
      if (frpSaved && isRemoteHttpUrl(frpSaved)) {
        return { url: frpSaved.trim(), isDirectSheet: true };
      }
    }
  } catch {
    // ignore
  }
  return { url: KHATA_SHEET_FALLBACK_DRIVE_URL, isDirectSheet: false };
}

function extractSheetUrlFromResponse(parsed: any, kind: 'inventory' | 'khata'): string | undefined {
  if (!parsed || typeof parsed !== 'object') return undefined;
  const candidates =
    kind === 'inventory'
      ? [
          parsed.stockSheetUrl,
          parsed.inventorySheetUrl,
          parsed.sheetUrl,
          parsed.spreadsheetUrl,
          parsed.url,
          parsed.data?.stockSheetUrl,
          parsed.data?.inventorySheetUrl,
          parsed.data?.sheetUrl,
          parsed.data?.spreadsheetUrl
        ]
      : [
          parsed.khataSheetUrl,
          parsed.sheetUrl,
          parsed.spreadsheetUrl,
          parsed.url,
          parsed.data?.khataSheetUrl,
          parsed.data?.sheetUrl,
          parsed.data?.spreadsheetUrl
        ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && isRemoteHttpUrl(candidate)) {
      return candidate.trim();
    }
  }
  return undefined;
}

/**
 * Silent, non-blocking POST helper to our Google Apps Script Web App URL.
 * Uses text/plain;charset=utf-8 (no custom headers) to avoid CORS preflight,
 * follows 302 redirects, and falls back silently to no-cors if the browser blocks reading the redirect.
 */
async function postSilentToAppsScript(
  payload: Record<string, unknown>,
  cacheKind?: 'inventory' | 'khata'
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const serializedBody = JSON.stringify(payload);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(FRP_APPS_SCRIPT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      redirect: 'follow',
      body: serializedBody,
      signal: controller.signal
    });

    if (response.ok) {
      const rawText = (await response.text()).trim();
      if (rawText && rawText.startsWith('{')) {
        try {
          const parsed = JSON.parse(rawText);
          if (cacheKind === 'inventory') {
            const url = extractSheetUrlFromResponse(parsed, 'inventory');
            if (url) saveCachedInventorySheetUrl(url);
          } else if (cacheKind === 'khata') {
            const url = extractSheetUrlFromResponse(parsed, 'khata');
            if (url) saveCachedKhataSheetUrl(url);
          }
        } catch {
          // ignore non-JSON responses
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!isOnlineNow) return;

    try {
      await fetch(FRP_APPS_SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        redirect: 'follow',
        body: serializedBody
      });
    } catch {
      // Completely silent background failure — never interrupts POS, Inventory, or Khata UI
    }
  } finally {
    window.clearTimeout(timeoutId);
  }
}

// =========================================================================
// MODULE 1: INVENTORY MULTI-TAB 2-WAY SYNC (Shivaji_Mobile_Inventory_Stock)
// =========================================================================

function normalizeCategorySlug(raw?: string | null): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function sanitizeSheetTabName(raw: string): string {
  return raw
    .trim()
    .replace(/[[\]*?:/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 40)
    .trim();
}

function humanizeCategoryKey(rawKey: string): string {
  const cleaned = rawKey
    .trim()
    .replace(/^custom_/i, '')
    .replace(/_[a-z0-9]{4}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Mobile Accessories';
  return sanitizeSheetTabName(cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase())) || 'Mobile Accessories';
}

const CANONICAL_CATEGORY_SLUG_MAP: Record<string, (typeof INVENTORY_STANDARD_SHEET_TABS)[number]> = {
  // Folders
  folder: 'Folders',
  folders: 'Folders',
  folder_display: 'Folders',
  folder_and_display: 'Folders',
  folders_display: 'Folders',
  display: 'Folders',
  displays: 'Folders',

  // Tempered Glass
  tempered_glass: 'Tempered Glass',
  tempered_glasses: 'Tempered Glass',
  tempered: 'Tempered Glass',
  glass: 'Tempered Glass',
  screen_guard: 'Tempered Glass',
  screen_protector: 'Tempered Glass',

  // Battery
  battery: 'Battery',
  batteries: 'Battery',
  mobile_battery: 'Battery',

  // Covers
  cover: 'Covers',
  covers: 'Covers',
  cover_cases: 'Covers',
  cover_and_cases: 'Covers',
  covers_cases: 'Covers',
  case: 'Covers',
  cases: 'Covers',
  back_cover: 'Covers',
  back_covers: 'Covers',

  // Chargers & Cables
  chargers_cables: 'Chargers & Cables',
  charger_cables: 'Chargers & Cables',
  chargers_and_cables: 'Chargers & Cables',
  charger_and_cables: 'Chargers & Cables',
  chargers: 'Chargers & Cables',
  charger: 'Chargers & Cables',
  cables: 'Chargers & Cables',
  cable: 'Chargers & Cables',
  data_cable: 'Chargers & Cables',
  data_cables: 'Chargers & Cables',

  // Bluetooth Devices
  bluetooth_devices: 'Bluetooth Devices',
  bluetooth_device: 'Bluetooth Devices',
  bluetooth_audio: 'Bluetooth Devices',
  bluetooth_and_audio: 'Bluetooth Devices',
  bluetooth: 'Bluetooth Devices',
  headphone: 'Bluetooth Devices',
  headphones: 'Bluetooth Devices',
  audio: 'Bluetooth Devices',
  earphone: 'Bluetooth Devices',
  earphones: 'Bluetooth Devices',
  earbuds: 'Bluetooth Devices',
  neckband: 'Bluetooth Devices',

  // Mobile Accessories
  mobile_accessories: 'Mobile Accessories',
  mobile_accessory: 'Mobile Accessories',
  accessories: 'Mobile Accessories',
  accessory: 'Mobile Accessories',
  other: 'Mobile Accessories',
  others: 'Mobile Accessories',

  // Repairing & Parts
  repairing_parts: 'Repairing & Parts',
  repairing_and_parts: 'Repairing & Parts',
  repair_parts: 'Repairing & Parts',
  repairing: 'Repairing & Parts',
  repair: 'Repairing & Parts',
  parts: 'Repairing & Parts',
  spare_parts: 'Repairing & Parts'
};

function mapCanonicalSheetTab(raw?: string | null): string | null {
  const slug = normalizeCategorySlug(raw);
  if (!slug) return null;
  return CANONICAL_CATEGORY_SLUG_MAP[slug] || null;
}

export function resolveInventorySheetTabName(
  product: Product,
  categories: Category[] = []
): string {
  if (product.isFolder === true) {
    return 'Folders';
  }

  const rawKey = (product.categoryKey || '').trim();
  const keySlug = normalizeCategorySlug(rawKey);

  // 1. Direct slug-aware match on categoryKey (handles 'folders', 'tempered-glass', 'Chargers & Cables', etc.)
  const directCanonical = mapCanonicalSheetTab(rawKey);
  if (directCanonical) {
    return directCanonical;
  }

  // 2. Match against app categories list by key or name
  const matchedCat = categories.find((c) => {
    const cKey = (c.key || '').trim().toLowerCase();
    const cKeySlug = normalizeCategorySlug(c.key);
    const cNameSlug = normalizeCategorySlug(c.name);
    return (
      (rawKey && cKey === rawKey.toLowerCase()) ||
      (keySlug && (cKeySlug === keySlug || cNameSlug === keySlug))
    );
  });

  if (matchedCat?.name?.trim()) {
    const canonicalFromCatName = mapCanonicalSheetTab(matchedCat.name);
    if (canonicalFromCatName) {
      return canonicalFromCatName;
    }
    const sanitizedDisplay = sanitizeSheetTabName(matchedCat.name);
    if (sanitizedDisplay) {
      return sanitizedDisplay;
    }
  }

  // 3. Fallback for custom / legacy Firestore categoryKeys not in categories list
  if (!rawKey) {
    return 'Mobile Accessories';
  }
  return humanizeCategoryKey(rawKey);
}

export function resolveCategoryKeyFromSheetTab(
  tabName: string,
  categories: Category[] = []
): string {
  const canonical = mapCanonicalSheetTab(tabName);
  if (canonical === 'Folders') return 'folder';
  if (canonical === 'Tempered Glass') return 'tempered_glass';
  if (canonical === 'Battery') return 'battery';
  if (canonical === 'Covers') return 'cover';
  if (canonical === 'Chargers & Cables') return 'charger';
  if (canonical === 'Bluetooth Devices') return 'headphone';
  if (canonical === 'Mobile Accessories') return 'other';
  if (canonical === 'Repairing & Parts') return 'repairing';

  const tabSlug = normalizeCategorySlug(tabName);
  const lower = (tabName || '').trim().toLowerCase();
  if (!lower) return 'other';

  const matched = categories.find(
    (c) =>
      !c.isServiceOnly &&
      (c.name.trim().toLowerCase() === lower ||
        c.key.trim().toLowerCase() === lower ||
        normalizeCategorySlug(c.name) === tabSlug ||
        normalizeCategorySlug(c.key) === tabSlug)
  );
  return matched ? matched.key : 'other';
}

/**
 * Groups all inventory items into a category-keyed map of 8-column rows:
 * [Item ID, Sub-Tag, Item / Model Name, Folder Brand, Purchase Price, Selling Price, Stock Qty, Last Updated]
 * Flattens Folder brand variants into one row per brand and includes all custom categories.
 */
export function buildInventoryCategoriesMap(
  products: Product[],
  categories: Category[] = []
): { categoriesMap: Record<string, InventorySheetRow[]>; rowCount: number } {
  const categoriesMap: Record<string, InventorySheetRow[]> = {};
  for (const tab of INVENTORY_STANDARD_SHEET_TABS) {
    categoriesMap[tab] = [];
  }

  let rowCount = 0;

  for (const product of products) {
    if (!product) continue;

    const tabName = resolveInventorySheetTabName(product, categories);
    if (!categoriesMap[tabName]) {
      categoriesMap[tabName] = [];
    }

    const safeId = sanitizeSpreadsheetCell(product.id || '', 100);
    const safeSubTag = sanitizeSpreadsheetCell(product.subTag || '', 80);
    const safeName = sanitizeSpreadsheetCell(product.name || '', 200);
    const safeUpdated = sanitizeSpreadsheetCell(
      product.lastUpdated ? formatIndianDateTime(product.lastUpdated) : '',
      64
    );

    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    const isFolderItem = Boolean(product.isFolder === true || tabName === 'Folders' || hasVariants);

    if (isFolderItem && hasVariants) {
      for (const rawVariant of product.variants!) {
        const v = rawVariant as FolderVariant & {
          brandName?: string;
          brand?: string;
          purchaseCost?: number;
          sellPrice?: number;
          quantity?: number;
        };
        const brandLabel = sanitizeSpreadsheetCell(
          (v.brandName || v.brand || v.quality || '').trim(),
          80
        );
        const purchaseVal =
          v.purchaseCost !== undefined && v.purchaseCost !== null
            ? v.purchaseCost
            : v.costPrice !== undefined && v.costPrice !== null
            ? v.costPrice
            : product.purchaseCost ?? 0;
        const sellVal =
          v.sellPrice !== undefined && v.sellPrice !== null
            ? v.sellPrice
            : v.sellingPrice !== undefined && v.sellingPrice !== null
            ? v.sellingPrice
            : product.recommendedSellPrice ?? 0;
        const qtyVal =
          v.quantity !== undefined && v.quantity !== null
            ? v.quantity
            : v.stock !== undefined && v.stock !== null
            ? v.stock
            : 0;

        categoriesMap[tabName].push([
          safeId,
          safeSubTag,
          safeName,
          brandLabel,
          Math.max(0, roundMoney(purchaseVal)),
          Math.max(0, roundMoney(sellVal)),
          parseStockNumber(qtyVal),
          safeUpdated
        ]);
        rowCount += 1;
      }
    } else if (isFolderItem) {
      const fallbackBrand = sanitizeSpreadsheetCell(product.brand?.trim() || '', 80);
      categoriesMap[tabName].push([
        safeId,
        safeSubTag,
        safeName,
        fallbackBrand,
        Math.max(0, roundMoney(product.purchaseCost ?? 0)),
        Math.max(0, roundMoney(product.recommendedSellPrice ?? 0)),
        parseStockNumber(product.quantity ?? 0),
        safeUpdated
      ]);
      rowCount += 1;
    } else {
      categoriesMap[tabName].push([
        safeId,
        safeSubTag,
        safeName,
        '',
        Math.max(0, roundMoney(product.purchaseCost ?? 0)),
        Math.max(0, roundMoney(product.recommendedSellPrice ?? 0)),
        parseStockNumber(product.quantity ?? 0),
        safeUpdated
      ]);
      rowCount += 1;
    }
  }

  return { categoriesMap, rowCount };
}

/**
 * Manual 'Sync to Sheet' button handler:
 * POSTs { token, action: "sync_inventory_to_sheet", categoriesMap } with text/plain;charset=utf-8
 * and returns a clear status + Stock Sheet URL for toast feedback.
 */
export async function syncInventoryToGoogleSheet(
  products: Product[],
  categories: Category[] = []
): Promise<InventoryPushResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      rowCount: 0,
      tabCount: 0,
      message: 'You are offline. Connect to the internet to sync Inventory with Google Sheets.'
    };
  }

  const { categoriesMap, rowCount } = buildInventoryCategoriesMap(products, categories);
  const tabCount = Object.keys(categoriesMap).length;
  const serializedBody = JSON.stringify({
    token: FRP_APPS_SCRIPT_TOKEN,
    action: 'sync_inventory_to_sheet',
    categoriesMap
  });

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(FRP_APPS_SCRIPT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      redirect: 'follow',
      body: serializedBody,
      signal: controller.signal
    });

    const rawText = (await response.text()).trim();
    if (!response.ok) {
      return {
        ok: false,
        rowCount,
        tabCount,
        message: `Sheet sync failed (HTTP ${response.status}). Check your Apps Script Web App deployment.`
      };
    }

    if (rawText.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed.ok === false || parsed.status === 'error' || parsed.error) {
          return {
            ok: false,
            rowCount,
            tabCount,
            message: String(parsed.error || parsed.message || 'Apps Script rejected inventory sync.')
          };
        }
        const sheetUrl = extractSheetUrlFromResponse(parsed, 'inventory');
        if (sheetUrl) saveCachedInventorySheetUrl(sheetUrl);

        return {
          ok: true,
          rowCount,
          tabCount,
          sheetUrl: sheetUrl || getOpenableInventorySheetUrl().url,
          message: `Synced ${rowCount} stock rows to Google Sheet`
        };
      } catch {
        // non-JSON 200 response still treated as success
      }
    }

    return {
      ok: true,
      rowCount,
      tabCount,
      sheetUrl: getOpenableInventorySheetUrl().url,
      message: `Synced ${rowCount} stock rows to Google Sheet`
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        rowCount,
        tabCount,
        message: 'Google Sheet sync timed out. Please try again.'
      };
    }

    // Fallback to no-cors if browser blocks reading Apps Script 302 redirect
    try {
      await fetch(FRP_APPS_SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        redirect: 'follow',
        body: serializedBody
      });
      return {
        ok: true,
        rowCount,
        tabCount,
        sheetUrl: getOpenableInventorySheetUrl().url,
        message: `Synced ${rowCount} stock rows to Google Sheet`
      };
    } catch {
      return {
        ok: false,
        rowCount,
        tabCount,
        message: 'Network error while syncing Inventory to Google Sheet.'
      };
    }
  } finally {
    window.clearTimeout(timeoutId);
  }
}

let inventorySyncDebounceTimer: number | null = null;
let latestInventorySnapshot: { products: Product[]; categories: Category[] } | null = null;

/**
 * Silent debounced auto-sync whenever inventory stock changes (add/edit/delete/sale/restock).
 */
export function scheduleInventorySheetBackup(
  products: Product[],
  categories: Category[],
  debounceMs: number = 1500
): void {
  try {
    latestInventorySnapshot = { products, categories };

    if (inventorySyncDebounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(inventorySyncDebounceTimer);
    }
    if (typeof window === 'undefined') return;

    inventorySyncDebounceTimer = window.setTimeout(() => {
      inventorySyncDebounceTimer = null;
      const snapshot = latestInventorySnapshot;
      if (!snapshot) return;

      const { categoriesMap } = buildInventoryCategoriesMap(snapshot.products, snapshot.categories);
      void postSilentToAppsScript(
        {
          token: FRP_APPS_SCRIPT_TOKEN,
          action: 'sync_inventory_to_sheet',
          categoriesMap
        },
        'inventory'
      );
    }, debounceMs);
  } catch {
    // Never throw in storage mutation handlers
  }
}

interface RawParsedRow {
  tabName: string;
  itemId: string;
  subTag: string;
  name: string;
  folderBrand: string;
  purchasePrice: number;
  sellingPrice: number;
  stockQty: number;
  lastUpdated: string;
}

function isLikelyHeaderRow(itemId: string, name: string, folderBrand: string): boolean {
  const idLower = itemId.trim().toLowerCase();
  const nameLower = name.trim().toLowerCase();
  const brandLower = folderBrand.trim().toLowerCase();
  return (
    idLower === 'item id' ||
    idLower === 'id' ||
    nameLower === 'item / model name' ||
    nameLower === 'item name' ||
    nameLower === 'model name' ||
    brandLower === 'folder brand'
  );
}

function normalizeRawRow(tabName: string, row: unknown): RawParsedRow | null {
  if (Array.isArray(row)) {
    const itemId = String(row[0] ?? '').trim();
    const subTag = String(row[1] ?? '').trim();
    const name = String(row[2] ?? '').trim();
    const folderBrand = String(row[3] ?? '').trim();
    const purchasePrice = Math.max(0, roundMoney(row[4]));
    const sellingPrice = Math.max(0, roundMoney(row[5]));
    const stockQty = parseStockNumber(row[6]);
    const lastUpdated = String(row[7] ?? '').trim();

    if (!name || isLikelyHeaderRow(itemId, name, folderBrand)) return null;
    return {
      tabName,
      itemId,
      subTag,
      name,
      folderBrand,
      purchasePrice,
      sellingPrice,
      stockQty,
      lastUpdated
    };
  }

  if (row && typeof row === 'object') {
    const obj = row as Record<string, unknown>;
    const resolvedTab = String(obj.category || obj.tabName || obj.sheetName || tabName || '').trim();
    const itemId = String(obj.itemId ?? obj.id ?? obj['Item ID'] ?? '').trim();
    const subTag = String(obj.subTag ?? obj['Sub-Tag'] ?? '').trim();
    const name = String(
      obj.name ?? obj.itemName ?? obj.modelName ?? obj['Item / Model Name'] ?? ''
    ).trim();
    const folderBrand = String(
      obj.folderBrand ?? obj.brand ?? obj.quality ?? obj['Folder Brand'] ?? ''
    ).trim();
    const purchasePrice = Math.max(
      0,
      roundMoney(obj.purchasePrice ?? obj.purchaseCost ?? obj.costPrice ?? obj['Purchase Price'])
    );
    const sellingPrice = Math.max(
      0,
      roundMoney(obj.sellingPrice ?? obj.recommendedSellPrice ?? obj['Selling Price'])
    );
    const stockQty = parseStockNumber(obj.stockQty ?? obj.stock ?? obj.quantity ?? obj['Stock Qty']);
    const lastUpdated = String(obj.lastUpdated ?? obj['Last Updated'] ?? '').trim();

    if (!name || isLikelyHeaderRow(itemId, name, folderBrand)) return null;
    return {
      tabName: resolvedTab || tabName,
      itemId,
      subTag,
      name,
      folderBrand,
      purchasePrice,
      sellingPrice,
      stockQty,
      lastUpdated
    };
  }

  return null;
}

function parseImportedProductsFromPayload(
  parsed: any,
  categories: Category[]
): ImportedSheetProduct[] {
  const flatRows: RawParsedRow[] = [];

  const candidateMap =
    parsed?.categoriesMap ||
    parsed?.sheets ||
    parsed?.inventory ||
    (parsed?.data && !Array.isArray(parsed.data) && typeof parsed.data === 'object' ? parsed.data : null);

  if (candidateMap && typeof candidateMap === 'object' && !Array.isArray(candidateMap)) {
    for (const [tabName, rows] of Object.entries(candidateMap)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const normalized = normalizeRawRow(tabName, row);
        if (normalized) flatRows.push(normalized);
      }
    }
  } else {
    const listCandidate = Array.isArray(parsed?.items)
      ? parsed.items
      : Array.isArray(parsed?.rows)
      ? parsed.rows
      : Array.isArray(parsed?.data)
      ? parsed.data
      : Array.isArray(parsed)
      ? parsed
      : [];
    for (const row of listCandidate) {
      const normalized = normalizeRawRow('', row);
      if (normalized) flatRows.push(normalized);
    }
  }

  // Group Folder rows back into a single Product with brand variants; keep non-folders 1:1
  const folderGroups = new Map<
    string,
    {
      id?: string;
      name: string;
      subTag?: string;
      lastUpdated?: string;
      variantsByBrand: Map<string, FolderVariant>;
    }
  >();
  const regularProducts: ImportedSheetProduct[] = [];

  for (const row of flatRows) {
    const categoryKey = resolveCategoryKeyFromSheetTab(row.tabName, categories);
    const cleanId = row.itemId.replace(/^'/, '').trim();
    const safeId = cleanId && /^[a-zA-Z0-9_-]{1,100}$/.test(cleanId) ? cleanId : undefined;
    const isFolder = categoryKey === 'folder' || Boolean(row.folderBrand);

    if (isFolder) {
      const groupKey = safeId ? `id:${safeId}` : `name:${row.name.trim().toLowerCase()}`;
      let group = folderGroups.get(groupKey);
      if (!group) {
        group = {
          id: safeId,
          name: row.name.trim().slice(0, 200),
          subTag: row.subTag.trim().slice(0, 80) || undefined,
          lastUpdated: row.lastUpdated || undefined,
          variantsByBrand: new Map<string, FolderVariant>()
        };
        folderGroups.set(groupKey, group);
      } else if (!group.id && safeId) {
        group.id = safeId;
      }

      const brandLabel = (row.folderBrand.trim() || 'Standard').slice(0, 80);
      group.variantsByBrand.set(brandLabel.toLowerCase(), {
        quality: brandLabel,
        color: '',
        costPrice: Math.max(0, row.purchasePrice),
        sellingPrice: Math.max(0, row.sellingPrice),
        stock: Math.max(0, row.stockQty)
      });
    } else {
      regularProducts.push({
        id: safeId,
        name: row.name.trim().slice(0, 200),
        categoryKey,
        subTag: row.subTag.trim().slice(0, 80) || undefined,
        isFolder: false,
        purchaseCost: Math.max(0, row.purchasePrice),
        recommendedSellPrice: Math.max(0, row.sellingPrice),
        quantity: Math.max(0, row.stockQty),
        lastUpdated: row.lastUpdated || undefined
      });
    }
  }

  const assembledFolders: ImportedSheetProduct[] = [];
  for (const group of folderGroups.values()) {
    const variants = Array.from(group.variantsByBrand.values()).slice(0, 50);
    const totalStock = variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    const positiveCosts = variants.map((v) => v.costPrice).filter((c) => c > 0);
    const positiveSells = variants.map((v) => v.sellingPrice).filter((s) => s > 0);
    const purchaseCost =
      positiveCosts.length > 0 ? Math.min(...positiveCosts) : variants[0]?.costPrice || 0;
    const recommendedSellPrice =
      positiveSells.length > 0 ? Math.max(...positiveSells) : variants[0]?.sellingPrice || 0;

    assembledFolders.push({
      id: group.id,
      name: group.name,
      categoryKey: 'folder',
      subTag: group.subTag,
      isFolder: true,
      variants,
      purchaseCost,
      recommendedSellPrice,
      quantity: totalStock,
      lastUpdated: group.lastUpdated
    });
  }

  return [...assembledFolders, ...regularProducts];
}

/**
 * Manual 'Import from Sheet' button handler:
 * POSTs { token, action: "pull_inventory_from_sheet" } and parses multi-tab rows back into
 * app Product objects (including re-grouped Folder brand variants).
 */
export async function pullInventoryFromGoogleSheet(
  categories: Category[] = []
): Promise<InventoryPullResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      products: [],
      message: 'You are offline. Connect to the internet to import Inventory from Google Sheets.'
    };
  }

  const serializedBody = JSON.stringify({
    token: FRP_APPS_SCRIPT_TOKEN,
    action: 'pull_inventory_from_sheet'
  });

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(FRP_APPS_SCRIPT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      redirect: 'follow',
      body: serializedBody,
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        ok: false,
        products: [],
        message: `Import failed (HTTP ${response.status}). Check your Apps Script Web App deployment.`
      };
    }

    const rawText = (await response.text()).trim();
    if (!rawText || (!rawText.startsWith('{') && !rawText.startsWith('['))) {
      return {
        ok: false,
        products: [],
        message: 'Apps Script did not return valid JSON inventory data. Make sure Web App access is set to "Anyone".'
      };
    }

    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.ok === false || parsed.status === 'error' || parsed.error) {
        return {
          ok: false,
          products: [],
          message: String(parsed.error || parsed.message || 'Apps Script returned an error during import.')
        };
      }
    }

    const sheetUrl = extractSheetUrlFromResponse(parsed, 'inventory');
    if (sheetUrl) saveCachedInventorySheetUrl(sheetUrl);

    const importedProducts = parseImportedProductsFromPayload(parsed, categories);
    if (importedProducts.length === 0) {
      return {
        ok: true,
        products: [],
        sheetUrl: sheetUrl || getOpenableInventorySheetUrl().url,
        message: 'Google Sheet connected, but no inventory rows were found to import.'
      };
    }

    return {
      ok: true,
      products: importedProducts,
      sheetUrl: sheetUrl || getOpenableInventorySheetUrl().url,
      message: `Fetched ${importedProducts.length} inventory items from Google Sheet.`
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        products: [],
        message: 'Import from Google Sheet timed out. Please try again.'
      };
    }
    return {
      ok: false,
      products: [],
      message: 'Could not read response from Google Sheet. Ensure your Apps Script Web App is deployed with "Anyone" access.'
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

// =========================================================================
// MODULE 2: DAILY SALES & NET PROFIT AUTO-LOG (Shivaji_Mobile_Daily_Sales_Profit)
// =========================================================================

export function logSaleToGoogleSheet(input: SaleSheetBackupInput): void {
  try {
    const purchaseCost = Math.max(0, roundMoney(input.purchaseCost));
    const sellingTotal = Math.max(0, roundMoney(input.sellingTotal));
    const netProfit = roundMoney(sellingTotal - purchaseCost);
    const paidAmount = Math.max(0, roundMoney(input.paidAmount));
    const dueAmount = Math.max(0, roundMoney(input.dueAmount));
    const cleanMobile = (input.mobileNumber || '').replace(/\D/g, '').slice(-12);

    const payload = {
      token: FRP_APPS_SCRIPT_TOKEN,
      action: 'log_sale_to_sheet',
      billNo: sanitizeSpreadsheetCell(input.billNo || `TX-${Date.now().toString(36).toUpperCase()}`, 64),
      dateTime: sanitizeSpreadsheetCell(formatIndianDateTime(input.dateTime), 64),
      customerName: sanitizeSpreadsheetCell(input.customerName?.trim() || 'Walk-in Customer', 140),
      mobileNumber: sanitizeSpreadsheetCell(cleanMobile, 20),
      itemsSummary: sanitizeSpreadsheetCell(input.itemsSummary || 'Sale Item', 400),
      purchaseCost,
      sellingTotal,
      netProfit,
      paymentMode: sanitizeSpreadsheetCell(input.paymentMode || 'Cash', 80),
      paidAmount,
      dueAmount
    };

    void postSilentToAppsScript(payload);
  } catch {
    // Never throw in UI event handler
  }
}

// =========================================================================
// MODULE 3: KHATA / UDHAAR AUTO-BACKUP (Shivaji_Mobile_Khata_Udhaar)
// =========================================================================

/**
 * Builds the 7-column Khata ledger rows:
 * [Customer/Dealer Name, Mobile No, Type, Total Billed, Total Paid, Pending Due, Last Updated]
 */
export function buildKhataSheetRows(
  parties: KhataParty[],
  entries: KhataEntry[]
): KhataSheetRow[] {
  const statsByParty = new Map<
    string,
    { totalBilled: number; totalPaid: number; latestIso: string }
  >();

  for (const entry of entries) {
    const current = statsByParty.get(entry.partyId) || {
      totalBilled: 0,
      totalPaid: 0,
      latestIso: ''
    };
    const amt = Math.max(0, roundMoney(entry.amount));
    if (entry.entryType === 'udhaar') {
      current.totalBilled = roundMoney(current.totalBilled + amt);
    } else if (entry.entryType === 'payment') {
      current.totalPaid = roundMoney(current.totalPaid + amt);
    }
    if (entry.date && (!current.latestIso || entry.date > current.latestIso)) {
      current.latestIso = entry.date;
    }
    statsByParty.set(entry.partyId, current);
  }

  const enriched = parties.map((party) => {
    const agg = statsByParty.get(party.id) || {
      totalBilled: 0,
      totalPaid: 0,
      latestIso: ''
    };
    const pendingDue = Math.max(0, roundMoney(agg.totalBilled - agg.totalPaid));
    const latestTs = agg.latestIso || party.updatedAt || party.createdAt;
    const displayName =
      party.shopName && party.shopName.trim() && party.shopName.trim().toLowerCase() !== party.name.trim().toLowerCase()
        ? `${party.name.trim()} (${party.shopName.trim()})`
        : party.name.trim();
    const typeLabel =
      party.partyType === 'dealer'
        ? 'Dealer'
        : party.partyType === 'shopkeeper'
          ? 'Shopkeeper / Dealer'
          : 'Customer';
    const cleanMobile = (party.phone || '').replace(/\D/g, '').slice(-12);

    return {
      pendingDue,
      sortTime: new Date(latestTs || 0).getTime() || 0,
      row: [
        sanitizeSpreadsheetCell(displayName || 'Unnamed Party', 160),
        sanitizeSpreadsheetCell(cleanMobile, 20),
        sanitizeSpreadsheetCell(typeLabel, 40),
        agg.totalBilled,
        agg.totalPaid,
        pendingDue,
        sanitizeSpreadsheetCell(party.dueDate || '', 32),
        sanitizeSpreadsheetCell(formatIndianDateTime(latestTs), 64)
      ] as KhataSheetRow
    };
  });

  enriched.sort((a, b) => {
    if (b.pendingDue !== a.pendingDue) return b.pendingDue - a.pendingDue;
    return b.sortTime - a.sortTime;
  });

  return enriched.map((item) => item.row);
}

let khataSyncDebounceTimer: number | null = null;
let latestKhataSnapshot: { parties: KhataParty[]; entries: KhataEntry[] } | null = null;

/**
 * Debounces rapid sequential Khata updates (e.g. party creation + udhaar + immediate jama)
 * into a single non-blocking background POST with all summarized ledger rows.
 */
export function scheduleKhataSheetBackup(
  parties: KhataParty[],
  entries: KhataEntry[],
  debounceMs: number = 1200
): void {
  try {
    latestKhataSnapshot = { parties, entries };

    if (khataSyncDebounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(khataSyncDebounceTimer);
    }

    if (typeof window === 'undefined') return;

    khataSyncDebounceTimer = window.setTimeout(() => {
      khataSyncDebounceTimer = null;
      const snapshot = latestKhataSnapshot;
      if (!snapshot) return;

      const rows = buildKhataSheetRows(snapshot.parties, snapshot.entries);
      void postSilentToAppsScript(
        {
          token: FRP_APPS_SCRIPT_TOKEN,
          action: 'sync_khata_to_sheet',
          rows
        },
        'khata'
      );
    }, debounceMs);
  } catch {
    // Never throw in UI/storage handlers
  }
}
