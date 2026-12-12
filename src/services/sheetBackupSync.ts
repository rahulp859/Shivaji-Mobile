import { KhataEntry, KhataParty } from '../types';
import {
  FRP_APPS_SCRIPT_TOKEN,
  FRP_APPS_SCRIPT_URL,
  FRP_SHEET_URL_STORAGE_KEY,
  isRemoteHttpUrl
} from './frpDriveSync';
import { sanitizeSpreadsheetCell } from '../utils/security';

export const KHATA_SHEET_URL_STORAGE_KEY = 'shivaji_khata_google_sheet_url';
const KHATA_SHEET_FALLBACK_DRIVE_URL =
  'https://drive.google.com/drive/search?q=Shivaji_Mobile';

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
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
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

/**
 * Silent, non-blocking POST helper to our Google Apps Script Web App URL.
 * Uses text/plain;charset=utf-8 to avoid CORS preflight, follows 302 redirects,
 * and falls back silently to no-cors if the browser blocks reading the redirect.
 */
async function postSilentToAppsScript(payload: Record<string, unknown>): Promise<void> {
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
          const candidateUrl =
            parsed.khataSheetUrl ||
            parsed.sheetUrl ||
            parsed.spreadsheetUrl ||
            parsed.data?.khataSheetUrl ||
            parsed.data?.sheetUrl;
          if (isRemoteHttpUrl(candidateUrl)) {
            saveCachedKhataSheetUrl(String(candidateUrl));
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
          'Content-Type': 'text/plain'
        },
        redirect: 'follow',
        body: serializedBody
      });
    } catch {
      // Completely silent background failure — never interrupts POS or Khata UI
    }
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * 1. Daily Sales & Net Profit Auto-Log (On Every Saved Bill):
 * Fires a silent non-blocking background POST with purchaseCost, sellingTotal, and netProfit.
 */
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
 * 2. Khata / Udhaar Ledger Auto-Backup (On Any Credit/Payment Update):
 * Debounces rapid sequential updates (e.g. party creation + udhaar + immediate jama)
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
      void postSilentToAppsScript({
        token: FRP_APPS_SCRIPT_TOKEN,
        action: 'sync_khata_to_sheet',
        rows
      });
    }, debounceMs);
  } catch {
    // Never throw in UI/storage handlers
  }
}
